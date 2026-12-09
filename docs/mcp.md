# Context and MCP

`/context` holds the facts the transactions cannot tell: where the household lives, when its tax year starts, what housing costs, its goals and targets, each earner's employment and pay, and a monthly cap per category compared against actuals. You enter these facts yourself; Pennyloom never infers them from transactions or lets a model overwrite them.

## Read-only MCP endpoint

The same data, plus the ledger, is exposed over the [Model Context Protocol](https://modelcontextprotocol.io) at `/api/mcp` (streamable HTTP), so an AI assistant can analyse your finances and recommend changes. The surface is deliberately **read-only**: no tool can write to the ledger, approve a rule or confirm a transfer. Every change still happens in the UI, where you approve it.

- Tools: `get_context`, `list_accounts`, `list_categories`, `query_transactions`, `summarize_spending`, `budget_status`, `get_uncategorised`, `find_duplicates`, `list_rules`, `list_transfers`, `get_transaction`
- Resources: `ledger://context`, `ledger://taxonomy`, `ledger://accounts`
- Prompts: `monthly_review`, `family_budget_check`, `rule_from_merchants`

## Tokens

On the Context page, create one named bearer token per client and revoke any of them individually.

- Tokens are stored only as SHA-256 hashes and shown once.
- Each token shows when it was last used, and the last calls are listed without their arguments.
- Calls are rate limited per token (120 a minute; `PENNYLOOM_MCP_RATE_LIMIT` changes it).

## Connecting a client

```json
{
  "mcp": {
    "pennyloom": {
      "type": "remote",
      "url": "http://localhost:3000/api/mcp",
      "headers": { "Authorization": "Bearer <token from /context>" }
    }
  }
}
```

The exact shape depends on the client; what matters is the URL and the `Authorization` header. Keep in mind that whatever an MCP client reads, its model provider sees. The [threat model](threat-model.md) covers what that means.
