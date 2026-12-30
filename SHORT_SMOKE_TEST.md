# DocCraft Studio — Short Pre-Publish Smoke Test

- [ ] **Document types:** Select Invoice, Quote, and Simple Contract in turn. Confirm the preview updates to the matching layout and displays the relevant fields.
- [ ] **Currency and calculations:** Change the currency (including a zero-decimal currency such as JPY), then adjust an item amount, tax, and discount. Confirm totals and formatting update correctly.
- [ ] **Free and Pro:** Confirm Pro-only controls are locked in Free mode. Open Unlock Pro and check the QvaPay configured/unconfigured state. Enable local Pro preview, verify the Executive Pro style and saved profiles unlock, then revoke it. Do not treat local activation as payment verification.
- [ ] **Responsive layout:** Check desktop, tablet, and 360px-wide mobile viewports. Confirm the editor, preview, FAQ, and modal fit without page-level horizontal scrolling.
- [ ] **Exports:** Print or save each document type as PDF and confirm only the clean document is printed. Download HTML and open it to check its layout and content.
- [ ] **Browser console:** Reload the app and repeat the checks. Confirm there are no uncaught errors, failed local resources, or Content Security Policy violations.
- [ ] **Deployed headers:** After deployment, run `curl.exe -sSI https://doccraft-studio-3ta.pages.dev/` and confirm the security headers documented in `SECURITY.md` are present.
