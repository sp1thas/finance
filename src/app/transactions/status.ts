import type { MessageKey, Translator } from "@/lib/i18n/translate";

/** A transaction status as a translated label; an unknown status is shown as stored. */
export function statusLabel(tc: Translator<"common">, status: string): string {
  const key = `status.${status}`;
  return tc.has(key) ? tc(key as MessageKey<"common">) : status;
}
