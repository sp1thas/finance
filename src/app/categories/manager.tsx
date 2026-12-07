"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Loader2, Plus, X } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, Input } from "@/components/ui/primitives";
import { ApiError, postJson } from "@/lib/client";
import { cn } from "@/lib/cn";

type Node = {
  id: string;
  path: string;
  name: string;
  code: string | null;
  depth: number;
  kind: string;
  isSeed: boolean;
  children: Node[];
};

export function CategoryManager({
  tree,
  counts,
}: {
  tree: Node[];
  counts: Record<string, number>;
}) {
  const router = useRouter();
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totals = useMemo(() => {
    const map: Record<string, number> = {};
    const walk = (node: Node): number => {
      const total = (counts[node.path] ?? 0) + node.children.reduce((sum, child) => sum + walk(child), 0);
      map[node.path] = total;
      return total;
    };
    tree.forEach(walk);
    return map;
  }, [counts, tree]);

  const add = async (parentPath: string) => {
    if (name.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      await postJson("/api/categories", { parentPath, name });
      setName("");
      setAddingTo(null);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not add the category");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title="COICOP 2018"
        description="Division, group and class are fixed. Additions are leaves you own, and the categoriser can only pick from what exists."
        actions={<Badge tone="info">{Object.keys(counts).length} in use</Badge>}
      />
      <CardBody className="space-y-3">
        {error ? (
          <div className="rounded-lg border border-danger/30 bg-danger-dim/50 px-3 py-2 text-[12px] text-danger">{error}</div>
        ) : null}

        <ul className="space-y-0.5">
          {tree.map((node) => (
            <TreeRow
              key={node.path}
              node={node}
              depth={0}
              totals={totals}
              addingTo={addingTo}
              setAddingTo={setAddingTo}
              name={name}
              setName={setName}
              busy={busy}
              onAdd={add}
            />
          ))}
        </ul>

        <p className="text-[11px] leading-relaxed text-faint">
          The three levels under Expenses are COICOP and stay put. A leaf you add is available immediately to rules,
          the categoriser, and the export.
        </p>
      </CardBody>
    </Card>
  );
}

function TreeRow({
  node,
  depth,
  totals,
  addingTo,
  setAddingTo,
  name,
  setName,
  busy,
  onAdd,
}: {
  node: Node;
  depth: number;
  totals: Record<string, number>;
  addingTo: string | null;
  setAddingTo: (path: string | null) => void;
  name: string;
  setName: (value: string) => void;
  busy: boolean;
  onAdd: (parentPath: string) => void;
}) {
  const [open, setOpen] = useState(depth < 2);
  const hasChildren = node.children.length > 0;
  const canAdd = node.depth <= 3;
  const total = totals[node.path] ?? 0;

  return (
    <li>
      <div
        className="group flex items-center gap-2 rounded-md py-1 pr-2 hover:bg-panel2/50"
        style={{ paddingLeft: depth * 14 }}
      >
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className={cn("grid h-4 w-4 place-items-center text-faint", !hasChildren && "invisible")}
        >
          <ChevronRight className={cn("h-3 w-3 transition-transform", open && "rotate-90")} />
        </button>

        <span className={cn("text-[12.5px]", depth === 0 ? "font-semibold text-ink" : "text-muted")}>
          {node.name}
        </span>
        {node.code ? <span className="font-mono text-[10px] text-faint">{node.code}</span> : null}
        {!node.isSeed ? <Badge tone="accent">yours</Badge> : null}
        {total > 0 ? <span className="ml-auto text-[10px] text-faint tnum">{total}</span> : null}

        {canAdd ? (
          <button
            type="button"
            onClick={() => setAddingTo(addingTo === node.path ? null : node.path)}
            className="text-faint opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
            title={`Add a leaf under ${node.name}`}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {addingTo === node.path ? (
        <div className="ml-8 mt-1 flex items-center gap-2" style={{ marginLeft: depth * 14 + 32 }}>
          <Input
            value={name}
            autoFocus
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") onAdd(node.path);
              if (event.key === "Escape") setAddingTo(null);
            }}
            placeholder={`New leaf under ${node.name}`}
            className="h-7 max-w-[260px] text-[12px]"
          />
          <Button size="sm" variant="primary" onClick={() => onAdd(node.path)} disabled={busy || name.trim().length < 2}>
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
            Add
          </Button>
          <button type="button" onClick={() => setAddingTo(null)} className="text-faint hover:text-ink">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {open && hasChildren ? (
        <ul className="space-y-0.5">
          {node.children.map((child) => (
            <TreeRow
              key={child.path}
              node={child}
              depth={depth + 1}
              totals={totals}
              addingTo={addingTo}
              setAddingTo={setAddingTo}
              name={name}
              setName={setName}
              busy={busy}
              onAdd={onAdd}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
