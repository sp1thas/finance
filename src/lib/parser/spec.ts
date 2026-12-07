import { z } from "zod";
import { DATE_FORMATS } from "./values";

/**
 * The executable half of a parser. The prose prompt is authored by the user or
 * an LLM; this spec is what actually runs, so imports are deterministic and
 * cost no tokens.
 */
export const parserSpecSchema = z
  .object({
    delimiter: z.string().min(1).max(4).describe("Field separator, e.g. ',' or ';' or '\\t'"),
    quoteChar: z.string().length(1).default('"'),
    headerRow: z.number().int().min(0).max(100).default(0).describe("0-based row index of the header"),
    dataStartRow: z.number().int().min(0).max(200).default(1).describe("0-based row index of the first data row"),
    stopOnEmptyRow: z.boolean().default(true),
    columns: z.object({
      date: z.string().describe("Header name of the movement date column"),
      valueDate: z.string().nullish(),
      description: z.string().nullish(),
      counterparty: z.string().nullish(),
      amount: z.string().nullish(),
      debit: z.string().nullish(),
      credit: z.string().nullish(),
      fee: z.string().nullish(),
      balance: z.string().nullish(),
      status: z.string().nullish(),
      currency: z.string().nullish(),
      reference: z.string().nullish(),
    }),
    dateFormat: z.enum(DATE_FORMATS),
    decimalFormat: z.enum(["dot", "comma"]).default("dot"),
    thousandsSeparator: z.enum(["none", "dot", "comma", "space"]).default("none"),
    signConvention: z.enum(["as-is", "invert"]).default("as-is"),
    debitIsNegative: z.boolean().default(true),
    statusFilter: z
      .object({
        keep: z.array(z.string()),
      })
      .nullish()
      .describe("Only keep rows whose status cell equals one of these values, case-insensitive"),
    feeHandling: z.enum(["ignore", "subtract"]).default("ignore"),
    descriptionTemplate: z
      .string()
      .nullish()
      .describe("Optional template using {Header Name} placeholders instead of a single description column"),
    currency: z.string().nullish(),
  })
  .superRefine((spec, ctx) => {
    if (!spec.columns.description && !spec.columns.counterparty && !spec.descriptionTemplate) {
      ctx.addIssue({
        code: "custom",
        message: "A parser needs a description, a counterparty, or a description template",
        path: ["columns", "description"],
      });
    }
    if (!spec.columns.amount && !spec.columns.debit && !spec.columns.credit) {
      ctx.addIssue({
        code: "custom",
        message: "A parser needs an amount column, or debit and/or credit columns",
        path: ["columns", "amount"],
      });
    }
  });

export type ParserSpec = z.infer<typeof parserSpecSchema>;

export const PARSER_SPEC_JSON_SCHEMA = z.toJSONSchema(parserSpecSchema, {
  io: "input",
  unrepresentable: "any",
});

export function headerSignature(header: string[]): string {
  return header
    .map((cell) =>
      cell
        .replace(/^\uFEFF/, "")
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9/]+/g, "-")
        .replace(/^-+|-+$/g, ""),
    )
    .join("|");
}
