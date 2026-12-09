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

// Cloud waitlist (/waitlist/). Sign-ups go to a MailerLite embedded form; its identifiers are
// build-time repository variables, so nothing is hardcoded. Until the account ID, form ID and
// privacy contact are all set, the page says "opens soon" and renders no form, so the site never
// ships a form that cannot record a sign-up. See site/README.md.
const DIGITS = /^\d{1,24}$/;
const FIELD_KEY = /^[a-z][a-z0-9_]{0,63}$/;
const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

/**
 * The waitlist form settings, or null while the waitlist is not open.
 * Throws on a malformed value, so a typo in a repository variable fails the build instead of
 * shipping a form that posts nowhere.
 */
export function waitlistForm(env = process.env) {
  const account = (env.MAILERLITE_ACCOUNT_ID || '').trim();
  const form = (env.MAILERLITE_FORM_ID || '').trim();
  const contact = (env.WAITLIST_PRIVACY_CONTACT || '').trim();
  const priceField = (env.MAILERLITE_PRICE_FIELD || '').trim();
  if (!account || !form || !contact) return null;
  if (!DIGITS.test(account)) throw new Error('MAILERLITE_ACCOUNT_ID must be digits only');
  if (!DIGITS.test(form)) throw new Error('MAILERLITE_FORM_ID must be digits only');
  if (!EMAIL.test(contact)) throw new Error('WAITLIST_PRIVACY_CONTACT must be an email address');
  if (priceField && !FIELD_KEY.test(priceField)) {
    throw new Error('MAILERLITE_PRICE_FIELD must be a MailerLite field key such as cloud_price');
  }
  return {
    // The endpoint MailerLite's "HTML code" embed posts to.
    action: `https://assets.mailerlite.com/jsonp/${account}/forms/${form}/subscribe`,
    contact,
    priceField: priceField || null,
  };
}
