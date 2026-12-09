// Where the site is served. Defaults to the GitHub Pages project URL; a custom domain only
// needs SITE_URL and SITE_BASE (for example https://pennyloom.example and /), set as
// repository variables for the Site workflow. See site/README.md.
export const SITE_URL = (process.env.SITE_URL || 'https://sp1thas.github.io').replace(/\/+$/, '');

// Unset or empty (an unset repository variable) means the default; '/' is the domain root.
const rawBase = process.env.SITE_BASE || '/pennyloom';
// '' for a site at the domain root, otherwise '/name' (no trailing slash).
export const BASE = `/${rawBase.replace(/^\/+|\/+$/g, '')}`.replace(/^\/$/, '');

/** Absolute path of a docs page, e.g. page('install') -> '/pennyloom/install/'. */
export function page(slug) {
  return `${BASE}/${slug}/`;
}

export const REPO_URL = 'https://github.com/sp1thas/pennyloom';
