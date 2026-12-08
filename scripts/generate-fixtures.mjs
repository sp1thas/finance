#!/usr/bin/env node
/**
 * Writes the synthetic bank statements in fixtures/statements/.
 *
 * Every name, merchant and amount below is invented. The outputs are
 * committed so tests and the demo do not need to run this script; re-run it
 * after changing the data:
 *
 *   node scripts/generate-fixtures.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "fixtures", "statements");
mkdirSync(outDir, { recursive: true });

const write = (name, data) => {
  writeFileSync(join(outDir, name), data);
  console.log(`wrote fixtures/statements/${name}`);
};

const cents = (value) => Math.round(value * 100);
const dot = (c) => (c / 100).toFixed(2);
/** 1234.5 -> "1.234,50" */
const greekNumber = (c) => {
  const negative = c < 0;
  const [whole, frac] = (Math.abs(c) / 100).toFixed(2).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${negative ? "-" : ""}${grouped},${frac}`;
};
const dmy = (iso) => iso.split("-").reverse().join("/");

/** Windows-1253 encoder built by inverting the platform decoder. */
function encodeWindows1253(text) {
  const decoder = new TextDecoder("windows-1253");
  const table = new Map();
  for (let byte = 0; byte < 256; byte += 1) {
    const char = decoder.decode(Uint8Array.of(byte));
    if (char !== "\uFFFD" && !table.has(char)) table.set(char, byte);
  }
  return Buffer.from(
    Array.from(text, (char) => {
      const byte = table.get(char);
      if (byte === undefined) throw new Error(`Cannot encode ${JSON.stringify(char)} in windows-1253`);
      return byte;
    }),
  );
}

// 1. Checking account, January: UTF-8, comma, ISO dates, one signed amount column.
const checkingJanuary = [
  ["2026-01-02", "CARD PAYMENT CORNER GROCER", -23.4],
  ["2026-01-03", "CARD PAYMENT SAMPLE CAFE", -4.5],
  ["2026-01-05", "ACME PAYROLL JANUARY", 1500],
  ["2026-01-06", "TRANSFER TO SAVINGS 0000", -200],
  ["2026-01-08", "CARD PAYMENT TRAM PASS", -30],
  ["2026-01-08", "CARD PAYMENT TRAM PASS", -30], // printed twice by the bank: an exact duplicate
  ["2026-01-12", "TRANSFER TO CARD WALLET", -100],
  ["2026-01-20", "CARD PAYMENT BOOK NOOK", -12],
  ["2026-01-28", "CARD PAYMENT CORNER GROCER", -41.15],
];

// 2. Same account, a later export that overlaps the last days of January.
const checkingOverlap = [
  ["2026-01-20", "CARD PAYMENT BOOK NOOK", -12], // already imported: exact duplicate
  ["2026-01-20", "CARD PAYMENT PAPER CORNER", -12], // same day and amount, other text: a suspect
  ["2026-01-28", "CARD PAYMENT CORNER GROCER", -41.15], // already imported
  ["2026-02-02", "CARD PAYMENT SAMPLE CAFE", -3.8],
  ["2026-02-05", "ACME PAYROLL FEBRUARY", 1500],
];

function checkingCsv(rows, opening) {
  let balance = cents(opening);
  const lines = ["Date,Description,Amount,Balance"];
  for (const [date, description, amount] of rows) {
    balance += cents(amount);
    lines.push(`${date},${description},${dot(cents(amount))},${dot(balance)}`);
  }
  return `${lines.join("\n")}\n`;
}

write("example-checking-2026-01.csv", checkingCsv(checkingJanuary, 1000));
write("example-checking-2026-02.csv", checkingCsv(checkingOverlap, 2058.95));

// 3. Savings account: semicolon, DD/MM/YYYY, separate debit and credit columns, comma decimals.
const savings = [
  ["2026-01-06", "TRANSFER FROM CHECKING 0000", null, 200], // the other leg of the checking transfer
  ["2026-01-15", "STANDING ORDER HOLIDAY POT", 25, null],
  ["2026-01-31", "INTEREST CREDITED", null, 0.42],
];
{
  const lines = ["Booking Date;Details;Debit;Credit"];
  for (const [date, details, debit, credit] of savings) {
    const fmt = (v) => (v === null ? "" : greekNumber(cents(v)));
    lines.push(`${dmy(date)};${details};${fmt(debit)};${fmt(credit)}`);
  }
  write("example-savings-2026-01.csv", `${lines.join("\r\n")}\r\n`);
}

// 4. Greek headers, windows-1253, semicolon, DD/MM/YYYY, 1.234,56 amounts.
const greek = [
  ["2026-01-04", "ΑΓΟΡΑ ΚΑΡΤΑΣ ΦΟΥΡΝΟΣ ΓΕΙΤΟΝΙΑΣ", -3.2],
  ["2026-01-07", "ΑΓΟΡΑ ΚΑΡΤΑΣ ΛΑΪΚΗ ΑΓΟΡΑ", -18.75],
  ["2026-01-07", "ΑΓΟΡΑ ΚΑΡΤΑΣ ΛΑΪΚΗ ΑΓΟΡΑ", -18.75], // exact duplicate
  ["2026-01-10", "ΠΛΗΡΩΜΗ ΛΟΓΑΡΙΑΣΜΟΥ ΡΕΥΜΑΤΟΣ", -64.3],
  ["2026-01-25", "ΜΙΣΘΟΔΟΣΙΑ ΕΤΑΙΡΕΙΑ ΔΟΚΙΜΩΝ", 1250],
  ["2026-01-27", "ΜΕΤΑΦΟΡΑ ΣΕ ΛΟΓΑΡΙΑΣΜΟ ΤΑΜΙΕΥΣΗΣ", -150],
];
{
  let balance = cents(500);
  const lines = ["Ημερομηνία;Περιγραφή;Ποσό;Υπόλοιπο"];
  for (const [date, description, amount] of greek) {
    balance += cents(amount);
    lines.push(`${dmy(date)};${description};${greekNumber(cents(amount))};${greekNumber(balance)}`);
  }
  write("example-greek-windows-1253.csv", encodeWindows1253(`${lines.join("\r\n")}\r\n`));
}

// 5. Card account as XLSX: real date cells, debit/credit, a refund, a duplicate and a top-up transfer.
const card = [
  ["2026-01-09", "ONLINE ORDER GADGET SHOP", 59.99, null],
  ["2026-01-11", "STREAMING SERVICE EXAMPLE", 9.99, null],
  ["2026-01-11", "STREAMING SERVICE EXAMPLE", 9.99, null], // exact duplicate
  ["2026-01-12", "TOP UP FROM CHECKING", null, 100], // the other leg of the checking wallet transfer
  ["2026-01-16", "REFUND GADGET SHOP", null, 59.99],
  ["2026-01-22", "TAXI RIDE DEMO CITY", 14.6, null],
];
{
  const workbook = new ExcelJS.Workbook();
  const fixed = new Date(Date.UTC(2026, 0, 31));
  workbook.creator = "pennyloom fixtures";
  workbook.created = fixed;
  workbook.modified = fixed;
  const sheet = workbook.addWorksheet("Transactions");
  sheet.addRow(["Transaction Date", "Description", "Debit", "Credit", "Currency"]);
  for (const [date, description, debit, credit] of card) {
    sheet.addRow([new Date(`${date}T00:00:00Z`), description, debit, credit, "EUR"]);
  }
  sheet.getColumn(1).numFmt = "dd/mm/yyyy";
  write("example-card-2026-01.xlsx", Buffer.from(await workbook.xlsx.writeBuffer()));
}
