import { TAXONOMY_SEED, type SeedNode } from "./seed";

export type FlatCategory = {
  id: string;
  parentId: string | null;
  path: string;
  name: string;
  code: string | null;
  depth: number;
  kind: string;
  isSeed: boolean;
  sortOrder: number;
};

export function slug(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function categoryIdFromPath(path: string): string {
  return slug(path);
}

export function kindForDepth(depth: number): string {
  if (depth === 0) return "root";
  if (depth === 1) return "division";
  if (depth === 2) return "group";
  if (depth === 3) return "class";
  return "leaf";
}

export function flattenSeed(nodes: SeedNode[] = TAXONOMY_SEED): FlatCategory[] {
  const rows: FlatCategory[] = [];

  const walk = (node: SeedNode, parent: FlatCategory | null, sortOrder: number) => {
    const path = parent ? `${parent.path}:${node.name}` : node.name;
    const row: FlatCategory = {
      id: categoryIdFromPath(path),
      parentId: parent?.id ?? null,
      path,
      name: node.name,
      code: node.code ?? null,
      depth: parent ? parent.depth + 1 : 0,
      kind: kindForDepth(parent ? parent.depth + 1 : 0),
      isSeed: true,
      sortOrder,
    };
    rows.push(row);
    node.children?.forEach((child, index) => walk(child, row, index));
  };

  nodes.forEach((node, index) => walk(node, null, index));
  return rows;
}

export type CategoryNode = FlatCategory & { children: CategoryNode[] };

export function buildTree(rows: FlatCategory[]): CategoryNode[] {
  const byId = new Map<string, CategoryNode>();
  rows.forEach((row) => byId.set(row.id, { ...row, children: [] }));
  const roots: CategoryNode[] = [];
  byId.forEach((node) => {
    if (node.parentId && byId.has(node.parentId)) {
      byId.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  });
  const sort = (nodes: CategoryNode[]) => {
    nodes.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    nodes.forEach((node) => sort(node.children));
  };
  sort(roots);
  return roots;
}

export function pathParts(path: string): string[] {
  return path.split(":");
}

export function isConsumptionCategory(path: string): boolean {
  return (
    path.startsWith("Expenses:") &&
    !path.startsWith("Expenses:Excluded") &&
    !path.startsWith("Expenses:Non-Consumption")
  );
}
