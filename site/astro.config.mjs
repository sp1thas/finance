// @ts-check
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import { BASE, REPO_URL, SITE_URL } from './site.config.mjs';

// Docs pages are generated from ../docs, ../CONTRIBUTING.md and ../SECURITY.md by
// scripts/sync-docs.mjs. SITE_URL and SITE_BASE (see site.config.mjs) move the site to a
// custom domain without code changes.
export default defineConfig({
  site: SITE_URL,
  base: BASE || '/',
  trailingSlash: 'always',
  integrations: [
    starlight({
      title: 'Pennyloom',
      description:
        'Local-first bank statement categoriser: CSV or Excel in, one categorised CSV out. Parsers written by an LLM once, run deterministically; rules before any model.',
      social: [{ icon: 'github', label: 'GitHub', href: REPO_URL }],
      sidebar: [
        {
          label: 'Guide',
          items: [
            { label: 'Demo video', slug: 'demo' },
            { label: 'Install', slug: 'install' },
            { label: 'Importing statements', slug: 'importing' },
            { label: 'Rules and categories', slug: 'rules' },
            { label: 'Backup and restore', slug: 'backup' },
            { label: 'Upgrading', slug: 'upgrading' },
            { label: 'Raspberry Pi 5', slug: 'raspberry-pi' },
            { label: 'Umbrel, YunoHost, PikaPods, Unraid', slug: 'distribution' },
          ],
        },
        {
          label: 'AI and privacy',
          items: [
            { label: 'What is sent to the model', slug: 'ai-data-flow' },
            { label: 'Model endpoints', slug: 'llm-endpoints' },
            { label: 'Context and MCP', slug: 'mcp' },
          ],
        },
        {
          label: 'Features',
          items: [{ label: 'Greek 30% e-spending', slug: 'greek-e-spending' }],
        },
        {
          label: 'Security',
          items: [
            { label: 'Threat model', slug: 'threat-model' },
            { label: 'Security policy', slug: 'security-policy' },
          ],
        },
        {
          label: 'Project',
          items: [
            { label: 'Compared with other tools', slug: 'comparison' },
            { label: 'Cloud design (draft)', slug: 'cloud/design' },
            { label: 'Hosted version waitlist', slug: 'waitlist' },
            { label: 'Contributing', slug: 'contributing' },
          ],
        },
      ],
    }),
  ],
});
