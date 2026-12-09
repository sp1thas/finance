# Community parser samples

One short, **synthetic** statement per community parser in [`parsers/`](../../parsers/), named like the parser (`parsers/n26-csv.json` reads `fixtures/parsers/n26-csv.csv`). `src/lib/__tests__/community-parsers.test.ts` reads each sample with its parser.

The header row is copied from the bank's export; every row below it is invented. No real statements, names, IBANs, card numbers, merchants or amounts, not even redacted ones. How to write one: [Adding a bank parser](../../CONTRIBUTING.md#adding-a-bank-parser).

These samples are not part of **Load demo data**; the app's own fixtures are in [`fixtures/statements/`](../statements/).
