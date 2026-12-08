"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  BookOpen,
  ChartColumn,
  CheckCircle2,
  Download,
  FileCode2,
  FileText,
  FolderTree,
  LayoutGrid,
  ListFilter,
  LogOut,
  Receipt,
  Settings2,
  Upload,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { postJson } from "@/lib/client";
import { useT } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/translate";

const NAV: { href: string; label: MessageKey<"nav">; icon: typeof LayoutGrid }[] = [
  { href: "/", label: "overview", icon: LayoutGrid },
  { href: "/analytics", label: "analytics", icon: ChartColumn },
  { href: "/reports", label: "reports", icon: FileText },
  { href: "/import", label: "import", icon: Upload },
  { href: "/accounts", label: "accounts", icon: Wallet },
  { href: "/review", label: "review", icon: CheckCircle2 },
  { href: "/transactions", label: "transactions", icon: ListFilter },
  { href: "/transfers", label: "transfers", icon: ArrowLeftRight },
  { href: "/rules", label: "rules", icon: FileCode2 },
  { href: "/parsers", label: "parsers", icon: FolderTree },
  { href: "/categories", label: "categories", icon: FolderTree },
  { href: "/context", label: "context", icon: BookOpen },
  { href: "/e-spending", label: "eSpending", icon: Receipt },
  { href: "/export", label: "export", icon: Download },
];

export function Sidebar({ uncategorized }: { uncategorized: number }) {
  const pathname = usePathname();
  const router = useRouter();
  const t = useT("nav");

  const signOut = async () => {
    try {
      await postJson("/api/auth/logout", {});
    } finally {
      router.replace("/login");
      router.refresh();
    }
  };

  return (
    <aside className="print:hidden border-b border-line bg-panel/60 backdrop-blur md:sticky md:top-0 md:h-screen md:border-b-0 md:border-r">
      <div className="flex h-full flex-col gap-6 px-4 py-5">
        <Link href="/" className="flex items-center gap-2.5 px-2">
          <span className="grid h-7 w-7 place-items-center rounded-md bg-accent text-[13px] font-bold text-on-accent">
            L
          </span>
          <span className="text-[15px] font-semibold tracking-tight">Pennyloom</span>
        </Link>

        <nav aria-label={t("mainNavigation")} className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
          {NAV.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "group flex shrink-0 items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                  active
                    ? "bg-panel2 text-ink"
                    : "text-muted hover:bg-panel2/60 hover:text-ink",
                )}
              >
                <Icon
                  className={cn("h-4 w-4", active ? "text-accent" : "text-faint group-hover:text-muted")}
                  strokeWidth={1.75}
                />
                <span>{t(item.label)}</span>
                {item.href === "/review" && uncategorized > 0 ? (
                  <span className="ml-auto rounded-full bg-warn-dim px-1.5 py-0.5 text-[10px] font-semibold text-warn tnum">
                    {uncategorized > 999 ? "999+" : uncategorized}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto hidden flex-col gap-3 md:flex">
          <Link
            href="/settings"
            className={cn(
              "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
              pathname.startsWith("/settings")
                ? "bg-panel2 text-ink"
                : "text-muted hover:bg-panel2/60 hover:text-ink",
            )}
          >
            <Settings2 className="h-4 w-4 text-faint" strokeWidth={1.75} />
            {t("settings")}
          </Link>
          <button
            type="button"
            onClick={signOut}
            className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-muted transition-colors hover:bg-panel2/60 hover:text-ink"
          >
            <LogOut className="h-4 w-4 text-faint" strokeWidth={1.75} />
            {t("signOut")}
          </button>
          <div className="rounded-lg border border-line bg-panel px-3 py-2 text-[11px] leading-relaxed text-faint">
            {t("footer")}
          </div>
        </div>
      </div>
    </aside>
  );
}
