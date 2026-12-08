# Greek 30% e-spending tracker

`/e-spending` estimates, for each person with an account, how far they are from the electronic-spending requirement of the Greek income tax code. It shows the shortfall, the extra tax if nothing changes, and an alert such as "€1,234.56 short, 3 weeks left".

**This is an estimate, not tax advice.** The return uses the figures banks report to AADE, which can differ from what Pennyloom sees. Nothing is filed or sent anywhere.

## The rule

The rule is ΚΦΕ (ν. 4172/2013) άρθρο 15 παρ. 6, added by ν. 4646/2019 άρθρο 7 and in force since tax year 2020. All parameters live in [`src/lib/tax/gr-espending-params.ts`](../src/lib/tax/gr-espending-params.ts), one entry per tax year with sources in comments. A change in the law is a one-line edit there. The values were last checked on 2026-12-08.

| parameter | value | source |
| --- | --- | --- |
| Required spending | 30% of real income (employment, pensions, business, property) | [Α.1163/2020](https://www.e-nomothesia.gr/kat-oikonomia/forologia/upourgike-apophase-a-1163-2020-phek-3119b-28-7-2020.html) art. 2 |
| Cap | At most €20,000 of required **spending**, reached at about €66,667 of income. It is not a cap on income. | Α.1163/2020 art. 2: "μέχρι είκοσι χιλιάδες (20.000) ευρώ δαπανών" |
| Penalty | 22% of the shortfall, added to the tax | Α.1163/2020 art. 7 |
| Health counted twice | Outpatient medical, dental and paramedical services (COICOP 06.2.1, 06.2.2, 06.2.3), tax years 2022 to 2027 | ν. 4876/2021 άρθρο 50; [ΥΑ 35565 ΕΞ 2022](https://www.taxheaven.gr/circulars/39127/35565-ex-16-03-2022); [ν. 5246/2025 άρθρο 4](https://www.taxheaven.gr/law/5246/2025/arthro/4) (to 2026); [ΑΑΔΕ Ο.3055/2026](https://www.taxheaven.gr/circulars/55964/o-3055-2026), ν. 5355/2026 (to 2027) |
| Payment methods | Debit, credit and prepaid cards, transfers, direct debits and standing orders, e-banking, e-wallets. Cash does not count. | Α.1163/2020 art. 1 and 5 |
| Excluded spending | Rent, vehicle purchases (bicycles aside), road tax, boats and aircraft. Taxes and loan instalments are not consumption. | Α.1163/2020 art. 4 |
| Exempt | Among others: 70 or older by 31 December, 80%+ disability, judicial support, minors, compulsory military service, small villages and islands, ΚΕΑ recipients, long-term patients, prisoners | Α.1163/2020 art. 3 |
| Spouses | Each spouse has their own requirement. On a joint return, one spouse's surplus can cover the other's shortfall. | Α.1163/2020 art. 6 |

## How Pennyloom estimates it

- **Income** is the net salary plus variable pay entered in Context, or the taxable income set on the tracker. The law uses real taxable income, which is usually higher than net pay, so set it for a closer figure.
- **Electronic spending** means every outflow on an imported bank or card statement, because each moved through a card, a transfer or a direct debit. The exceptions are:
  - **internal transfers**, which are never counted or listed;
  - cash withdrawals, taxes, loan principal and transfers to people (`Expenses:Excluded`, `Expenses:Non-Consumption`);
  - anything not under `Expenses`;
  - uncategorised rows;
  - rows marked excluded in the ledger;
  - rent (`Expenses:Housing:Actual-rentals`) and vehicle purchases (`Expenses:Transport:Purchase-vehicles`).
- **Refunds** into a spending category are subtracted.
- **Health counted twice** applies to anything under `Expenses:Health:Outpatient-care` (medical, dental and other outpatient services). Medicines, hospitals and labs count once.
- **Your choices:** every listed transaction shows why it was or was not counted. **Count it** or **Leave out** overrides the heuristic for that row, and **Reset** returns it. Choices, the taxable income and the exemption flag are stored in the `settings` table under `eSpending`.
- **Time left** counts days to 31 December, including today. "N weeks left" rounds down to whole weeks, and the last six days are shown as days.

## Uncertain, read conservatively

The following are flagged on the page:

- Psychologists are not named in ΥΑ 35565/2022. They count twice only if they are filed under the outpatient categories.
- Insurance premiums (COICOP group 12) are not named in the sources read. They are left out until you include them.
- Payments outside the EU/EEA do not count. Pennyloom cannot tell where a payment was made, so foreign-currency rows are left out until you include them.
- **Not modelled:**
  - the reduced 20% rate when rent and loan instalments exceed 60% of income;
  - the €5,000 cap when an account is seized;
  - moving a spouse's surplus, beyond showing a combined figure.
- A year with no entry in the parameters module reuses the latest earlier values, does not double health spending, and is marked as assumed.
