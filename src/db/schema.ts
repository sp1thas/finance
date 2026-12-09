import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/** A statement source: organisation + person + account type. */
export const accounts = sqliteTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    org: text("org").notNull(),
    person: text("person").notNull(),
    type: text("type").notNull(),
    currency: text("currency").notNull().default("EUR"),
    createdAt: text("created_at").notNull(),
    /** Created by "Load demo data"; removed in one action with everything that hangs off it. */
    isDemo: integer("is_demo", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [uniqueIndex("accounts_identity").on(t.org, t.person, t.type, t.currency)],
);

/**
 * An LLM-authored parser. The prose prompt is the source of truth; the spec is
 * the machine-executable compile of it, applied deterministically on import.
 */
export const parsers = sqliteTable(
  "parsers",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    prompt: text("prompt").notNull(),
    spec: text("spec").notNull(), // JSON of ParserSpec
    headerSignature: text("header_signature").notNull(),
    sampleHeader: text("sample_header").notNull(),
    status: text("status").notNull().default("draft"), // draft | approved | archived
    model: text("model"),
    notes: text("notes"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("parsers_account_version").on(t.accountId, t.version)],
);

/** An uploaded CSV. Raw content is kept so imports are reproducible. */
export const statements = sqliteTable(
  "statements",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    fileHash: text("file_hash").notNull(),
    raw: text("raw").notNull(),
    rowCount: integer("row_count").notNull().default(0),
    parserId: text("parser_id").references(() => parsers.id, { onDelete: "set null" }),
    status: text("status").notNull().default("uploaded"), // uploaded | imported
    report: text("report"), // JSON import report
    createdAt: text("created_at").notNull(),
    importedAt: text("imported_at"),
    /** One of the synthetic demo statements, not something the owner uploaded. */
    isDemo: integer("is_demo", { mode: "boolean" }).notNull().default(false),
    /** Optional statement balances in cents, for reconciliation (see src/lib/reconcile.ts). */
    openingBalanceCents: integer("opening_balance_cents"),
    closingBalanceCents: integer("closing_balance_cents"),
    balanceSource: text("balance_source"), // file | manual
  },
  (t) => [
    uniqueIndex("statements_file_hash").on(t.fileHash),
    index("statements_account").on(t.accountId),
  ],
);

/** COICOP tree. First three levels under Expenses are fixed. */
export const categories = sqliteTable(
  "categories",
  {
    id: text("id").primaryKey(),
    parentId: text("parent_id"),
    path: text("path").notNull(),
    name: text("name").notNull(),
    code: text("code"),
    depth: integer("depth").notNull(),
    kind: text("kind").notNull(), // root | division | group | class | leaf
    isSeed: integer("is_seed", { mode: "boolean" }).notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("categories_path").on(t.path), index("categories_parent").on(t.parentId)],
);

/** A pair of legs that move money between two of the household's accounts. */
export const transfers = sqliteTable(
  "transfers",
  {
    id: text("id").primaryKey(),
    debitTransactionId: text("debit_transaction_id").notNull(),
    creditTransactionId: text("credit_transaction_id").notNull(),
    score: real("score").notNull().default(0),
    status: text("status").notNull().default("confirmed"), // confirmed | dismissed
    method: text("method").notNull().default("manual"), // manual | suggested
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("transfers_pair").on(t.debitTransactionId, t.creditTransactionId),
    index("transfers_debit").on(t.debitTransactionId),
    index("transfers_credit").on(t.creditTransactionId),
  ],
);

export const transactions = sqliteTable(
  "transactions",
  {
    id: text("id").primaryKey(), // ULID, stable and exported
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    statementId: text("statement_id").references(() => statements.id, { onDelete: "set null" }),
    transferId: text("transfer_id").references(() => transfers.id, { onDelete: "set null" }),
    sourceRow: integer("source_row"),
    fingerprint: text("fingerprint").notNull(),
    similarityKey: text("similarity_key").notNull(),
    postedAt: text("posted_at").notNull(),
    valueDate: text("value_date"),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("EUR"),
    description: text("description").notNull(),
    counterparty: text("counterparty"),
    vendor: text("vendor"),
    balanceCents: integer("balance_cents"),
    categoryId: text("category_id").references(() => categories.id, { onDelete: "set null" }),
    categoryPath: text("category_path"),
    confidence: real("confidence"),
    reason: text("reason"),
    source: text("source"), // rule | memory | ai | manual
    ruleId: text("rule_id"),
    status: text("status").notNull().default("uncategorized"), // uncategorized | suggested | approved | excluded
    notes: text("notes"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("transactions_fingerprint").on(t.accountId, t.fingerprint),
    index("transactions_status").on(t.status),
    index("transactions_date").on(t.postedAt),
    index("transactions_transfer").on(t.transferId),
    index("transactions_account_date").on(t.accountId, t.postedAt),
    index("transactions_similarity").on(t.accountId, t.similarityKey),
    index("transactions_category").on(t.categoryId),
  ],
);

/**
 * A fingerprint the owner deleted on purpose. Imports skip it, so a re-import
 * cannot resurrect a row that was removed as a duplicate.
 */
export const deletedFingerprints = sqliteTable(
  "deleted_fingerprints",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    fingerprint: text("fingerprint").notNull(),
    description: text("description").notNull(),
    postedAt: text("posted_at").notNull(),
    amountCents: integer("amount_cents").notNull(),
    deletedAt: text("deleted_at").notNull(),
  },
  (t) => [uniqueIndex("deleted_fingerprints_key").on(t.accountId, t.fingerprint)],
);

/** A rule is an LLM prompt compiled into a matcher. */
export const rules = sqliteTable(
  "rules",
  {
    id: text("id").primaryKey(),
    promptText: text("prompt_text").notNull(),
    matcher: text("matcher").notNull(), // JSON RuleMatcher
    categoryId: text("category_id").references(() => categories.id, { onDelete: "set null" }),
    categoryPath: text("category_path").notNull(),
    priority: integer("priority").notNull().default(100),
    status: text("status").notNull().default("proposed"), // proposed | approved | disabled
    provenance: text("provenance").notNull().default("user"), // user | ai | from-transaction
    sourceTransactionId: text("source_transaction_id"),
    hitCount: integer("hit_count").notNull().default(0),
    lastMatchedAt: text("last_matched_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("rules_status").on(t.status)],
);

/** Audit trail of every categorisation decision. */
export const decisions = sqliteTable(
  "decisions",
  {
    id: text("id").primaryKey(),
    transactionId: text("transaction_id").notNull(),
    action: text("action").notNull(), // suggested | approved | overridden | rule-created | rule-approved
    categoryPath: text("category_path"),
    source: text("source"),
    ruleId: text("rule_id"),
    model: text("model"),
    payload: text("payload"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("decisions_txn").on(t.transactionId)],
);

/** Facts about one earner, keyed on the slug the accounts already use. */
export const personContext = sqliteTable("person_context", {
  person: text("person").primaryKey(),
  displayName: text("display_name"),
  birthDate: text("birth_date"),
  employmentType: text("employment_type"),
  jobTitle: text("job_title"),
  employer: text("employer"),
  employmentStartDate: text("employment_start_date"),
  netSalaryAnnualCents: integer("net_salary_annual_cents"),
  variablePayAnnualCents: integer("variable_pay_annual_cents"),
  currency: text("currency"),
  payFrequency: text("pay_frequency"),
  taxResidency: text("tax_residency"),
  dependants: integer("dependants"),
  retirementTargetAge: integer("retirement_target_age"),
  notes: text("notes"),
  updatedAt: text("updated_at").notNull(),
});

/** One row, id = "household". */
export const householdContext = sqliteTable("household_context", {
  id: text("id").primaryKey(),
  name: text("name"),
  country: text("country"),
  city: text("city"),
  baseCurrency: text("base_currency").notNull().default("EUR"),
  taxYearStartMonth: integer("tax_year_start_month").notNull().default(1),
  householdSize: integer("household_size"),
  dependants: integer("dependants"),
  housingTenure: text("housing_tenure"),
  monthlyHousingCostCents: integer("monthly_housing_cost_cents"),
  mortgageRatePct: real("mortgage_rate_pct"),
  mortgageEndDate: text("mortgage_end_date"),
  emergencyFundTargetMonths: integer("emergency_fund_target_months"),
  savingsRateTargetPct: integer("savings_rate_target_pct"),
  riskTolerance: text("risk_tolerance"),
  vehicles: integer("vehicles"),
  goals: text("goals"),
  notes: text("notes"),
  updatedAt: text("updated_at").notNull(),
});

/** A monthly cap per category path, compared against actuals. */
export const budgets = sqliteTable("budgets", {
  categoryPath: text("category_path").primaryKey(),
  monthlyCents: integer("monthly_cents").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const llmCalls = sqliteTable(
  "llm_calls",
  {
    id: text("id").primaryKey(),
    task: text("task").notNull(), // parser | categorize | rule
    model: text("model").notNull(),
    promptTokens: integer("prompt_tokens"),
    completionTokens: integer("completion_tokens"),
    costUsd: real("cost_usd"),
    durationMs: integer("duration_ms"),
    ok: integer("ok", { mode: "boolean" }).notNull().default(true),
    error: text("error"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("llm_calls_task").on(t.task)],
);

export type Account = typeof accounts.$inferSelect;
export type Parser = typeof parsers.$inferSelect;
export type Statement = typeof statements.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Transaction = typeof transactions.$inferSelect;
export type Rule = typeof rules.$inferSelect;

export const mcpTokens = sqliteTable("mcp_tokens", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  prefix: text("prefix").notNull(),
  scope: text("scope").notNull().default("read"),
  createdAt: text("created_at").notNull(),
  lastUsedAt: text("last_used_at"),
  revokedAt: text("revoked_at"),
});

export const mcpAudit = sqliteTable(
  "mcp_audit",
  {
    id: text("id").primaryKey(),
    tokenId: text("token_id"),
    at: text("at").notNull(),
    method: text("method"),
    tool: text("tool"),
    status: integer("status").notNull(),
  },
  (t) => [index("mcp_audit_at").on(t.at)],
);

/**
 * Signed-in browser sessions (#116). `id` is the SHA-256 (hex) of the random session id carried in
 * the cookie, never the id itself. Signing out deletes the row; a token whose row is gone is refused.
 */
export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    createdAt: text("created_at").notNull(),
    lastSeenAt: text("last_seen_at").notNull(),
    expiresAt: text("expires_at").notNull(),
    /** A short browser and OS summary such as "Firefox on Linux", never the full header. */
    userAgent: text("user_agent"),
  },
  (t) => [index("sessions_expires_at").on(t.expiresAt)],
);
