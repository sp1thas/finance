import { deflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { PublicError } from "../errors";
import { fileToCsv } from "../ingest/file-to-csv";
import { bufferBodyWithCap, inspectXlsxArchive, XLSX_LIMITS } from "../ingest/limits";

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let k = 0; k < 8; k += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** A minimal zip writer; `lieAboutSize` makes the headers claim a tiny uncompressed size. */
function zip(entries: { name: string; data: Buffer }[], opts: { lieAboutSize?: boolean } = {}): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const packed = deflateRawSync(data);
    const nameBuf = Buffer.from(name);
    const declared = opts.lieAboutSize ? 10 : data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(declared, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(declared, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

const SMALL = { ...XLSX_LIMITS, maxUncompressed: 1_000_000 };

async function workbook(rows: string[][], sheets = 1): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (let s = 0; s < sheets; s += 1) {
    const sheet = wb.addWorksheet(`S${s}`);
    for (const row of rows) sheet.addRow(row);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("upload size cap", () => {
  it("stops reading an oversized body instead of buffering all of it", async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(100_000));
        if (pulled > 1000) controller.close();
      },
    });
    const request = new Request("http://localhost/api/statements", {
      method: "POST",
      body: stream,
      headers: { "content-type": "multipart/form-data; boundary=x" },
      duplex: "half",
    } as RequestInit);
    await expect(bufferBodyWithCap(request, 1_000_000)).rejects.toMatchObject({ status: 413 });
    expect(pulled).toBeLessThan(30); // ~1 MB cap, not the 100 MB offered
  });

  it("rejects up front when Content-Length already exceeds the cap", async () => {
    const request = new Request("http://localhost/x", { method: "POST", body: "x", headers: { "content-length": "99999999" } });
    await expect(bufferBodyWithCap(request, 1_000_000)).rejects.toBeInstanceOf(PublicError);
  });

  it("passes a normal multipart upload through unchanged", async () => {
    const form = new FormData();
    form.set("accountId", "a1");
    form.set("file", new File(["date,amount\n2026-01-01,1.00\n"], "s.csv"));
    const request = new Request("http://localhost/x", { method: "POST", body: form });
    const parsed = await (await bufferBodyWithCap(request)).formData();
    expect(parsed.get("accountId")).toBe("a1");
    expect(await (parsed.get("file") as File).text()).toContain("2026-01-01");
  });
});

describe("xlsx limits", () => {
  it("rejects a zip bomb within a bounded budget", () => {
    const bomb = zip([{ name: "xl/worksheets/sheet1.xml", data: Buffer.alloc(5_000_000) }]);
    expect(bomb.length).toBeLessThan(20_000);
    expect(() => inspectXlsxArchive(bomb, SMALL)).toThrow(/more than the allowed size/);
  });

  it("rejects an archive that lies about its uncompressed size", () => {
    const liar = zip([{ name: "a.xml", data: Buffer.alloc(5_000_000) }], { lieAboutSize: true });
    expect(() => inspectXlsxArchive(liar, SMALL)).toThrow(PublicError);
  });

  it("rejects many small entries that add up", () => {
    const parts = Array.from({ length: 6 }, (_, i) => ({ name: `p${i}.xml`, data: Buffer.alloc(300_000) }));
    expect(() => inspectXlsxArchive(zip(parts), SMALL)).toThrow(/allowed size/);
  });

  it("rejects macro payloads and garbage", () => {
    expect(() => inspectXlsxArchive(zip([{ name: "xl/vbaProject.bin", data: Buffer.from("x") }]))).toThrow(/Macro/);
    expect(() => inspectXlsxArchive(Buffer.from("not a zip at all, just some bytes here"))).toThrow(PublicError);
  });

  it("rejects .xlsm uploads", async () => {
    await expect(fileToCsv(await workbook([["a"]]), "book.xlsm")).rejects.toMatchObject({ status: 415 });
  });

  it("rejects workbooks with too many sheets", async () => {
    const many = await workbook([["a", "b"]], XLSX_LIMITS.maxSheets + 1);
    await expect(fileToCsv(many, "many.xlsx")).rejects.toThrow(/sheets/);
  });

  it("still imports a normal xlsx and csv", async () => {
    const xlsx = await fileToCsv(await workbook([["date", "amount"], ["2026-01-01", "12.50"]]), "ok.xlsx");
    expect(xlsx.source).toBe("xlsx");
    expect(xlsx.csv).toContain("2026-01-01,12.50");
    const csv = await fileToCsv(Buffer.from("date,amount\n2026-01-01,1.00\n"), "ok.csv");
    expect(csv.source).toBe("csv");
  });
});
