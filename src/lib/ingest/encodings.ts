/**
 * Text encodings the CSV picker offers. `auto` keeps the default guess: UTF-8
 * when the bytes are valid UTF-8, otherwise windows-1253. Kept free of
 * server-only imports so the import wizard can use the list.
 */
export const CSV_ENCODINGS = ["auto", "utf-8", "windows-1253", "iso-8859-7", "windows-1252"] as const;

export type CsvEncoding = (typeof CSV_ENCODINGS)[number];

export const CSV_ENCODING_LABELS: Record<CsvEncoding, string> = {
  auto: "Auto-detect",
  "utf-8": "UTF-8",
  "windows-1253": "Windows-1253 (Greek)",
  "iso-8859-7": "ISO-8859-7 (Greek)",
  "windows-1252": "Windows-1252 (Western)",
};

export function isCsvEncoding(value: string): value is CsvEncoding {
  return (CSV_ENCODINGS as readonly string[]).includes(value);
}
