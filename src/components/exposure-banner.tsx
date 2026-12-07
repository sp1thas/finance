import { TriangleAlert } from "lucide-react";

/** Shown when the app is reached through a non-loopback host. */
export function ExposureBanner({ host }: { host: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 border-b border-warn/40 bg-warn-dim px-5 py-2.5 text-[13px] text-warn"
    >
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p>
        This server is reachable beyond this computer (host <span className="font-mono">{host}</span>). Ledgerlens has no
        login yet, so anyone who can reach it can read your ledger. Use the default loopback binding or put it behind
        something that authenticates.
      </p>
    </div>
  );
}
