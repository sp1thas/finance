import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { parse } from "@babel/parser";
import { describe, expect, it } from "vitest";

/**
 * Guard against new hardcoded user-facing strings in the UI. Every .tsx file
 * under src/app and src/components is parsed and these are flagged unless
 * allowlisted below:
 *
 * - JSX text with a letter in it (`<p>Hello</p>`);
 * - string literals rendered as JSX children (`{ok ? "Yes" : "No"}`);
 * - string values of user-facing props (title, placeholder, aria-label, alt,
 *   label, description, hint, eyebrow, …), literal or in a `{"…"}` container;
 * - object properties with those names holding a sentence (`{ label: "Two words" }`);
 * - sentences passed to `setError`/`setMessage`-style state setters, `alert` and `confirm`.
 *
 * The fix is a dictionary lookup: add the English text to
 * src/lib/i18n/messages/en/<namespace>.ts, the Greek to messages/el/, and
 * render `t("key")`. See "Adding UI strings" in AGENTS.md.
 */

const ROOT = join(__dirname, "..", "..", "..");
const SCANNED = ["src/app", "src/components"];

/** Text that is the same in every language: product and protocol names, symbols, units. */
const ALLOWED_TEXT = new Set([
  "Pennyloom",
  "L",
  // Keyboard shortcut keys shown in <Kbd> (review queue).
  "j",
  "k",
  "OpenRouter",
  "MCP",
  "CSV",
  "XLSX",
  "JSON",
  "IBAN",
  "COICOP",
  "API",
  "URL",
  "SQLite",
  "LLM",
  "AADE",
  "ΑΑΔΕ",
  "USD",
  "EUR",
  "English",
  "Ελληνικά",
]);

/** Props whose string value is shown to the reader. */
const TEXT_PROPS = new Set([
  "title",
  "placeholder",
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "aria-valuetext",
  "alt",
  "label",
  "description",
  "hint",
  "eyebrow",
  "emptyLabel",
  "confirmLabel",
  "message",
]);

const SETTER = /^(set(Error|Message|Notice|Status|Info|Toast|Flash|Feedback|Result)\w*|alert|confirm|toast)$/;

const LETTER = /\p{L}/u;

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name === "api" || name === "__tests__") continue;
      out.push(...filesUnder(path));
    } else if (name.endsWith(".tsx")) {
      out.push(path);
    }
  }
  return out;
}

/**
 * Identifiers rather than prose: one token with a digit or one of _ . : / @ -
 * (env names, model ids, key prefixes such as "sk-or-v1-…"), or an all-caps name.
 */
const CODE_LIKE = /^(?=.*[\d_.:/@-])[\p{L}\p{N}_.:/@+-]+…?$|^[A-Z][A-Z0-9_]+$/u;

/** Elements whose text is code or a key name, the same in every language. */
const CODE_ELEMENTS = new Set(["code", "kbd", "pre", "samp"]);

function isUserText(value: string): boolean {
  const text = value.replace(/\s+/g, " ").trim();
  if (!text || !LETTER.test(text) || CODE_LIKE.test(text)) return false;
  return !ALLOWED_TEXT.has(text);
}

function elementName(node: Node | null): string {
  if (!node || node.type !== "JSXElement") return "";
  const name = (node.openingElement as Node).name as Node;
  return name.type === "JSXIdentifier" ? (name.name as string) : "";
}

function isSentence(value: string): boolean {
  return isUserText(value) && /\p{L}\s+\p{L}/u.test(value);
}

type Node = { type: string; loc?: { start: { line: number } }; [key: string]: unknown };

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && typeof (value as Node).type === "string";
}

function literalText(node: unknown): string | null {
  if (!isNode(node)) return null;
  if (node.type === "StringLiteral") return node.value as string;
  if (node.type === "TemplateLiteral") {
    return (node.quasis as Node[]).map((quasi) => (quasi.value as { cooked: string }).cooked).join(" ");
  }
  return null;
}

/** String literals that end up as rendered text: the literal itself or either branch of `a ? b : c` / `a && b`. */
function renderedLiterals(node: unknown): Node[] {
  if (!isNode(node)) return [];
  if (node.type === "StringLiteral" || node.type === "TemplateLiteral") return [node];
  if (node.type === "ConditionalExpression") return [...renderedLiterals(node.consequent), ...renderedLiterals(node.alternate)];
  if (node.type === "LogicalExpression") return renderedLiterals(node.right);
  return [];
}

function findHardcoded(source: string): { line: number; text: string }[] {
  const ast = parse(source, { sourceType: "module", plugins: ["jsx", "typescript"] });
  const found: { line: number; text: string }[] = [];
  const flag = (node: Node, text: string) => found.push({ line: node.loc?.start.line ?? 0, text: text.trim() });

  const visit = (node: unknown, parent: Node | null) => {
    if (Array.isArray(node)) {
      for (const child of node) visit(child, parent);
      return;
    }
    if (!isNode(node)) return;

    switch (node.type) {
      case "JSXText":
        if (!CODE_ELEMENTS.has(elementName(parent)) && isUserText(node.value as string)) {
          flag(node, node.value as string);
        }
        break;
      case "JSXExpressionContainer":
        const inMarkup = parent && (parent.type === "JSXElement" || parent.type === "JSXFragment");
        if (inMarkup && !CODE_ELEMENTS.has(elementName(parent))) {
          for (const literal of renderedLiterals(node.expression)) {
            const text = literalText(literal);
            if (text !== null && isUserText(text)) flag(literal, text);
          }
        }
        break;
      case "JSXAttribute": {
        const name = node.name as Node;
        const propName = name.type === "JSXIdentifier" ? (name.name as string) : "";
        if (TEXT_PROPS.has(propName)) {
          const value = node.value as Node | null;
          const literals =
            value?.type === "JSXExpressionContainer" ? renderedLiterals(value.expression) : value ? [value] : [];
          for (const literal of literals) {
            const text = literalText(literal);
            if (text !== null && isUserText(text)) flag(literal, text);
          }
        }
        break;
      }
      case "ObjectProperty": {
        const key = node.key as Node;
        const keyName = key.type === "Identifier" ? (key.name as string) : key.type === "StringLiteral" ? (key.value as string) : "";
        const text = literalText(node.value);
        if (TEXT_PROPS.has(keyName) && text !== null && isSentence(text)) flag(node.value as Node, text);
        break;
      }
      case "CallExpression": {
        const callee = node.callee as Node;
        if (callee.type === "Identifier" && SETTER.test(callee.name as string)) {
          for (const argument of node.arguments as Node[]) {
            for (const literal of renderedLiterals(argument)) {
              const text = literalText(literal);
              if (text !== null && isSentence(text)) flag(literal, text);
            }
          }
        }
        break;
      }
    }

    for (const [key, value] of Object.entries(node)) {
      if (key === "loc" || key === "start" || key === "end" || key === "extra" || key === "comments") continue;
      if (key === "leadingComments" || key === "trailingComments" || key === "innerComments") continue;
      if (typeof value === "object" && value !== null) visit(value, node);
    }
  };

  visit(ast.program, null);
  return found;
}

const files = SCANNED.flatMap((dir) => filesUnder(join(ROOT, dir)))
  .map((path) => relative(ROOT, path))
  .sort();

describe("no hardcoded UI strings", () => {
  it("scans the UI", () => {
    expect(files.length).toBeGreaterThan(40);
  });

  it.each(files)("%s", (file) => {
    const found = findHardcoded(readFileSync(join(ROOT, file), "utf8"));
    expect(found.map(({ line, text }) => `${file}:${line} ${JSON.stringify(text)}`)).toEqual([]);
  });

  it("catches the patterns it promises to", () => {
    const sample = `
      export function X({ ok }: { ok: boolean }) {
        const [, setError] = useState("");
        setError("Could not save the file");
        const items = [{ label: "Two words" }, { label: "key" }];
        return (
          <div title="Tooltip text" aria-label={"Label text"} className="text-ink">
            Hello there
            {ok ? "Yes" : t("no")}
            <Field label="Name" hint={\`Use \${1} words\`} />
            Pennyloom {" "} · 42
            <Input placeholder="openai/gpt-4o-mini" title="TXN_HOME" />
            <code>npm run restore</code>
            <kbd>j</kbd>
          </div>
        );
      }`;
    expect(findHardcoded(sample).map((hit) => hit.text)).toEqual([
      "Could not save the file",
      "Two words",
      "Tooltip text",
      "Label text",
      "Hello there",
      "Yes",
      "Name",
      "Use   words",
    ]);
  });
});
