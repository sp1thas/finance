// Copies the repo's docs/*.md, CONTRIBUTING.md and SECURITY.md into the Starlight content
// folder, so docs/ stays the single source (docs-as-code). Also writes src/generated/meta.json
// with the Docker image pinned in docker-compose.yml, for the landing page, and copies the demo
// video and its teaser from docs/assets into public/media. The generated files are git-ignored;
// this runs before every `npm run dev` and `npm run build`.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_URL, page } from '../site.config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const out = join(here, '..', 'src', 'content', 'docs');
const generated = join(here, '..', 'src', 'generated');
const BLOB = `${REPO_URL}/blob/main`;

// Root files published as pages: repo path -> slug.
const ROOT_PAGES = { 'CONTRIBUTING.md': 'contributing', 'SECURITY.md': 'security-policy' };

function read(path) {
  return readFileSync(join(repo, path), 'utf8').replaceAll('\r\n', '\n');
}

// Maps a repo-relative path to a site slug, or null when it is not published.
function slugFor(repoPath) {
  if (ROOT_PAGES[repoPath]) return ROOT_PAGES[repoPath];
  const doc = repoPath.match(/^docs\/([\w-]+)\.md$/);
  return doc ? doc[1] : null;
}

// Rewrites relative links: published pages stay on the site, everything else goes to GitHub.
function rewriteLinks(text, fromDir) {
  return text.replace(/\]\(\s*([^)\s]+)\s*\)/g, (match, target) => {
    if (/^(https?:|mailto:|#)/.test(target)) return match;
    const [path, anchor] = target.split('#');
    const repoPath = posix.normalize(posix.join(fromDir, path));
    const hash = anchor ? `#${anchor}` : '';
    const slug = slugFor(repoPath);
    if (slug) return `](${page(slug)}${hash})`;
    return `](${BLOB}/${repoPath}${hash})`;
  });
}

// Turns a markdown file whose first line is `# Title` into Starlight front-matter + body.
function toPage(markdown, source) {
  const m = markdown.match(/^#\s+(.+)\n/);
  if (!m) throw new Error(`${source} must start with a "# Title" line`);
  const fm = [
    `title: ${JSON.stringify(m[1].trim())}`,
    `editUrl: ${JSON.stringify(`${REPO_URL}/edit/main/${source}`)}`,
  ];
  return `---\n${fm.join('\n')}\n---\n${markdown.slice(m[0].length)}`;
}

mkdirSync(out, { recursive: true });
for (const name of readdirSync(out)) {
  if (name.endsWith('.md')) rmSync(join(out, name));
}

const sources = [
  ...readdirSync(join(repo, 'docs'))
    .filter((n) => n.endsWith('.md'))
    .map((n) => `docs/${n}`),
  ...Object.keys(ROOT_PAGES),
];
for (const source of sources) {
  const md = rewriteLinks(read(source), posix.dirname(source));
  writeFileSync(join(out, `${slugFor(source)}.md`), toPage(md, source));
}

const image = read('docker-compose.yml').match(/^\s*image:\s*(\S+)/m)?.[1];
if (!image) throw new Error('docker-compose.yml has no image: line');
mkdirSync(generated, { recursive: true });
writeFileSync(join(generated, 'meta.json'), `${JSON.stringify({ image }, null, 2)}\n`);

// The demo video (docs/demo.md) is served by the site itself, so the landing page can play it.
const media = join(here, '..', 'public', 'media');
mkdirSync(media, { recursive: true });
for (const name of ['demo.mp4', 'demo-teaser.gif']) {
  copyFileSync(join(repo, 'docs', 'assets', name), join(media, name));
}

console.log(`synced ${sources.length} pages into ${out}; pinned image ${image}`);
