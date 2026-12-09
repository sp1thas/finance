// Builds the site twice, with the waitlist repository variables unset and set to synthetic
// values, and checks /waitlist/ in each: no form and no MailerLite URL while the waitlist is
// closed; a form posting to the right endpoint, with the privacy contact, once it is open. Also
// checks that malformed variables fail. Run with `npm test` (after `npm run sync`).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { waitlistForm } from '../site.config.mjs';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');
const astro = join(site, 'node_modules', 'astro', 'bin', 'astro.mjs');
const VARS = [
  'MAILERLITE_ACCOUNT_ID',
  'MAILERLITE_FORM_ID',
  'MAILERLITE_PRICE_FIELD',
  'WAITLIST_PRIVACY_CONTACT',
];

function build(vars) {
  const outDir = mkdtempSync(join(tmpdir(), 'pennyloom-site-'));
  const env = { ...process.env };
  for (const name of VARS) delete env[name];
  Object.assign(env, vars);
  try {
    execFileSync(process.execPath, [astro, 'build', '--outDir', outDir, '--silent'], {
      cwd: site,
      env,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    return readFileSync(join(outDir, 'waitlist', 'index.html'), 'utf8');
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}

// Configuration parsing.
assert.equal(waitlistForm({}), null);
assert.equal(waitlistForm({ MAILERLITE_ACCOUNT_ID: '1', MAILERLITE_FORM_ID: '2' }), null, 'no contact, no form');
const ok = { MAILERLITE_ACCOUNT_ID: '123456', MAILERLITE_FORM_ID: '987654321', WAITLIST_PRIVACY_CONTACT: 'privacy@example.org' };
assert.deepEqual(waitlistForm(ok), {
  action: 'https://assets.mailerlite.com/jsonp/123456/forms/987654321/subscribe',
  contact: 'privacy@example.org',
  priceField: null,
});
assert.throws(() => waitlistForm({ ...ok, MAILERLITE_FORM_ID: '98/../1' }), /FORM_ID/);
assert.throws(() => waitlistForm({ ...ok, MAILERLITE_ACCOUNT_ID: 'abc' }), /ACCOUNT_ID/);
assert.throws(() => waitlistForm({ ...ok, WAITLIST_PRIVACY_CONTACT: 'nobody' }), /CONTACT/);
assert.throws(() => waitlistForm({ ...ok, MAILERLITE_PRICE_FIELD: 'x"]' }), /PRICE_FIELD/);

// Closed: no form, nothing from MailerLite, a clear notice.
const closed = build({});
assert.match(closed, /data-waitlist="soon"/);
assert.match(closed, /The waitlist opens soon/);
assert.doesNotMatch(closed, /<form[^>]*data-waitlist/);
assert.doesNotMatch(closed, /assets\.mailerlite\.com/);
assert.match(closed, /Privacy notice/);

// Open: the form posts to the configured endpoint, with the price question and the contact.
const open = build({ ...ok, MAILERLITE_PRICE_FIELD: 'cloud_price' });
assert.match(open, /<form[^>]*data-waitlist="open"/);
assert.match(open, /action="https:\/\/assets\.mailerlite\.com\/jsonp\/123456\/forms\/987654321\/subscribe"/);
assert.match(open, /name="fields\[email\]"/);
assert.match(open, /name="fields\[cloud_price\]"/);
assert.match(open, /mailto:privacy@example\.org/);
assert.doesNotMatch(open, /data-waitlist="soon"/);
// No MailerLite script on the page.
assert.doesNotMatch(open, /<script[^>]+mailerlite/i);

console.log('waitlist page builds in both states');
