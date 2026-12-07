import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { accounts } from "@/db/schema";
import { ulid } from "@/lib/ids";
import { slug } from "@/lib/taxonomy/tree";
import { fail, json, readJson } from "@/lib/server/http";

const bodySchema = z.object({
  org: z.string().trim().min(1).max(40),
  person: z.string().trim().min(1).max(40),
  type: z.string().trim().min(1).max(40),
  currency: z.string().trim().length(3).default("EUR"),
});

export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await readJson(request));
    const db = getDb();

    const existing = db
      .select()
      .from(accounts)
      .where(eq(accounts.id, `${slug(body.org)}-${slug(body.type)}-${slug(body.person)}`))
      .get();
    if (existing) return json({ account: existing, created: false });

    const id = `${slug(body.org)}-${slug(body.type)}-${slug(body.person)}` || ulid();
    const account = {
      id,
      org: body.org,
      person: body.person,
      type: body.type,
      currency: body.currency.toUpperCase(),
      createdAt: new Date().toISOString(),
    };
    db.insert(accounts).values(account).run();
    return json({ account, created: true }, 201);
  } catch (error) {
    return fail(error);
  }
}
