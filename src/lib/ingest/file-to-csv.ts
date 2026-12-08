import { PublicError } from "@/lib/errors";
import ExcelJS from "exceljs";
import { inspectXlsxArchive, XLSX_LIMITS } from "@/lib/ingest/limits";

export type IngestSource = "csv" | "xlsx";

export type IngestResult = {
  csv: string;
  source: IngestSource;
  sheetName?: string;
  encoding?: string;
};

/** xlsx is a zip (PK), legacy xls is an OLE compound file. */
export function looksLikeSpreadsheet(
  buffer: Buffer,
  filename: string,
): IngestSource | "xls" | null {
  const name = filename.toLowerCase();
  if (name.endsWith(".xlsx")) return "xlsx";
  if (name.endsWith(".xls")) return "xls";
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b) return "xlsx";
  if (
    buffer.length >= 4 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0
  ) {
    return "xls";
  }
  return null;
}

/**
 * UTF-8 when the bytes are valid UTF-8 (a literal U+FFFD in the file is kept),
 * otherwise Windows-1253, which Greek bank exports often use. Never throws.
 */
export function decodeText(buffer: Buffer): { text: string; encoding: string } {
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(buffer), encoding: "utf-8" };
  } catch {
    return { text: new TextDecoder("windows-1253").decode(buffer), encoding: "windows-1253" };
  }
}

function isoDate(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return isoDate(value);
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "string") return value;

  const record = value as unknown as Record<string, unknown>;
  if (Array.isArray(record.richText)) {
    return record.richText
      .map((part) => (typeof (part as { text?: string }).text === "string" ? (part as { text: string }).text : ""))
      .join("");
  }
  if (record.result instanceof Date) return isoDate(record.result);
  if (typeof record.result === "number" || typeof record.result === "string") {
    return String(record.result);
  }
  if (typeof record.text === "string") return record.text;
  if ("error" in record) return "";
  return "";
}

function escapeCsv(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * Turns an uploaded file into CSV text. Spreadsheets are flattened to their
 * first non-empty sheet; dates become ISO so the parser does not have to
 * guess Excel's serial numbers.
 */
export async function fileToCsv(buffer: Buffer, filename: string): Promise<IngestResult> {
  if (filename.toLowerCase().endsWith(".xlsm")) {
    throw new PublicError("Macro-enabled workbooks (.xlsm) are not supported. Save the sheet as .xlsx or CSV first.", 415);
  }
  const kind = looksLikeSpreadsheet(buffer, filename);

  if (kind === "xls") {
    throw new PublicError("Legacy .xls is not supported. Save the sheet as .xlsx or CSV first.");
  }

  if (kind === "xlsx") {
    inspectXlsxArchive(buffer);
    const workbook = new ExcelJS.Workbook();
    // exceljs types Buffer without @types/node's generics; the value is the same.
    await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const sheet =
      workbook.worksheets.find((candidate) => candidate.rowCount > 0) ?? workbook.worksheets[0];
    if (!sheet) throw new PublicError("The workbook has no sheets");
    if (workbook.worksheets.length > XLSX_LIMITS.maxSheets) {
      throw new PublicError(`That workbook has more than ${XLSX_LIMITS.maxSheets} sheets`, 422);
    }
    if (sheet.rowCount > XLSX_LIMITS.maxRows || sheet.rowCount * Math.max(sheet.columnCount, 1) > XLSX_LIMITS.maxCells) {
      throw new PublicError("That sheet is too large to import (limits: 50,000 rows and 1,000,000 cells)", 422);
    }

    const lines: string[] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      const width = Math.max(row.cellCount, 1);
      for (let index = 1; index <= width; index += 1) {
        cells.push(escapeCsv(cellText(row.getCell(index).value)));
      }
      lines.push(cells.join(","));
    });

    return { csv: lines.join("\n"), source: "xlsx", sheetName: sheet.name };
  }

  const { text, encoding } = decodeText(buffer);
  return { csv: text.replace(/^\uFEFF/, ""), source: "csv", encoding };
}
