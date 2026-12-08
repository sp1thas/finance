"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Search } from "lucide-react";
import { Input } from "@/components/ui/primitives";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";

export type CategoryOption = { id: string; path: string; label: string };

type Rect = { left: number; top: number; width: number; height: number };

const DROPDOWN_MAX_HEIGHT = 320;
const DROPDOWN_MIN_WIDTH = 380;

export function CategoryPicker({
  categories,
  value,
  onChange,
  placeholder,
  className,
}: {
  categories: CategoryOption[];
  value: string | null;
  onChange: (path: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const t = useT("review");
  const [open, setOpen] = useState(false);
  const [rect, setRect] = useState<Rect | null>(null);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const wrapper = useRef<HTMLDivElement>(null);
  const dropdown = useRef<HTMLDivElement>(null);

  const selected = categories.find((category) => category.path === value);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return categories.slice(0, 60);
    const words = needle.split(/\s+/);
    return categories
      .filter((category) => {
        const haystack = category.path.toLowerCase();
        return words.every((word) => haystack.includes(word));
      })
      .slice(0, 60);
  }, [categories, query]);

  // The list is portalled to the body: inside a table cell or a scroll
  // container an absolutely positioned panel gets clipped, and the full path
  // is the thing you need to read.
  const place = () => {
    const input = wrapper.current?.querySelector("input");
    if (!input) return;
    const box = input.getBoundingClientRect();
    const width = Math.min(Math.max(box.width, DROPDOWN_MIN_WIDTH), window.innerWidth - 24);
    const left = Math.max(12, Math.min(box.left, window.innerWidth - width - 12));
    const spaceBelow = window.innerHeight - box.bottom;
    const spaceAbove = box.top;
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const height = Math.max(
      160,
      Math.min(DROPDOWN_MAX_HEIGHT, (openUp ? spaceAbove : spaceBelow) - 16),
    );
    setRect({
      left,
      top: openUp ? box.top - height - 6 : box.bottom + 6,
      width,
      height,
    });
  };

  useEffect(() => {
    if (!open) return;

    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (wrapper.current?.contains(target) || dropdown.current?.contains(target)) return;
      setOpen(false);
    };
    const onScroll = (event: Event) => {
      if (dropdown.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);

    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  const choose = (path: string) => {
    onChange(path);
    setQuery("");
    setOpen(false);
  };

  const openList = () => {
    place();
    setOpen(true);
  };

  return (
    <div ref={wrapper} className={cn("relative", className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" />
        <Input
          value={open ? query : selected?.label ?? ""}
          placeholder={selected ? selected.label : (placeholder ?? t("pickerPlaceholder"))}
          title={selected?.path ?? undefined}
          onFocus={() => {
            setQuery("");
            setCursor(0);
            openList();
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            if (!open) openList();
            setOpen(true);
            setCursor(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setCursor((current) => Math.min(current + 1, filtered.length - 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setCursor((current) => Math.max(current - 1, 0));
            } else if (event.key === "Enter") {
              event.preventDefault();
              const option = filtered[cursor];
              if (option) choose(option.path);
            } else if (event.key === "Escape") {
              setOpen(false);
            }
          }}
          className="pl-8"
        />
      </div>

      {open && rect && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={dropdown}
              style={{
                position: "fixed",
                left: rect.left,
                top: rect.top,
                width: rect.width,
                maxHeight: rect.height,
              }}
              className="z-[70] overflow-y-auto rounded-lg border border-line bg-panel shadow-2xl shadow-black/60"
            >
              {filtered.length === 0 ? (
                <p className="px-3 py-4 text-[12px] text-faint">{t("pickerNoMatch", { query })}</p>
              ) : (
                <ul className="py-1">
                  {filtered.map((category, index) => (
                    <li key={category.path}>
                      <button
                        type="button"
                        onMouseEnter={() => setCursor(index)}
                        onClick={() => choose(category.path)}
                        className={cn(
                          "flex w-full items-start gap-2 px-3 py-1.5 text-left text-[12px] leading-snug",
                          index === cursor ? "bg-panel2 text-ink" : "text-muted",
                        )}
                      >
                        <Check
                          className={cn(
                            "mt-0.5 h-3 w-3 shrink-0",
                            category.path === value ? "text-accent" : "text-transparent",
                          )}
                        />
                        <span className="whitespace-normal break-words">{category.label}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
