# Navrang Drapes operations dashboard

The role-based operations, inventory, Instagram planner and owner-only finance dashboard for Navrang Drapes.

- `web/`: the website, served by GitHub Pages, with ID/password login, your logo and the store theme.
- `apps-script/`: the Google Apps Script backend. It handles logins, checks roles on every request, stores data in a Google Sheet, syncs Shopify every 15 minutes and emails reports from Gmail.
- `web/calc.js` and `apps-script/Calc.gs` are the same file. The website and the emailed reports use identical maths.

Setup steps are in [SETUP.md](SETUP.md).

## Security model

- Passwords are stored only as salted, repeatedly hashed values in the `Users` tab.
- Every request carries a session token that expires after 6 hours. Five wrong passwords lock an ID for 15 minutes.
- The backend decides what each role receives. Finance tabs (`Fin_*`), the user list and report settings are only sent to owners. Interns get purchase quantities but not suppliers.
- Text that starts with `=`, `+`, `-` or `@` is saved as plain text, so nobody can plant a formula in the Sheet.
- No secrets live in this repository. The Shopify credentials stay in the script's private Script properties.
