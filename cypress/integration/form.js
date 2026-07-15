const jump_to_field = (field_label) => {
	cy.get("body")
		.type("{esc}") // lose focus if any
		.type("{ctrl+j}"); // jump to field

	cy.get(".modal input[type='text']").first().focus();

	cy.get("body")
		.type(field_label)
		.wait(1000)
		.type("{enter}")
		.wait(200)
		.findByRole("button", { name: "Go" })
		.click()
		.wait(1000);
};

const type_value = (value) => {
	cy.focused().clear().type(value).type("{esc}");
};

context("Form", () => {
	before(() => {
		cy.login();
		cy.visit("/desk/website");
		return cy
			.window()
			.its("frappe")
			.then((frappe) => {
				return frappe.call("frappe.tests.ui_test_helpers.create_contact_records");
			});
	});

	beforeEach(() => {
		cy.login();
		cy.visit("/desk/website");
	});

	it("create a new form", () => {
		cy.visit("/desk/todo/new");
		cy.get_field("description", "Text Editor")
			.type("this is a test todo", { force: true })
			.wait(1000);
		cy.get(".page-title").should("contain", "Not Saved");
		cy.intercept({
			method: "POST",
			url: "api/method/frappe.desk.form.save.savedocs",
		}).as("form_save");
		cy.get(".primary-action").click();
		cy.wait("@form_save").its("response.statusCode").should("eq", 200);

		cy.go_to_list("ToDo");
		cy.clear_filters();
		cy.get(".page-head").findByTitle("To Do").should("exist");
		cy.get(".list-row").should("contain", "this is a test todo");
	});

	it("falls back to the document name for unavailable Form Sidebar titles", () => {
		const template_path = "frappe/public/js/frappe/form/templates/form_sidebar.html";
		const document_name = "FORM-SIDEBAR-TEST-0001";
		const primary_selector = ".sidebar-meta-details .form-details.form-title-text > span";
		const secondary_selector =
			".sidebar-meta-details .form-name-container.form-name-copy > span";

		cy.readFile(template_path).then((template) => {
			return cy.window().then((win) => {
				const { frappe } = win;

				return Promise.all([
					frappe.model.with_doctype("Contact"),
					frappe.model.with_doctype("Role"),
				]).then(() => {
					const render_sidebar = ({
						doctype = "Contact",
						name = document_name,
						set_title = true,
						title,
					}) => {
						const doc = { doctype, name };
						const meta = frappe.get_meta(doctype);

						if (set_title && meta.title_field) {
							doc[meta.title_field] = title;
						}

						const frm = {
							doc,
							meta,
							get_title: () => frappe.model.get_doc_title(doc),
						};
						const raw_title = frm.get_title();
						const rendered = frappe.render(template, {
							doctype,
							frm,
							can_write: false,
							image_field: meta.image_field ?? false,
						});
						const sidebar = new win.DOMParser().parseFromString(rendered, "text/html");

						return { sidebar: sidebar.body, raw_title };
					};

					const expect_sidebar_title = (
						sidebar,
						primary,
						secondary = null,
						message = "sidebar title"
					) => {
						const details = sidebar.querySelector(".sidebar-meta-details");
						const primary_element = details?.querySelector(primary_selector);
						const secondary_elements = details?.querySelectorAll(secondary_selector);

						expect(details, message).not.to.equal(null);
						expect(primary_element, message).not.to.equal(null);
						expect(primary_element.textContent, message).to.equal(primary);
						expect(primary_element.parentElement.dataset.copy, message).to.equal(
							primary
						);

						if (secondary === null) {
							expect(secondary_elements.length, message).to.equal(0);
						} else {
							expect(secondary_elements.length, message).to.equal(1);
							expect(secondary_elements[0].textContent, message).to.equal(secondary);
						}

						expect(details.innerHTML, message).not.to.contain("undefined");
						expect(details.innerHTML, message).not.to.contain("null");
					};

					const fallback_cases = [
						["absent", { set_title: false }, undefined],
						["undefined", { title: undefined }, undefined],
						["null", { title: null }, null],
						["empty", { title: "" }, ""],
						["whitespace", { title: " \t " }, " \t "],
					];

					for (const [label, options, expected_raw_title] of fallback_cases) {
						const { sidebar, raw_title } = render_sidebar(options);
						expect(raw_title, label).to.equal(expected_raw_title);
						expect_sidebar_title(sidebar, document_name, null, label);
					}

					const populated_title = "Configured Sidebar Title";
					const populated = render_sidebar({ title: populated_title });
					expect(populated.raw_title).to.equal(populated_title);
					expect_sidebar_title(populated.sidebar, populated_title, document_name);

					expect(frappe.get_meta("Role").title_field).not.to.be.ok;
					const without_title_field = render_sidebar({
						doctype: "Role",
						name: "System Manager",
						set_title: false,
					});
					expect(without_title_field.raw_title).to.equal("System Manager");
					expect_sidebar_title(without_title_field.sidebar, "System Manager");

					const new_document_name = "new-contact-c2-2c";
					const new_document = render_sidebar({
						name: new_document_name,
						set_title: false,
					});
					const expected_new_title = win.__("New {0}", [win.__("Contact")]);
					expect(new_document.raw_title).to.equal(expected_new_title);
					expect_sidebar_title(
						new_document.sidebar,
						expected_new_title,
						new_document_name
					);
				});
			});
		});

		cy.new_form("ToDo");
		cy.window()
			.its("cur_frm")
			.then((frm) => {
				expect(frm.is_new()).to.be.ok;
				expect(frm.get_title()).not.to.equal(frm.doc.name);
			});
		cy.get(".layout-side-section.right > .form-sidebar").should("not.be.visible");
	});

	it("navigates between documents with child table list filters applied", () => {
		cy.visit("/desk/contact");

		cy.clear_filters();
		cy.get('.standard-filter-section [data-fieldname="name"] input')
			.type("Test Form Contact 3")
			.blur();
		cy.click_listview_row_item_with_text("Test Form Contact 3");

		// clear filters
		cy.visit("/desk/contact");
		cy.clear_filters();
	});

	it("validates behaviour of Data options validations in child table", () => {
		// test email validations for set_invalid controller
		let website_input = "website.in";
		let valid_email = "user@email.com";

		cy.visit("/desk/contact/new");
		cy.fill_field("company_name", "Test Company");

		cy.get('.frappe-control[data-fieldname="email_ids"]').as("table");
		cy.get("@table").find("button.grid-add-row").click();
		cy.get("@table").find('[data-idx="1"]').as("row1");

		cy.get("@row1").click();
		cy.get("@row1").find("input.input-with-feedback.form-control").as("email_input1");

		cy.get("@email_input1").type(website_input, { waitForAnimations: false });

		cy.get("@table").find("button.grid-add-row").click();
		cy.get("@table").find('[data-idx="2"]').as("row2");
		cy.get("@row2").click();
		cy.get("@row2").find("input.input-with-feedback.form-control").as("email_input2");
		cy.get("@email_input2").type(valid_email, { waitForAnimations: false });

		cy.get("@row1").click();
		cy.get("@email_input1").should("have.class", "invalid");

		cy.get("@row2").click();
		cy.get("@email_input2").should("not.have.class", "invalid");
	});

	it("Jump to field in collapsed section", { scrollBehavior: false }, () => {
		cy.new_form("User");

		jump_to_field("Location"); // this is in collapsed section
		type_value("Bermuda");

		cy.get_field("location").should("have.value", "Bermuda");
	});

	it("update docfield property using set_df_property in child table", () => {
		cy.visit("/desk/contact/Test Form Contact 1");
		cy.window()
			.its("cur_frm")
			.then((frm) => {
				cy.get('.frappe-control[data-fieldname="phone_nos"]').as("table");

				// set property before form_render event of child table
				cy.get("@table")
					.find('[data-idx="1"]')
					.invoke("attr", "data-name")
					.then((cdn) => {
						frm.set_df_property(
							"phone_nos",
							"hidden",
							1,
							"Contact Phone",
							"is_primary_phone",
							cdn
						);
					});

				cy.get("@table").find('[data-idx="1"] .btn-open-row').click();
				cy.get(".grid-row-open").as("table-form");
				cy.get("@table-form")
					.find('.frappe-control[data-fieldname="is_primary_phone"]')
					.should("be.hidden");
				cy.get("@table-form").find(".grid-footer-toolbar").click();

				// set property on form_render event of child table
				cy.get("@table").find('[data-idx="1"] .btn-open-row').click();
				cy.get("@table")
					.find('[data-idx="1"]')
					.invoke("attr", "data-name")
					.then((cdn) => {
						frm.set_df_property(
							"phone_nos",
							"hidden",
							0,
							"Contact Phone",
							"is_primary_phone",
							cdn
						);
					});

				cy.get(".grid-row-open").as("table-form");
				cy.get("@table-form")
					.find('.frappe-control[data-fieldname="is_primary_phone"]')
					.should("be.visible");
				cy.get("@table-form").find(".grid-footer-toolbar").click();
			});
	});
});
