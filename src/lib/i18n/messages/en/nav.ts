/** Sidebar, page chrome and the exposure banner. */
export const nav = {
  metaDescription: "Parse and categorise bank statements with an LLM you control.",
  overview: "Overview",
  analytics: "Analytics",
  reports: "Reports",
  import: "Import",
  accounts: "Accounts",
  review: "Review",
  transactions: "Transactions",
  transfers: "Transfers",
  rules: "Rules",
  parsers: "Parsers",
  categories: "Categories",
  context: "Context",
  eSpending: "E-spending",
  export: "Export",
  settings: "Settings",
  signOut: "Sign out",
  mainNavigation: "Main navigation",
  footer: "Local-first. SQLite on this machine, OpenRouter or a local model.",
  exposure:
    "This server is reachable beyond this computer (host {host}). Your password and ledger travel over this connection, so serve it over HTTPS (for example behind a reverse proxy) and keep the default loopback binding unless you need remote access.",
} satisfies Record<string, string>;
