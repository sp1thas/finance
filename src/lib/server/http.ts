import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AiError } from "@/lib/ai/client";
import { PublicError } from "@/lib/errors";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export function fail(error: unknown) {
  if (error instanceof ZodError) {
    return bad(
      error.issues
        .slice(0, 4)
        .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
        .join("; "),
      422,
    );
  }
  if (error instanceof AiError) {
    return bad(error.message, error.status ?? 502);
  }
  if (error instanceof PublicError) {
    return bad(error.message, error.status);
  }
  // Anything else may carry paths, SQL or stack details: log them here, tell the client only an id.
  const id = randomBytes(4).toString("hex");
  console.error(`[error ${id}]`, error);
  return bad(`Something went wrong (error id ${id}). The details are in the server log.`, 500);
}

export async function readJson<T>(request: Request): Promise<T> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = undefined;
  }
  // `null` parses fine but crashes a handler that reads a field from it (a 500 instead of a 422).
  if (body === undefined || body === null) {
    throw new ZodError([
      {
        code: "custom",
        message: "Request body must be JSON",
        path: [],
      },
    ]);
  }
  return body as T;
}
