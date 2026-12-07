import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getDb } from "@/db";
import { accounts, decisions, transactions } from "@/db/schema";
import { currentMonth } from "@/lib/context/budgets";
import { loadAnalyticsRows } from "@/lib/server/analytics";
import { aggregate, UNCATEGORIZED_KEY } from "@/lib/analytics/aggregate";
import { accountLabel, loadAccounts, terminalCategories } from "@/lib/server/categories";
import { budgetStatus, loadBudgets, loadHousehold, loadPeople } from "@/lib/server/context";
import { findDuplicateGroups, searchTransactions } from "@/lib/server/transactions";
import { loadRules } from "@/lib/server/rules";
import { loadConfirmedTransfers, loadTransferSuggestions } from "@/lib/server/transfers";
import { loadUnreviewedClusters } from "@/lib/server/review";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const month = z.string().regex(/^\d{4}-\d{2}$/);

function json(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

function compactTransaction(row: {
  id: string;
  postedAt: string;
  amountCents: number;
  currency: string;
  description: string;
  vendor: string | null;
  categoryPath: string | null;
  status: string;
  accountLabel: string;
}) {
  return {
    id: row.id,
    date: row.postedAt,
    amount: row.amountCents / 100,
    currency: row.currency,
    description: row.description,
    vendor: row.vendor,
    category: row.categoryPath,
    status: row.status,
    account: row.accountLabel,
  };
}

export function buildMcpServer(): McpServer {
  const server = new McpServer(
    { name: "ledgerlens", version: "1.0.0" },
    {
      instructions:
        "Ledgerlens is a household ledger. Start with get_context, then read the numbers with summarize_spending, query_transactions or budget_status before advising. All tools are read-only; categories must come from list_categories.",
    },
  );

  server.registerTool(
    "get_context",
    {
      title: "Household and people context",
      description:
        "Household facts, per-person employment and pay, and the monthly budget caps. Call this first: the numbers only mean something against this frame.",
      inputSchema: {},
    },
    async () => {
      const household = loadHousehold();
      const people = loadPeople().map((entry) => ({
        person: entry.person,
        accountCount: entry.accountCount,
        ...(entry.profile ?? {}),
      }));
      return json({
        household: {
          name: household.name,
          country: household.country,
          city: household.city,
          baseCurrency: household.baseCurrency,
          taxYearStartMonth: household.taxYearStartMonth,
          householdSize: household.householdSize,
          dependants: household.dependants,
          housingTenure: household.housingTenure,
          monthlyHousingCost: household.monthlyHousingCostCents == null ? null : household.monthlyHousingCostCents / 100,
          mortgageRatePct: household.mortgageRatePct,
          mortgageEndDate: household.mortgageEndDate,
          emergencyFundTargetMonths: household.emergencyFundTargetMonths,
          savingsRateTargetPct: household.savingsRateTargetPct,
          riskTolerance: household.riskTolerance,
          vehicles: household.vehicles,
          goals: household.goals ? JSON.parse(household.goals) : [],
          notes: household.notes,
        },
        people,
        budgets: loadBudgets(),
      });
    },
  );

  server.registerTool(
    "list_accounts",
    {
      title: "Accounts",
      description: "Every account with its organisation, person, type and currency. Use the id for filters.",
      inputSchema: {},
    },
    async () =>
      json(
        loadAccounts().map((account) => ({
          id: account.id,
          label: accountLabel(account),
          org: account.org,
          person: account.person,
          type: account.type,
          currency: account.currency,
        })),
      ),
  );

  server.registerTool(
    "list_categories",
    {
      title: "Category tree",
      description:
        "Valid category paths. Only these paths exist; never invent one. Spend analytics can roll up to any depth.",
      inputSchema: {},
    },
    async () => json({ terminalPaths: terminalCategories().map((category) => category.path) }),
  );

  server.registerTool(
    "query_transactions",
    {
      title: "Query transactions",
      description:
        "Filtered transactions, newest first. Category is a prefix, so Expenses:Food covers the whole subtree. Use for evidence behind a total.",
      inputSchema: {
        accountId: z.string().optional(),
        person: z.string().optional(),
        from: isoDate.optional(),
        to: isoDate.optional(),
        category: z.string().optional(),
        vendor: z.string().optional(),
        status: z.enum(["uncategorized", "suggested", "approved", "excluded", "all"]).optional(),
        q: z.string().optional(),
        limit: z.number().int().min(1).max(200).optional(),
        offset: z.number().int().min(0).max(50_000).optional(),
      },
    },
    async (args) => {
      const rows = searchTransactions({
        accountId: args.accountId,
        person: args.person,
        from: args.from,
        to: args.to,
        category: args.category,
        vendor: args.vendor,
        status: args.status ?? "all",
        q: args.q,
        limit: args.limit ?? 50,
        offset: args.offset ?? 0,
      });
      return json({ count: rows.length, transactions: rows.map(compactTransaction) });
    },
  );

  server.registerTool(
    "summarize_spending",
    {
      title: "Spending summary",
      description:
        "Aggregated spend and income for a range: totals, period buckets, category rollups at a chosen depth, accounts and merchants. This is the analytics page, as data.",
      inputSchema: {
        from: isoDate,
        to: isoDate,
        granularity: z.enum(["day", "week", "month", "quarter", "year"]).optional(),
        depth: z.enum(["division", "group", "class", "leaf"]).optional(),
        stackBy: z.enum(["category", "account", "person"]).optional(),
        consumptionOnly: z.boolean().optional(),
        accountId: z.string().optional(),
        person: z.string().optional(),
      },
    },
    async (args) => {
      const previousFrom = (() => {
        const start = Date.parse(`${args.from}T00:00:00Z`);
        const end = Date.parse(`${args.to}T00:00:00Z`);
        const length = Math.round((end - start) / 86_400_000) + 1;
        return new Date(start - length * 86_400_000).toISOString().slice(0, 10);
      })();

      const rows = loadAnalyticsRows({
        from: args.from,
        to: args.to,
        previousFrom,
        accountId: args.accountId,
        person: args.person,
      });

      const analytics = aggregate(rows, {
        from: args.from,
        to: args.to,
        previousFrom,
        granularity: args.granularity ?? "month",
        depth: args.depth ?? "class",
        stackBy: args.stackBy ?? "category",
        scope: "all",
        consumptionOnly: args.consumptionOnly ?? false,
      });

      return json({
        range: { from: args.from, to: args.to },
        currency: analytics.currency,
        totals: {
          spend: analytics.totals.spendCents / 100,
          income: analytics.totals.incomeCents / 100,
          net: analytics.totals.netCents / 100,
          transactions: analytics.totals.count,
          uncategorised: analytics.totals.uncategorizedCents / 100,
          uncategorisedCount: analytics.totals.uncategorizedCount,
          excludedFromSpend: analytics.totals.excludedCents / 100,
          internalTransfersExcluded: analytics.totals.internalTransferCents / 100,
          coverage: analytics.totals.coverage,
        },
        previous: {
          spend: analytics.previous.spendCents / 100,
          income: analytics.previous.incomeCents / 100,
          net: analytics.previous.netCents / 100,
        },
        buckets: analytics.buckets.map((bucket) => ({
          label: bucket.label,
          start: bucket.start,
          end: bucket.end,
          spend: bucket.spendCents / 100,
          income: bucket.incomeCents / 100,
          net: bucket.netCents / 100,
          uncategorised: bucket.uncategorizedCents / 100,
        })),
        categories: analytics.categories.slice(0, 25).map((slice) => ({
          path: slice.path ?? UNCATEGORIZED_KEY,
          label: slice.label,
          amount: slice.amountCents / 100,
          share: slice.share,
          count: slice.count,
        })),
        accounts: analytics.accounts.map((account) => ({
          accountId: account.accountId,
          label: account.label,
          spend: account.spendCents / 100,
          income: account.incomeCents / 100,
          uncategorised: account.uncategorizedCents / 100,
        })),
        merchants: analytics.merchants.slice(0, 20).map((merchant) => ({
          vendor: merchant.vendor,
          count: merchant.count,
          total: merchant.totalCents / 100,
          share: merchant.share,
          lastSeen: merchant.lastSeen,
        })),
      });
    },
  );

  server.registerTool(
    "budget_status",
    {
      title: "Budget status",
      description: "Monthly caps against actual outflows for one month (defaults to the current one).",
      inputSchema: { month: month.optional() },
    },
    async (args) => {
      const status = budgetStatus(args.month ?? currentMonth());
      return json({
        month: status.month,
        range: { start: status.start, end: status.end },
        totals: { cap: status.totalCapCents / 100, spent: status.totalSpentCents / 100 },
        rows: status.rows.map((row) => ({
          categoryPath: row.categoryPath,
          label: row.label,
          cap: row.capCents / 100,
          spent: row.spentCents / 100,
          remaining: row.remainingCents / 100,
          usedPct: row.usedPct,
          over: row.over,
        })),
      });
    },
  );

  server.registerTool(
    "get_uncategorised",
    {
      title: "Uncategorised queue",
      description: "How much spend still has no category, the merchants behind it, and the oldest waiting rows.",
      inputSchema: { limit: z.number().int().min(1).max(100).optional() },
    },
    async (args) => {
      const limit = args.limit ?? 25;
      const rows = searchTransactions({ status: "uncategorized", limit, offset: 0 });
      const clusters = loadUnreviewedClusters(500).slice(0, 15);
      return json({
        rows: rows.map(compactTransaction),
        clusters: clusters.map((cluster) => ({
          vendor: cluster.vendor,
          count: cluster.count,
          net: cluster.netCents / 100,
          suggestedCategory: cluster.suggestedPath,
        })),
      });
    },
  );

  server.registerTool(
    "find_duplicates",
    {
      title: "Duplicate candidates",
      description: "Rows sharing account, day and amount. Same amount and different text may be a genuine repeat.",
      inputSchema: { limit: z.number().int().min(1).max(50).optional() },
    },
    async (args) =>
      json(
        findDuplicateGroups({})
          .slice(0, args.limit ?? 20)
          .map((group) => ({
            date: group.postedAt,
            amount: group.amountCents / 100,
            identicalText: group.identicalText,
            keepId: group.keepId,
            rows: group.rows.map((row) => ({
              id: row.id,
              description: row.description,
              category: row.categoryPath,
              status: row.status,
            })),
          })),
      ),
  );

  server.registerTool(
    "list_rules",
    {
      title: "Rules",
      description: "The rules in force: prose, category and how often each has fired. Useful to explain why a row was categorised.",
      inputSchema: {},
    },
    async () =>
      json(
        loadRules().map((rule) => ({
          id: rule.id,
          prompt: rule.promptText,
          category: rule.categoryPath,
          status: rule.status,
          hits: rule.hitCount,
          provenance: rule.provenance,
        })),
      ),
  );

  server.registerTool(
    "list_transfers",
    {
      title: "Internal transfers",
      description: "Suggested and confirmed pairs of legs that move money between the household's own accounts.",
      inputSchema: {},
    },
    async () => {
      const suggested = loadTransferSuggestions().slice(0, 20);
      const confirmed = loadConfirmedTransfers(20);
      return json({
        suggested: suggested.map((entry) => ({
          score: entry.score,
          reasons: entry.reasons,
          out: { id: entry.debit.id, date: entry.debit.postedAt, amount: entry.debit.amountCents / 100, account: entry.debit.accountLabel },
          in: { id: entry.credit.id, date: entry.credit.postedAt, amount: entry.credit.amountCents / 100, account: entry.credit.accountLabel },
        })),
        confirmed: confirmed.map((entry) => ({
          id: entry.id,
          date: entry.debit.postedAt,
          amount: Math.abs(entry.debit.amountCents) / 100,
          from: entry.debit.accountLabel,
          to: entry.credit.accountLabel,
          method: entry.method,
        })),
      });
    },
  );

  server.registerTool(
    "get_transaction",
    {
      title: "Transaction detail",
      description:
        "One transaction with its decision history: what was decided, by which source, and when.",
      inputSchema: { id: z.string().min(1) },
    },
    async (args) => {
      const db = getDb();
      const transaction = db.select().from(transactions).where(eq(transactions.id, args.id)).get();
      if (!transaction) return json({ error: "Transaction not found" });

      const account = db.select().from(accounts).where(eq(accounts.id, transaction.accountId)).get();
      const history = db
        .select()
        .from(decisions)
        .where(eq(decisions.transactionId, args.id))
        .orderBy(desc(decisions.createdAt))
        .limit(20)
        .all();

      return json({
        transaction: {
          id: transaction.id,
          date: transaction.postedAt,
          amount: transaction.amountCents / 100,
          currency: transaction.currency,
          description: transaction.description,
          counterparty: transaction.counterparty,
          vendor: transaction.vendor,
          category: transaction.categoryPath,
          status: transaction.status,
          source: transaction.source,
          confidence: transaction.confidence,
          reason: transaction.reason,
          account: account ? accountLabel(account) : null,
          transferId: transaction.transferId,
        },
        history: history.map((entry) => ({
          action: entry.action,
          category: entry.categoryPath,
          source: entry.source,
          ruleId: entry.ruleId,
          model: entry.model,
          at: entry.createdAt,
        })),
      });
    },
  );

  server.registerResource(
    "context",
    "ledger://context",
    {
      title: "Household context",
      description: "Household facts, people and budget caps as JSON.",
      mimeType: "application/json",
    },
    async (uri) => {
      const household = loadHousehold();
      const people = loadPeople().map((entry) => ({
        person: entry.person,
        accountCount: entry.accountCount,
        ...(entry.profile ?? {}),
      }));
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(
              {
                household: {
                  name: household.name,
                  country: household.country,
                  city: household.city,
                  baseCurrency: household.baseCurrency,
                  taxYearStartMonth: household.taxYearStartMonth,
                  householdSize: household.householdSize,
                  dependants: household.dependants,
                  housingTenure: household.housingTenure,
                  monthlyHousingCost: household.monthlyHousingCostCents == null ? null : household.monthlyHousingCostCents / 100,
                  mortgageRatePct: household.mortgageRatePct,
                  mortgageEndDate: household.mortgageEndDate,
                  emergencyFundTargetMonths: household.emergencyFundTargetMonths,
                  savingsRateTargetPct: household.savingsRateTargetPct,
                  riskTolerance: household.riskTolerance,
                  vehicles: household.vehicles,
                  goals: household.goals ? JSON.parse(household.goals) : [],
                  notes: household.notes,
                },
                people,
                budgets: loadBudgets(),
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerResource(
    "taxonomy",
    "ledger://taxonomy",
    {
      title: "Category taxonomy",
      description: "Every valid category path.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify({ paths: terminalCategories().map((category) => category.path) }, null, 2),
        },
      ],
    }),
  );

  server.registerResource(
    "accounts",
    "ledger://accounts",
    {
      title: "Accounts",
      description: "Accounts with their ids, people and currencies.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(
            loadAccounts().map((account) => ({
              id: account.id,
              label: accountLabel(account),
              org: account.org,
              person: account.person,
              type: account.type,
              currency: account.currency,
            })),
            null,
            2,
          ),
        },
      ],
    }),
  );

  server.registerPrompt(
    "monthly_review",
    {
      title: "Monthly family finance review",
      description: "Review one month against the household's context, caps and goals.",
      argsSchema: { month: month.optional() },
    },
    async (args) => {
      const target = args.month ?? currentMonth();
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                `Review the household's finances for ${target}.`,
                "Steps: call get_context, then summarize_spending for the month, then budget_status for the same month.",
                "Report: (1) what changed versus the previous period, (2) where the caps were exceeded and why, (3) how this month moves the stated goals, (4) the two or three decisions worth taking next.",
                "Be concrete and use the household's own currency. Say when the data is too thin to conclude anything.",
              ].join("\n"),
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "family_budget_check",
    {
      title: "Budget check",
      description: "Caps versus actuals, with the household's targets in view.",
      argsSchema: { month: month.optional() },
    },
    async (args) => {
      const target = args.month ?? currentMonth();
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                `Check the household's budget for ${target}.`,
                "Call get_context and budget_status, then query_transactions for any category that is over its cap.",
                "For each breach say whether it looks structural (a recurring cost that needs a new cap) or one-off.",
                "Finish with a single sentence on whether the savings target is on track.",
              ].join("\n"),
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "rule_from_merchants",
    {
      title: "Propose a categorisation rule",
      description: "Turn a merchant into a rule the owner can approve in the app.",
      argsSchema: { merchant: z.string().min(1) },
    },
    async (args) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Propose a categorisation rule for "${args.merchant}".`,
              "Call query_transactions with that vendor, then list_categories.",
              "Write one sentence naming the merchant token and the target category, plus a matcher suggestion (field, operator, literal).",
              "Do not invent a category path; if nothing fits, say so. The owner approves rules in the app, so phrase it for a human.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  return server;
}
