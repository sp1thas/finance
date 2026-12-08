"use client";

export function PrintButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="rounded-lg border border-line px-3 py-1.5 text-[13px] text-ink print:hidden"
    >
      {label}
    </button>
  );
}
