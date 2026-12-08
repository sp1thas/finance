import type { Metadata } from "next";
import { headers } from "next/headers";
import { and, count, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { ExposureBanner } from "@/components/exposure-banner";
import { Sidebar } from "@/components/sidebar";
import { isLoopbackHost } from "@/lib/exposure";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pennyloom",
  description: "Parse and categorise bank statements with an LLM you control.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const requestHeaders = await headers();
  const host = requestHeaders.get("host");
  if (requestHeaders.get("x-pennyloom-bare") === "1") {
    // Login and setup: no sidebar and no ledger queries before the user is signed in.
    return (
      <html lang="en">
        <body>
          {!isLoopbackHost(host) && <ExposureBanner host={host ?? ""} />}
          {children}
        </body>
      </html>
    );
  }
  let uncategorized = 0;
  try {
    uncategorized =
      getDb()
        .select({ value: count() })
        .from(transactions)
        .where(and(inArray(transactions.status, ["uncategorized", "suggested"])))
        .get()?.value ?? 0;
  } catch {
    uncategorized = 0;
  }

  return (
    <html lang="en">
      <body>
        {!isLoopbackHost(host) && <ExposureBanner host={host ?? ""} />}
        <div className="min-h-screen md:grid md:grid-cols-[224px_minmax(0,1fr)] print:block">
          <Sidebar uncategorized={uncategorized} />
          <main className="min-w-0 px-5 py-8 md:px-10 md:py-10 print:p-0">
            <div className="mx-auto w-full max-w-[1180px]">{children}</div>
          </main>
        </div>
      </body>
    </html>
  );
}
