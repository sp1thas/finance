import { TriangleAlert } from "lucide-react";
import { getT } from "@/lib/i18n/server";

/** Shown when the app is reached through a non-loopback host. */
export async function ExposureBanner({ host }: { host: string }) {
  const t = await getT("nav");
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 border-b border-warn/40 bg-warn-dim px-5 py-2.5 text-[13px] text-warn"
    >
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p>{t.rich("exposure", { host: <span className="font-mono">{host}</span> })}</p>
    </div>
  );
}
