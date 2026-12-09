# Compared with other tools

How Pennyloom compares with Actual Budget, Firefly III, YNAB and Monarch Money, so you can tell quickly whether it fits. Each claim about another product comes from that product's own website, documentation, pricing page or repository, read on 2026-12-09, and links to the page it came from. "Not verified" means the pages we could read did not settle it. It does not mean the feature is missing. Products change, so check the linked page before you decide. Corrections are welcome as an issue or pull request.

Pennyloom does one thing: it turns bank statement files into a categorised ledger and one CSV. The other four are complete budgeting apps, and several of them are older and better at things Pennyloom does not try to do. See [Where the others are stronger](#where-the-others-are-stronger).

<!-- comparison:start -->
| | Pennyloom | Actual Budget | Firefly III | YNAB | Monarch Money |
| --- | --- | --- | --- | --- | --- |
| **Self-hosted** | Yes: Docker image or Node, one SQLite file | Yes, on your own server [A1] | Yes, "completely self-hosted" [F1] | No, hosted service on Heroku and AWS [Y1] | No self-hosting found; the company runs the service [M1] |
| **Open source licence** | AGPL-3.0 | MIT [A2] | AGPL-3.0 [F1] | Not verified | No; the terms forbid trying to discover the source code [M1] |
| **Where your data lives** | Your machine (`$TXN_HOME`); the ledger leaves it only when you call a model | On your device and your Actual server; optional end-to-end encryption [A3] | Your server [F1] | YNAB's cloud, operated from the United States [Y2] | Monarch's cloud; location not verified [M2] |
| **Bank import** | CSV or XLSX upload; a parser per account, written once by an LLM (or a heuristic) and then run as data. No bank sync | CSV, QIF, OFX, QFX and CAMT files [A4]; bank sync with your own credentials via GoCardless (EU, closed to new accounts), Enable Banking (EU), SimpleFIN (North America), Akahu (NZ) or Pluggy.ai (Brazil) [A5] | Separate Data Importer: CSV, CAMT.052 and CAMT.053 files, plus third-party data providers [F2] | Direct import for "select US, Canadian, UK, and EU Banks" via Plaid and MX; file import elsewhere [Y3] [Y1] | Plaid, Finicity, MX and Spinwheel [M2], 13,000+ institutions [M3], US and Canada [M4]; CSV import not verified |
| **LLM categorisation, and who sees the data** | Optional. A model you choose: OpenRouter or a local OpenAI-compatible server (Ollama, LM Studio). You see the exact request and its cost before it is sent; names and account numbers can be redacted | No AI feature found in the docs; categories are learned by rules [A6] | "No AI, no cloud" [F1] | The privacy policy says YNAB may use AI to categorise transactions; the provider is not verified [Y2] | AI Assistant on third-party models such as OpenAI, under agreements that they do not store data [M2] [M5]; AI categorisation not verified |
| **Rules engine** | A rule is a sentence plus a compiled matcher (text, regex, amount, direction, AND/OR), tested against history and approved by you. Rules run before any model | Conditions including regex, actions on category, payee, notes and more, pre/default/post stages, rules created from your edits [A6] | "Rule based transaction handling" with your own rules [F1] | Not verified | Rules that categorise transactions automatically [M6] |
| **Multi-currency** | A currency per account; no exchange-rate conversion | Not verified | "Supports any currency you want" [F1] | One currency per plan [Y3] | Not verified |
| **Budgeting style** | Tracking: monthly caps per category and budget versus actual in reports | Envelope budgeting [A7] | Budgets, categories, tags and piggy banks [F1] | Plan what every unit of money is for before spending it [Y4] | Flex budgeting or category budgeting [M6] |
| **API and MCP** | Read-only MCP endpoint with a revocable token per client; no write access by design | Node.js API package, no HTTP endpoints [A8]; MCP not verified | REST JSON API [F1]; MCP not verified | Mostly read-only REST API and an official MCP server [Y5] | Official Monarch MCP [M4]; public API not verified |
| **Greek specifics** | 30% e-spending tracker, Greek UI, windows-1253 statements, Greek bank headers | Not verified (none found) | Not verified (none found) | Not verified (none found) | Not verified (none found) |
| **Price** | Free | Free [A2]; hosted on PikaPods for about $1.50 a month [A9] | Free; donations and paid hosting partners [F1] | $14.99 a month or $109 a year, 34-day trial [Y3] | Core $14.99 a month or $99.99 a year, 7-day trial [M7] [M3] |
| **Mobile apps** | None; web UI only | Installable web app; official iOS app in beta, no Android app [A10] | Not verified | iPhone, iPad, Android and Apple Watch [Y6] | iPhone, iPad and Android [M4] |
| **Maturity** | Beta (0.9.0-beta.1), a young project | 30.8k GitHub stars [A2] | 25.4k GitHub stars [F1] | In business since 2004 [Y4] | SOC 2 certified [M5] |

Sources, all read on 2026-12-09:

- Actual Budget: A1 [Installing Actual][A1] · A2 [GitHub repository][A2] · A3 [Syncing across devices][A3] · A4 [Importing transactions][A4] · A5 [Bank sync][A5] · A6 [Rules][A6] · A7 [Home page][A7] · A8 [API][A8] · A9 [PikaPods][A9] · A10 [FAQ][A10]
- Firefly III: F1 [GitHub repository and README][F1] · F2 [Data Importer README][F2]. The firefly-iii.org documentation refused automated requests on that day, so only the repositories were read.
- YNAB: Y1 [Security][Y1] · Y2 [Privacy policy][Y2] · Y3 [Pricing][Y3] · Y4 [Home page][Y4] · Y5 [API][Y5] · Y6 [Features][Y6]
- Monarch Money: M1 [Terms][M1] · M2 [Privacy policy][M2] · M3 [Home page][M3] · M4 [Download][M4] · M5 [Security][M5] · M6 [Budgeting][M6] · M7 [Pricing][M7]. The help centre refused automated requests on that day.

[A1]: https://actualbudget.org/docs/install/
[A2]: https://github.com/actualbudget/actual
[A3]: https://actualbudget.org/docs/getting-started/sync
[A4]: https://actualbudget.org/docs/transactions/importing
[A5]: https://actualbudget.org/docs/advanced/bank-sync
[A6]: https://actualbudget.org/docs/budgeting/rules/
[A7]: https://actualbudget.org/
[A8]: https://actualbudget.org/docs/api/
[A9]: https://actualbudget.org/docs/install/pikapods
[A10]: https://actualbudget.org/docs/faq
[F1]: https://github.com/firefly-iii/firefly-iii
[F2]: https://github.com/firefly-iii/data-importer
[Y1]: https://www.ynab.com/security
[Y2]: https://www.ynab.com/privacy-policy
[Y3]: https://www.ynab.com/pricing
[Y4]: https://www.ynab.com/
[Y5]: https://api.ynab.com/
[Y6]: https://www.ynab.com/features
[M1]: https://www.monarch.com/terms
[M2]: https://www.monarch.com/privacy
[M3]: https://www.monarch.com/
[M4]: https://www.monarch.com/download
[M5]: https://www.monarch.com/security
[M6]: https://www.monarch.com/features/budgeting
[M7]: https://www.monarch.com/pricing
<!-- comparison:end -->

## Where the others are stronger

- **Bank sync.** Actual Budget, Firefly III (through its Data Importer), YNAB and Monarch can pull transactions from banks. Pennyloom only reads the files you download, so every import is a manual step.
- **Mobile.** YNAB and Monarch have native phone apps, and Actual Budget has an installable web app and an iOS beta. Pennyloom has no mobile app.
- **Budgeting.** Actual Budget and YNAB are built around envelope or zero-based budgeting, and Monarch has two budgeting styles. Pennyloom tracks spending against monthly caps and does not plan money forward.
- **Maturity.** Actual Budget and Firefly III have large communities and years of releases. YNAB has been in business since 2004, and Monarch publishes a SOC 2 certification. Pennyloom is in beta.
- **Multi-currency.** Firefly III supports any currency. Pennyloom keeps a currency per account but does not convert between them.
- **Sync across devices.** Actual Budget syncs a local copy between devices, with optional end-to-end encryption. Pennyloom is one server you open in a browser.

## Where Pennyloom is different

- **Parsers are data.** A model writes a parser once per account: a prose description you can read and edit, plus a JSON spec. Every import after that applies the spec deterministically. It costs no tokens and gives the same result every time. No bank-specific code exists, so a new bank is a new parser, not a code change. See [importing.md](importing.md).
- **Rules before the model.** Approved rules categorise first and cost nothing; merchant memory comes next, and only what is left goes to the model. Every decision you make offers to become a rule, tested against history before you approve it. See [rules.md](rules.md).
- **You choose who sees your data.** No model is needed for parsing, dedup, rules or export. When you use one, it can be local, you see the exact request first, and identifiers can be redacted. See [ai-data-flow.md](ai-data-flow.md).
- **Greek specifics.** It tracks the 30% e-spending requirement per person, reads windows-1253 statements and Greek bank headers, and the UI is in Greek and English. See [greek-e-spending.md](greek-e-spending.md).
- **MCP for analysis, never for writes.** An assistant can read the ledger, budgets and household context over MCP. Approving rules and changing data stay in the UI. See [mcp.md](mcp.md).
- **Local-first.** One SQLite file on your machine, loopback-only by default, and a single categorised CSV with stable ids for your own spreadsheets.
