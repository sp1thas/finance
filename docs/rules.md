# Rules and categories

Pennyloom categorises with rules you approve first, and only asks a model about what is left. You stay in charge: nothing is accepted automatically, and only an approved rule may touch the ledger.

## The order of decisions

In Review, **Suggest** works through a batch in this order:

1. **Approved rules**, in priority order, then by specificity. They cost nothing and run locally.
2. **Merchant memory**: how you categorised the same merchant before.
3. **A model batch**, optional, constrained to the existing category tree. Every answer is validated, and anything outside the tree is rejected. What is sent is in [ai-data-flow.md](ai-data-flow.md), and you see the cost before every call.
4. **You.** Suggestions stay suggestions until you approve them.

So a merchant you have settled with a rule never costs a token again.

## What a rule is

A rule is `{ prompt text, matcher, category, priority, status, provenance }`:

- the **prompt** is the prose you read and edit ("card payments at supermarkets are groceries");
- the **matcher** is its compiled form: `contains`, `equals`, `starts_with`, `regex`, amount comparisons, direction, combined with AND and OR.

Every categorisation you make, in Review or in the transactions table, proposes a widening rule locally, with no model involved. **Sharpen with AI** asks the rule compiler for a better matcher, and **Improve prompt** rewrites the prose against your taxonomy, accounts, existing rules and household conventions, and lists what it clarified.

## Test before you approve

A new rule is created `proposed`. Before approval the tester runs it against your whole history and reports:

- the rows it matches, with samples;
- conflicts with rules already in force;
- what it would change.

Approving can also apply the rule to matching rows already in the ledger. Matched internal transfers are never touched by rules.

## Categories

The tree is COICOP 2018 (the UN classification of individual consumption by purpose) under `Expenses`: division, group, class, then an optional leaf.

- The first three levels are fixed, so reports stay comparable. You add your own categories as leaves, from the Categories screen, and they are immediately available to rules, the categoriser and the export.
- Division **00 (Non-Consumption)** holds interest credited, direct taxes and transfers.
- `Expenses:Excluded` holds cash withdrawals, loan principal and donations.
- Neither of those counts as consumption in analytics and reports.

Category paths are always English, in every UI language.

## Analytics and reports

Everything downstream is derived from the categorised rows, never stored twice:

- `/analytics` shows where the money goes over any range, at division, group, class or leaf depth, with uncategorised rows as their own series.
- `/reports` gives a monthly or annual summary with budget versus actual, and a print view for PDF.
- `/context` holds monthly caps per category, which the reports and the MCP tools compare against actuals ([mcp.md](mcp.md)).
