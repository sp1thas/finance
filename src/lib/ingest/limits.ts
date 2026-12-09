import { inflateRawSync } from "node:zlib";
import { PublicError } from "@/lib/errors";

export const MAX_UPLOAD_BYTES = 6_000_000;
/** Multipart framing and the other form fields on top of the file itself. */
const BODY_SLACK = 64 * 1024;

export const XLSX_LIMITS = {
  /** Total bytes the archive may inflate to, measured by really inflating it. */
  maxUncompressed: 50_000_000,
  maxEntries: 300,
  maxSheets: 20,
  maxRows: 50_000,
  maxCells: 1_000_000,
};

export type XlsxLimits = typeof XLSX_LIMITS;

/**
 * Read a request body while counting bytes, and stop as soon as the cap is crossed, so an
 * oversized upload is never fully buffered. Returns a Request-compatible Response to parse.
 */
export async function bufferBodyWithCap(request: Request, maxFileBytes = MAX_UPLOAD_BYTES): Promise<Response> {
  const limit = maxFileBytes + BODY_SLACK;
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) {
    await request.body?.cancel().catch(() => undefined);
    throw new PublicError(`That file is larger than ${Math.round(maxFileBytes / 1_000_000)} MB`, 413);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => undefined);
        throw new PublicError(`That file is larger than ${Math.round(maxFileBytes / 1_000_000)} MB`, 413);
      }
      chunks.push(value);
    }
  }
  const body = Buffer.concat(chunks);
  return new Response(body, { headers: { "content-type": request.headers.get("content-type") ?? "" } });
}

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

/**
 * Check an .xlsx (zip) before a spreadsheet library inflates it. Every entry is really inflated
 * with a hard output cap, so a zip bomb (or an archive that lies about its sizes) is rejected
 * within the memory budget instead of exhausting the process.
 */
export function inspectXlsxArchive(buffer: Buffer, limits: XlsxLimits = XLSX_LIMITS): void {
  const reject = (message: string): never => {
    throw new PublicError(message, 422);
  };
  const minEocd = Math.max(0, buffer.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = buffer.length - 22; i >= minEocd; i -= 1) {
    if (buffer.readUInt32LE(i) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return reject("That file is not a valid .xlsx workbook");

  const count = buffer.readUInt16LE(eocd + 10);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (count === 0xffff || centralOffset === 0xffffffff) return reject("Zip64 workbooks are not supported");
  if (count > limits.maxEntries) return reject("That workbook has too many parts");

  let budget = limits.maxUncompressed;
  let cells = 0;
  let pos = centralOffset;
  for (let n = 0; n < count; n += 1) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== CEN_SIG) return reject("That file is not a valid .xlsx workbook");
    const method = buffer.readUInt16LE(pos + 10);
    const compressed = buffer.readUInt32LE(pos + 20);
    const declared = buffer.readUInt32LE(pos + 24);
    const nameLength = buffer.readUInt16LE(pos + 28);
    const extraLength = buffer.readUInt16LE(pos + 30);
    const commentLength = buffer.readUInt16LE(pos + 32);
    const localOffset = buffer.readUInt32LE(pos + 42);
    const name = buffer.toString("utf8", pos + 46, pos + 46 + nameLength);
    pos += 46 + nameLength + extraLength + commentLength;

    if (/vbaProject\.bin$/i.test(name)) return reject("Macro-enabled workbooks are not supported");
    if (declared > budget) return reject("That workbook expands to more than the allowed size");
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== LOC_SIG) {
      return reject("That file is not a valid .xlsx workbook");
    }
    const dataStart = localOffset + 30 + buffer.readUInt16LE(localOffset + 26) + buffer.readUInt16LE(localOffset + 28);
    const data = buffer.subarray(dataStart, dataStart + compressed);
    let inflated: Buffer;
    if (method === 0) {
      inflated = data;
    } else if (method === 8) {
      try {
        // maxOutputLength makes zlib throw instead of allocating past the budget.
        inflated = inflateRawSync(data, { maxOutputLength: budget });
      } catch {
        return reject("That workbook expands to more than the allowed size, or is corrupt");
      }
    } else {
      return reject("That workbook uses an unsupported compression method");
    }
    budget -= inflated.length;
    if (budget < 0) return reject("That workbook expands to more than the allowed size");

    // The row and cell limits are checked here too, on the raw sheet XML, because the spreadsheet
    // library loads every sheet whole before its own counts are known: an oversized sheet that is
    // only refused afterwards has already cost several times its size in memory.
    if (WORKSHEET_PART.test(name)) {
      const xml = inflated.toString("latin1");
      const rows = countMatches(xml, ROW_TAG);
      cells += countMatches(xml, CELL_TAG);
      if (rows > limits.maxRows || cells > limits.maxCells) {
        return reject(
          `That workbook is too large to import (limits: ${limits.maxRows.toLocaleString("en")} rows per sheet and ${limits.maxCells.toLocaleString("en")} cells)`,
        );
      }
    }
  }
}

const WORKSHEET_PART = /^xl\/worksheets\/[^/]+\.xml$/i;
/** `<row …>` and `<c …>` elements, with or without a namespace prefix. */
const ROW_TAG = /<(?:[A-Za-z_][\w.-]*:)?row[\s>/]/g;
const CELL_TAG = /<(?:[A-Za-z_][\w.-]*:)?c[\s>/]/g;

function countMatches(text: string, pattern: RegExp): number {
  pattern.lastIndex = 0;
  let count = 0;
  while (pattern.exec(text) !== null) count += 1;
  return count;
}
