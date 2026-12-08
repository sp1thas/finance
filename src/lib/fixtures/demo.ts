/**
 * Categories for the synthetic demo statements, so the demo shows a
 * categorised ledger without an API key. They are written onto the demo rows
 * as `suggested` (source `demo`), never as rules: the owner still approves
 * them in Review, as with any other suggestion. The first match wins, so the
 * more specific text comes first. Transfers are left for the Transfers page;
 * the holiday pot and the taxi ride are left for a manual decision.
 */
export const DEMO_CATEGORIES: readonly { contains: string; categoryPath: string }[] = [
  { contains: "REFUND GADGET SHOP", categoryPath: "Income:Refunds" },
  { contains: "GADGET SHOP", categoryPath: "Expenses:Furnishings:Small-electric-household-appliances" },
  { contains: "CORNER GROCER", categoryPath: "Expenses:Food:Food:Ready-made-food:Supermarket" },
  { contains: "SAMPLE CAFE", categoryPath: "Expenses:Restaurants:Food-serving:Restaurants-cafes:Coffee" },
  { contains: "PAYROLL", categoryPath: "Income:Salary:Net-salary" },
  { contains: "TRAM PASS", categoryPath: "Expenses:Transport:Passenger-transport:Rail" },
  { contains: "BOOK NOOK", categoryPath: "Expenses:Recreation:Newspapers-books" },
  { contains: "PAPER CORNER", categoryPath: "Expenses:Recreation:Newspapers-books" },
  { contains: "INTEREST CREDITED", categoryPath: "Expenses:Non-Consumption:Interest-Income" },
  { contains: "STREAMING SERVICE", categoryPath: "Expenses:Recreation:Recreational-services:Cultural-services" },
  { contains: "ΦΟΥΡΝΟΣ", categoryPath: "Expenses:Food:Food:Cereals:Bread-and-bakery" },
  { contains: "ΛΑΪΚΗ ΑΓΟΡΑ", categoryPath: "Expenses:Food:Food:Vegetables" },
  { contains: "ΡΕΥΜΑΤΟΣ", categoryPath: "Expenses:Housing:Electricity-gas-fuels:Electricity" },
  { contains: "ΜΙΣΘΟΔΟΣΙΑ", categoryPath: "Income:Salary:Net-salary" },
];

export function demoCategoryFor(description: string): string | null {
  return DEMO_CATEGORIES.find((entry) => description.includes(entry.contains))?.categoryPath ?? null;
}
