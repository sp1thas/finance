import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { fileToCsv, looksLikeSpreadsheet } from "@/lib/ingest/file-to-csv";
import { guessSpec } from "@/lib/parser/guess";
import { applyParserSpec } from "@/lib/parser/apply";

async function buildWorkbook(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Κινήσεις");
  sheet.addRow(["ΗΜ/ΝΙΑ ΚΙΝΗΣΗΣ", "ΠΕΡΙΓΡΑΦΗ", "ΠΟΣΟ"]);
  sheet.addRow([new Date("2025-09-02T00:00:00Z"), "ΑΓΟΡΑ, ΜΕ ΚΑΡΤΑ", -45.2]);
  sheet.addRow([new Date("2025-09-03T00:00:00Z"), 'He said "hi"', 1234.56]);
  const written = await workbook.xlsx.writeBuffer();
  return Buffer.from(written as ArrayBuffer);
}

describe("file ingestion", () => {
  it("detects spreadsheets by extension and magic bytes", () => {
    expect(looksLikeSpreadsheet(Buffer.from(""), "a.xlsx")).toBe("xlsx");
    expect(looksLikeSpreadsheet(Buffer.from(""), "a.xls")).toBe("xls");
    expect(looksLikeSpreadsheet(Buffer.from([0x50, 0x4b, 0x03, 0x04]), "blob")).toBe("xlsx");
    expect(looksLikeSpreadsheet(Buffer.from("a,b"), "a.csv")).toBeNull();
  });

  it("flattens the first sheet to CSV with ISO dates and escaped cells", async () => {
    const result = await fileToCsv(await buildWorkbook(), "statement.xlsx");
    expect(result.source).toBe("xlsx");
    expect(result.sheetName).toBe("Κινήσεις");
    const lines = result.csv.split("\n");
    expect(lines[0]).toBe("ΗΜ/ΝΙΑ ΚΙΝΗΣΗΣ,ΠΕΡΙΓΡΑΦΗ,ΠΟΣΟ");
    expect(lines[1]).toBe('2025-09-02,"ΑΓΟΡΑ, ΜΕ ΚΑΡΤΑ",-45.2');
    expect(lines[2]).toBe('2025-09-03,"He said ""hi""",1234.56');
  });

  it("produces CSV the parser can read", async () => {
    const result = await fileToCsv(await buildWorkbook(), "statement.xlsx");
    const guess = guessSpec(result.csv);
    expect(guess.spec.columns.date).toBe("ΗΜ/ΝΙΑ ΚΙΝΗΣΗΣ");
    expect(guess.spec.columns.amount).toBe("ΠΟΣΟ");

    const parsed = applyParserSpec(result.csv, guess.spec);
    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.transactions[0]).toMatchObject({ postedAt: "2025-09-02", amountCents: -4520 });
    expect(parsed.transactions[1]).toMatchObject({ postedAt: "2025-09-03", amountCents: 123456 });
  });

  it("passes CSV through and strips a BOM", async () => {
    const result = await fileToCsv(Buffer.from("\uFEFFdate,amount\n2025-09-02,-1.00"), "a.csv");
    expect(result.source).toBe("csv");
    expect(result.csv.startsWith("date")).toBe(true);
  });

  it("refuses legacy xls with a readable message", async () => {
    const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    await expect(fileToCsv(ole, "old.xls")).rejects.toThrow(/Legacy \.xls/);
  });
});
