/**
 * Guard for user- and LLM-supplied rule regexes. JavaScript has no regex timeout, so a pattern
 * such as `(a+)+$` can pin the Node process. We reject the usual catastrophic shapes up front
 * (nested unbounded quantifiers, quantified alternation, backreferences), cap the pattern length
 * and cap the text a pattern is run against.
 */
export const MAX_PATTERN_LENGTH = 200;
export const MAX_INPUT_LENGTH = 1000;

export type RegexCheck = { ok: true } | { ok: false; reason: string };

type Frame = { unbounded: boolean; alternation: boolean };

const UNBOUNDED_BRACE = /^\{\d+,\}/;

export function checkRegex(raw: string): RegexCheck {
  if (raw.length === 0) return { ok: false, reason: "The regex is empty" };
  if (raw.length > MAX_PATTERN_LENGTH) {
    return { ok: false, reason: `The regex is longer than ${MAX_PATTERN_LENGTH} characters` };
  }
  try {
    new RegExp(raw, "i");
  } catch {
    return { ok: false, reason: "The regex is not valid" };
  }

  const stack: Frame[] = [{ unbounded: false, alternation: false }];
  let closed: Frame | null = null; // the group that just closed, if the previous atom was one
  let i = 0;

  const applyQuantifier = (unbounded: boolean, repeats: boolean): RegexCheck | null => {
    const top = stack[stack.length - 1];
    if (closed && ((repeats && closed.unbounded) || (unbounded && closed.alternation))) {
      return { ok: false, reason: "The regex repeats a group that itself repeats or branches (catastrophic backtracking)" };
    }
    if (unbounded) top.unbounded = true;
    closed = null;
    return null;
  };

  while (i < raw.length) {
    const ch = raw[i];
    if (ch === "\\") {
      if (/[1-9k]/.test(raw[i + 1] ?? "")) return { ok: false, reason: "Backreferences are not allowed in rules" };
      closed = null;
      i += 2;
      continue;
    }
    if (ch === "[") {
      i++;
      while (i < raw.length && raw[i] !== "]") i += raw[i] === "\\" ? 2 : 1;
      closed = null;
      i++;
      continue;
    }
    if (ch === "(") {
      stack.push({ unbounded: false, alternation: false });
      closed = null;
      i++;
      continue;
    }
    if (ch === ")") {
      const frame = stack.length > 1 ? (stack.pop() as Frame) : { unbounded: false, alternation: false };
      if (frame.unbounded) stack[stack.length - 1].unbounded = true;
      closed = frame;
      i++;
      continue;
    }
    if (ch === "|") {
      stack[stack.length - 1].alternation = true;
      closed = null;
      i++;
      continue;
    }
    if (ch === "*" || ch === "+") {
      const failure = applyQuantifier(true, true);
      if (failure) return failure;
      i++;
      if (raw[i] === "?") i++; // lazy modifier
      continue;
    }
    if (ch === "?") {
      closed = closed ? closed : null;
      i++;
      continue;
    }
    if (ch === "{") {
      const rest = raw.slice(i);
      const brace = /^\{\d+(,\d*)?\}/.exec(rest);
      if (brace) {
        const unbounded = UNBOUNDED_BRACE.test(rest);
        const max = brace[1] === undefined ? Number(/\d+/.exec(brace[0])?.[0]) : Number(brace[1].slice(1));
        const failure = applyQuantifier(unbounded, unbounded || max > 1);
        if (failure) return failure;
        i += brace[0].length;
        if (raw[i] === "?") i++;
        continue;
      }
    }
    closed = null;
    i++;
  }
  return { ok: true };
}

/** Test `raw` against `text` only when the pattern passed the guard; otherwise never matches. */
export function safeRegexTest(raw: string, text: string): boolean {
  if (!checkRegex(raw).ok) return false;
  return new RegExp(raw, "i").test(text.length > MAX_INPUT_LENGTH ? text.slice(0, MAX_INPUT_LENGTH) : text);
}
