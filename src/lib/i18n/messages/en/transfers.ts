export const transfers = {
  metaTitle: "Transfers · Pennyloom",
  eyebrow: "Transfers",
  title: "Money moving between your own accounts",
  description:
    "An outflow from one account and an inflow to another are the same euro twice. Match the legs here and both stop counting as spend or income.",
  matchedToast: "Matched {amount} between accounts",
  dismissedToast: "Not a transfer; it will stop being suggested",
  confirmedAllToast: "Confirmed the high-confidence pairs",
  unlinkedToast: "Transfer unlinked",
  possibleTitle: "Possible transfers · {count}",
  possibleDescription:
    "Two legs, two accounts, opposite signs, same amount within three days. Confirming parks both under Equity › Internal-transfer, so they stop counting as spend and income.",
  confirmHighConfidence: "Confirm {count} high confidence",
  emptyTitle: "No unmatched pairs",
  emptyDescription:
    "Import an overlapping statement or move money between two accounts and the pair will show up here. Pairs you dismiss are remembered.",
  notATransfer: "Not a transfer",
  confirmedTitle: "Confirmed transfers · {count}",
  confirmedDescription: "These legs are excluded from spend, income and coverage until you unlink them.",
  confirmedEmpty:
    "Nothing confirmed yet. A confirmed pair is worth keeping: overlapping statements will re-suggest it otherwise.",
  outOf: "Out of",
  into: "Into",
  matchedBy: "Matched by",
  unlink: "Unlink",
  footer_one:
    "{count} pair waiting. Matching is amount-exact and account-agnostic: a transfer between any two of your accounts is internal, and the two legs no longer distort the analytics totals.",
  footer_other:
    "{count} pairs waiting. Matching is amount-exact and account-agnostic: a transfer between any two of your accounts is internal, and the two legs no longer distort the analytics totals.",
  "reason.sameAmount": "same amount",
  "reason.sameDay": "same day",
  "reason.oneDayApart": "one day apart",
  "reason.daysApart_one": "{count} day apart",
  "reason.daysApart_other": "{count} days apart",
  "reason.outflowWording": "outflow reads as a transfer",
  "reason.inflowWording": "inflow reads as a transfer",
  "reason.noWording": "no transfer wording, matched on amount and date",
  "method.suggested": "suggested",
  "method.manual": "manual",
} satisfies Record<string, string>;
