import type Database from "better-sqlite3";

/**
 * Hand-written migrations, applied in order and tracked with `user_version`.
 * Keeping them in the bundle avoids depending on a migrations folder at
 * runtime.
 *
 * These migrations are the single source of truth for the database shape.
 * `src/db/schema.ts` mirrors it for Drizzle queries, and
 * `src/db/__tests__/migrate.test.ts` fails when the two disagree. To change
 * the schema: edit `schema.ts`, append a new migration here with the next
 * version number (never edit a released one), and run the tests.
 */
export const MIGRATIONS: readonly { readonly version: number; readonly sql: string }[] = [
  {
    version: 1,
    sql: `
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  org TEXT NOT NULL,
  person TEXT NOT NULL,
  type TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EUR',
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX accounts_identity ON accounts (org, person, type, currency);

CREATE TABLE parsers (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  prompt TEXT NOT NULL,
  spec TEXT NOT NULL,
  header_signature TEXT NOT NULL,
  sample_header TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  model TEXT,
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX parsers_account_version ON parsers (account_id, version);

CREATE TABLE statements (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  file_hash TEXT NOT NULL,
  raw TEXT NOT NULL,
  row_count INTEGER NOT NULL DEFAULT 0,
  parser_id TEXT REFERENCES parsers(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'uploaded',
  report TEXT,
  created_at TEXT NOT NULL,
  imported_at TEXT
);
CREATE UNIQUE INDEX statements_file_hash ON statements (file_hash);
CREATE INDEX statements_account ON statements (account_id);

CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  parent_id TEXT,
  path TEXT NOT NULL,
  name TEXT NOT NULL,
  code TEXT,
  depth INTEGER NOT NULL,
  kind TEXT NOT NULL,
  is_seed INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX categories_path ON categories (path);
CREATE INDEX categories_parent ON categories (parent_id);

CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  statement_id TEXT REFERENCES statements(id) ON DELETE SET NULL,
  source_row INTEGER,
  fingerprint TEXT NOT NULL,
  similarity_key TEXT NOT NULL,
  posted_at TEXT NOT NULL,
  value_date TEXT,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EUR',
  description TEXT NOT NULL,
  counterparty TEXT,
  vendor TEXT,
  balance_cents INTEGER,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  category_path TEXT,
  confidence REAL,
  reason TEXT,
  source TEXT,
  rule_id TEXT,
  status TEXT NOT NULL DEFAULT 'uncategorized',
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX transactions_fingerprint ON transactions (account_id, fingerprint);
CREATE INDEX transactions_status ON transactions (status);
CREATE INDEX transactions_account_date ON transactions (account_id, posted_at);
CREATE INDEX transactions_similarity ON transactions (account_id, similarity_key);
CREATE INDEX transactions_category ON transactions (category_id);

CREATE TABLE rules (
  id TEXT PRIMARY KEY,
  prompt_text TEXT NOT NULL,
  matcher TEXT NOT NULL,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  category_path TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 100,
  status TEXT NOT NULL DEFAULT 'proposed',
  provenance TEXT NOT NULL DEFAULT 'user',
  source_transaction_id TEXT,
  hit_count INTEGER NOT NULL DEFAULT 0,
  last_matched_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX rules_status ON rules (status);

CREATE TABLE decisions (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL,
  action TEXT NOT NULL,
  category_path TEXT,
  source TEXT,
  rule_id TEXT,
  model TEXT,
  payload TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX decisions_txn ON decisions (transaction_id);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE llm_calls (
  id TEXT PRIMARY KEY,
  task TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  cost_usd REAL,
  duration_ms INTEGER,
  ok INTEGER NOT NULL DEFAULT 1,
  error TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX llm_calls_task ON llm_calls (task);
`,
  },
  {
    version: 2,
    sql: `
CREATE INDEX IF NOT EXISTS transactions_date ON transactions (posted_at);
`,
  },
  {
    version: 3,
    sql: `
CREATE TABLE transfers (
  id TEXT PRIMARY KEY,
  debit_transaction_id TEXT NOT NULL,
  credit_transaction_id TEXT NOT NULL,
  score REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'confirmed',
  method TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX transfers_pair ON transfers (debit_transaction_id, credit_transaction_id);
CREATE INDEX transfers_debit ON transfers (debit_transaction_id);
CREATE INDEX transfers_credit ON transfers (credit_transaction_id);

ALTER TABLE transactions ADD COLUMN transfer_id TEXT REFERENCES transfers(id) ON DELETE SET NULL;
CREATE INDEX transactions_transfer ON transactions (transfer_id);
`,
  },
  {
    version: 4,
    sql: `
CREATE TABLE deleted_fingerprints (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  description TEXT NOT NULL,
  posted_at TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  deleted_at TEXT NOT NULL
);
CREATE UNIQUE INDEX deleted_fingerprints_key ON deleted_fingerprints (account_id, fingerprint);
`,
  },
  {
    version: 5,
    sql: `
CREATE TABLE person_context (
  person TEXT PRIMARY KEY,
  display_name TEXT,
  birth_date TEXT,
  employment_type TEXT,
  job_title TEXT,
  employer TEXT,
  employment_start_date TEXT,
  net_salary_annual_cents INTEGER,
  variable_pay_annual_cents INTEGER,
  currency TEXT,
  pay_frequency TEXT,
  tax_residency TEXT,
  dependants INTEGER,
  retirement_target_age INTEGER,
  notes TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE household_context (
  id TEXT PRIMARY KEY,
  name TEXT,
  country TEXT,
  city TEXT,
  base_currency TEXT NOT NULL DEFAULT 'EUR',
  tax_year_start_month INTEGER NOT NULL DEFAULT 1,
  household_size INTEGER,
  dependants INTEGER,
  housing_tenure TEXT,
  monthly_housing_cost_cents INTEGER,
  mortgage_rate_pct REAL,
  mortgage_end_date TEXT,
  emergency_fund_target_months INTEGER,
  savings_rate_target_pct INTEGER,
  risk_tolerance TEXT,
  vehicles INTEGER,
  goals TEXT,
  notes TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE budgets (
  category_path TEXT PRIMARY KEY,
  monthly_cents INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
`,
  },
  {
    version: 6,
    sql: `
CREATE TABLE mcp_tokens (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'read',
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);

CREATE TABLE mcp_audit (
  id TEXT PRIMARY KEY,
  token_id TEXT,
  at TEXT NOT NULL,
  method TEXT,
  tool TEXT,
  status INTEGER NOT NULL
);
CREATE INDEX mcp_audit_at ON mcp_audit (at);
`,
  },
  {
    version: 7,
    sql: `
ALTER TABLE accounts ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
ALTER TABLE statements ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
`,
  },
  {
    version: 8,
    sql: `
ALTER TABLE statements ADD COLUMN opening_balance_cents INTEGER;
ALTER TABLE statements ADD COLUMN closing_balance_cents INTEGER;
ALTER TABLE statements ADD COLUMN balance_source TEXT;
`,
  },
  {
    version: 9,
    sql: `
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  user_agent TEXT
);
CREATE INDEX sessions_expires_at ON sessions (expires_at);
`,
  },
];

/** The schema version this build of the code expects (`PRAGMA user_version`). */
export const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

/**
 * Applies every pending migration, each in its own transaction. `target`
 * stops at an earlier version; tests use it to build databases as an older
 * release would have left them.
 */
export function runMigrations(sqlite: Database.Database, target: number = SCHEMA_VERSION): void {
  const current = sqlite.pragma("user_version", { simple: true }) as number;
  for (const migration of MIGRATIONS) {
    if (migration.version <= current || migration.version > target) continue;
    sqlite.exec("BEGIN");
    try {
      sqlite.exec(migration.sql);
      sqlite.pragma(`user_version = ${migration.version}`);
      sqlite.exec("COMMIT");
    } catch (error) {
      sqlite.exec("ROLLBACK");
      throw error;
    }
  }
}
