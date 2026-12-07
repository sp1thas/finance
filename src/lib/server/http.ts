import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AiError } from "@/lib/ai/client";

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
  const message = error instanceof Error ? error.message : "Unexpected error";
  return bad(message, 500);
}

export async function readJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new ZodError([
      {
        code: "custom",
        message: "Request body must be JSON",
        path: [],
      },
    ]);
  }
}
