import type { Metadata } from "next";
import { headers } from "next/headers";
import { and, count, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { ExposureBanner } from "@/components/exposure-banner";
import { Sidebar } from "@/components/sidebar";
import { isLoopbackHost } from "@/lib/exposure";
import { LocaleProvider } from "@/lib/i18n/client";
import { getLocale, getT, getTheme } from "@/lib/i18n/server";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("nav");
  return { title: "Pennyloom", description: t("metaDescription") };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const requestHeaders = await headers();
  const host = requestHeaders.get("host");
  const locale = await getLocale();
  const theme = await getTheme();
  // "system" leaves the attribute off, so the prefers-color-scheme rules in globals.css decide.
  const htmlProps = { lang: locale, "data-theme": theme === "system" ? undefined : theme };
  if (requestHeaders.get("x-pennyloom-bare") === "1") {
    // Login and setup: no sidebar and no ledger queries before the user is signed in.
    return (
      <html {...htmlProps}>
        <body>
          <LocaleProvider locale={locale}>
            {!isLoopbackHost(host) && <ExposureBanner host={host ?? ""} />}
            {children}
          </LocaleProvider>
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
    <html {...htmlProps}>
      <body>
        <LocaleProvider locale={locale}>
          {!isLoopbackHost(host) && <ExposureBanner host={host ?? ""} />}
          <div className="min-h-screen md:grid md:grid-cols-[224px_minmax(0,1fr)] print:block">
            <Sidebar uncategorized={uncategorized} />
            <main className="min-w-0 px-5 py-8 md:px-10 md:py-10 print:p-0">
              <div className="mx-auto w-full max-w-[1180px]">{children}</div>
            </main>
          </div>
        </LocaleProvider>
      </body>
    </html>
  );
}
