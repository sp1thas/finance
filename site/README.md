# Pennyloom site

The landing page and docs at <https://sp1thas.github.io/pennyloom/>, built with [Astro Starlight](https://starlight.astro.build). It has its own `package.json` and is not part of the app build.

## Docs as code

The pages are not edited here. `scripts/sync-docs.mjs` copies `../docs/*.md`, the nested pages listed in its `EXTRA_PAGES` (such as `../docs/cloud/design.md`), `../CONTRIBUTING.md` and `../SECURITY.md` into `src/content/docs/` before every build, rewrites links between them to site URLs (links to anything else go to GitHub), reads the pinned image from `../docker-compose.yml` for the landing page, and copies the demo video and its teaser (`../docs/assets/demo.mp4`, `demo-teaser.gif`) into `public/media/`. The copies are git-ignored. To change a page, edit the file in `docs/`; every page needs a `# Title` first line. A new page also needs a sidebar entry in `astro.config.mjs`. Only the landing page (`src/content/docs/index.mdx`) and the waitlist page (`waitlist.mdx`) live here.

```bash
cd site
npm ci
npm run dev      # http://localhost:4321/pennyloom/
npm run build    # static site in dist/
npm test         # builds the waitlist page with its variables unset and set
```

The waitlist form is `src/components/WaitlistForm.astro`; see [Cloud waitlist](#cloud-waitlist-mailerlite).

## Deploy

`.github/workflows/site.yml` builds the site on every pull request that touches `site/`, `docs/`, `CONTRIBUTING.md`, `SECURITY.md` or `docker-compose.yml`, and deploys it to GitHub Pages on pushes to `main`. Pages is set to deploy from GitHub Actions (`build_type: workflow`).

## Moving to a custom domain

Where the site lives is configured, not coded: `site.config.mjs` reads `SITE_URL` (default `https://sp1thas.github.io`) and `SITE_BASE` (default `/pennyloom`). The workflow passes the repository variables of the same name when they are set. To serve at, for example, `https://pennyloom.example`:

1. **DNS.** For a subdomain such as `docs.pennyloom.example`, add a `CNAME` record pointing to `sp1thas.github.io`. For an apex domain, add `A` records to `185.199.108.153`, `185.199.109.153`, `185.199.110.153` and `185.199.111.153` (and optionally `AAAA` records to `2606:50c0:8000::153` through `2606:50c0:8003::153`). Verifying the domain under your GitHub account settings (Pages → Add a domain) protects it from takeover.
2. **Pages setting.** Set the custom domain in the repository's Settings → Pages, or `gh api -X PUT repos/sp1thas/pennyloom/pages -f cname=pennyloom.example`. With an Actions deployment this setting is what counts; a `CNAME` file is not required, though adding one at `site/public/CNAME` (containing just the domain) does no harm and documents it.
3. **Base path.** The site now lives at the domain root:

   ```bash
   gh variable set SITE_URL --repo sp1thas/pennyloom --body https://pennyloom.example
   gh variable set SITE_BASE --repo sp1thas/pennyloom --body /
   ```

4. **Redeploy** (`gh workflow run site.yml --repo sp1thas/pennyloom`), wait for the certificate, then tick **Enforce HTTPS** in Settings → Pages (`gh api -X PUT repos/sp1thas/pennyloom/pages -F https_enforced=true`).
5. Update the repository homepage (`gh repo edit sp1thas/pennyloom --homepage https://pennyloom.example`) and the site link in the README.

GitHub redirects the old `sp1thas.github.io/pennyloom/` address to the custom domain once it is set.

## Cloud waitlist (MailerLite)

`/waitlist/` collects sign-ups for a possible hosted version (issue #41) in a MailerLite group. The page is static; what makes the form appear are four repository variables, read at build time by `waitlistForm()` in `site.config.mjs` and passed by the Site workflow:

| variable | required | value |
| --- | --- | --- |
| `MAILERLITE_ACCOUNT_ID` | yes | the account number in the form's action URL (digits) |
| `MAILERLITE_FORM_ID` | yes | the form number in the form's action URL (digits) |
| `WAITLIST_PRIVACY_CONTACT` | yes | the email address the privacy notice gives for access and deletion requests |
| `MAILERLITE_PRICE_FIELD` | no | key of a MailerLite custom field for the optional "what would you pay" question (#43), e.g. `cloud_price` |

Until the three required ones are set, the page says "The waitlist opens soon" and renders no form, so the site never ships a form that cannot record a sign-up. A malformed value (an ID that is not digits, a contact that is not an email address) fails the build. `npm test` builds the page in both states and checks them; the workflow runs it on every build.

**How the form works.** MailerLite documents two ways to embed a form: its universal JavaScript snippet plus a form snippet, or a single "HTML code" snippet ([How to add a form to your website](https://www.mailerlite.com/help/how-to-add-a-form-to-your-website), [How to create an embedded form](https://www.mailerlite.com/help/how-to-create-an-embedded-form)). We use the HTML route without MailerLite's scripts: a plain `<form>` that posts `fields[email]` (plus `ml-submit=1` and `anticsrf=true`, as in the HTML snippet) to `https://assets.mailerlite.com/jsonp/<account>/forms/<form>/subscribe`. A few lines of our own JavaScript send it in the background (`fetch`, `mode: "no-cors"`) and show "check your inbox"; without JavaScript the browser posts it directly and shows MailerLite's raw reply. No MailerLite code is loaded, so the browser contacts MailerLite only when the visitor presses the button. MailerLite's docs show the HTML snippet only as an image, so when you set the form up, compare its action URL and field names with the HTML tab of your form.

**Privacy.** The page carries a privacy notice: email only by default (plus the price answer if that field is enabled), purpose (hosted-version news and one survey), consent as the legal basis, MailerLite (UAB MailerLite, Lithuania, EU) as processor, retention (until unsubscribe or deletion; the whole list deleted within 30 days if the hosted version is not built), and unsubscribe and deletion through the contact above. Keep the notice in `src/content/docs/waitlist.mdx` true if any of this changes. Double opt-in is on by default for new MailerLite forms and is toggled on the form's Overview page ([How to use double opt-in](https://www.mailerlite.com/help/how-to-use-double-opt-in-when-collecting-subscribers)); the notice promises it, so keep it on.

### Owner steps

1. **Account.** Create a MailerLite account for the project. Accept MailerLite's [data processing agreement](https://www.mailerlite.com/legal/data-processing-agreement) (you are the controller, MailerLite the processor) and keep a copy.
2. **Group.** Subscribers → Groups → create **Cloud waitlist**.
3. **Optional price field.** Subscribers → Fields → add a text field, e.g. **Cloud price** with key `cloud_price`.
4. **Form.** Forms → Embedded forms → create a form that adds to **Cloud waitlist**, with an Email field (and the price field if you made one, so MailerLite accepts it). On the form's Overview page check that **double opt-in** is on, and set the confirmation email's wording and sender. Leave reCAPTCHA off unless spam appears: it needs MailerLite's script, which this page does not load.
5. **Copy the IDs.** On the form's Overview, open the embed section → **HTML**, and find `action="https://assets.mailerlite.com/jsonp/<account>/forms/<form>/subscribe"`. The two numbers are the IDs.
6. **Set the variables and redeploy:**

   ```bash
   gh variable set MAILERLITE_ACCOUNT_ID --repo sp1thas/pennyloom --body <account>
   gh variable set MAILERLITE_FORM_ID --repo sp1thas/pennyloom --body <form>
   gh variable set WAITLIST_PRIVACY_CONTACT --repo sp1thas/pennyloom --body <privacy contact email>
   gh variable set MAILERLITE_PRICE_FIELD --repo sp1thas/pennyloom --body cloud_price   # optional
   gh workflow run site.yml --repo sp1thas/pennyloom
   ```

7. **Check it.** Open `/waitlist/`, sign up with an address you control, confirm the email, and see the subscriber appear in **Cloud waitlist** as active. Then close #41.

To close the waitlist again, delete `MAILERLITE_FORM_ID` (`gh variable delete MAILERLITE_FORM_ID --repo sp1thas/pennyloom`) and re-run the workflow.
