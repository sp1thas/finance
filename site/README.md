# Pennyloom site

The landing page and docs at <https://sp1thas.github.io/pennyloom/>, built with [Astro Starlight](https://starlight.astro.build). It has its own `package.json` and is not part of the app build.

## Docs as code

The pages are not edited here. `scripts/sync-docs.mjs` copies `../docs/*.md`, the nested pages listed in its `EXTRA_PAGES` (such as `../docs/cloud/design.md`), `../CONTRIBUTING.md` and `../SECURITY.md` into `src/content/docs/` before every build, rewrites links between them to site URLs (links to anything else go to GitHub), reads the pinned image from `../docker-compose.yml` for the landing page, and copies the demo video and its teaser (`../docs/assets/demo.mp4`, `demo-teaser.gif`) into `public/media/`. The copies are git-ignored. To change a page, edit the file in `docs/`; every page needs a `# Title` first line. A new page also needs a sidebar entry in `astro.config.mjs`. Only the landing page (`src/content/docs/index.mdx`) lives here.

```bash
cd site
npm ci
npm run dev      # http://localhost:4321/pennyloom/
npm run build    # static site in dist/
```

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
