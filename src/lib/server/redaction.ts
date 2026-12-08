import { getDb } from "@/db";
import { accounts, householdContext, personContext } from "@/db/schema";
import { namePhrases } from "@/lib/ai/redact";

/**
 * The names redaction looks for, all owner-entered: account holders, people in
 * the context screen (slug and display name) and the household's name.
 * Employers and merchants are deliberately not included: they are what the
 * categoriser needs to see.
 */
export function redactionNames(): string[] {
  const db = getDb();
  const people = [
    ...db.select({ person: accounts.person }).from(accounts).all().map((row) => row.person),
    ...db
      .select({ person: personContext.person, displayName: personContext.displayName })
      .from(personContext)
      .all()
      .flatMap((row) => [row.person, row.displayName ?? ""]),
  ].filter(Boolean);
  const households = db
    .select({ name: householdContext.name })
    .from(householdContext)
    .all()
    .map((row) => row.name ?? "")
    .filter(Boolean);
  return namePhrases({ people, households });
}
