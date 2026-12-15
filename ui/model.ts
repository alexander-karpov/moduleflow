import dagre from "@dagrejs/dagre";
import type { Node, Edge } from "@xyflow/react";
import type { Graph, Item, Link } from "../src/graph";

export const graph: Graph = JSON.parse(
  document.getElementById("graph")!.textContent!,
);
export type Package = Graph["packages"][number];
export type Selection = { pkg: string; item?: Item; from?: string };
export const same = (a: Item | Link, b: Item | Link) =>
  a.name === b.name && a.entry === b.entry;
export const matches = (e: Link, s: Selection) =>
  s.item
    ? e.to === s.pkg && same(e, s.item) && (!s.from || e.from === s.from)
    : s.from
      ? e.from === s.from && e.to === s.pkg
      : e.from === s.pkg || e.to === s.pkg;
export const label = (item: Item) =>
  item.entry === "." ? item.name : item.entry.slice(2) + " · " + item.name;
export const rowHeight = 31;
export const limit = 8;
export const width = 310;
export const header = 58;
const colors = [
  "#2669ed",
  "#0b9480",
  "#8954cd",
  "#cc6828",
  "#cc4684",
  "#2886aa",
];
export type Card = {
  pkg: Package;
  rows: { item: Item; incoming: Link[] }[];
  outgoing: string[];
  color: string;
};
export type FlowNode = Node<Card, "package">;
export type FlowEdge = Edge<{ link: Link; item: Item }>;

export function model() {
  const layout = new dagre.graphlib.Graph().setGraph({
    rankdir: "LR",
    nodesep: 30,
    ranksep: 146,
    marginx: 24,
    marginy: 24,
  });
  layout.setDefaultEdgeLabel(() => ({}));
  const nodes = graph.packages.map((pkg, index): FlowNode => {
    const incoming = graph.links.filter((link) => link.to === pkg.name);
    const outgoing = [
      ...new Set(
        graph.links
          .filter((link) => link.from === pkg.name)
          .map((link) => link.to),
      ),
    ];
    const rows = [...pkg.exports, ...pkg.references]
      .map((item) => ({
        item,
        incoming: incoming.filter((link) => same(link, item)),
      }))
      .sort(
        (a, b) =>
          b.incoming.length - a.incoming.length ||
          label(a.item).localeCompare(label(b.item)),
      );
    const height =
      header +
      rowHeight * (outgoing.length + Math.min(rows.length, limit)) +
      (rows.length ? 27 : 0) +
      2;
    if (incoming.length || outgoing.length)
      layout.setNode(pkg.name, { width, height });
    return {
      id: pkg.name,
      position: { x: 0, y: 0 },
      type: "package",
      data: { pkg, rows, outgoing, color: colors[index % colors.length] },
      width,
      height,
      style: { width, height },
    };
  });
  const find = (name: string) => nodes.find((n) => n.id === name)!;
  const edges = graph.links.map((link, index): FlowEdge => {
    const from = find(link.from).data,
      to = find(link.to).data;
    layout.setEdge(link.from, link.to);
    const row = to.rows.findIndex((r) => same(r.item, link));
    return {
      id: "e" + index,
      source: link.from,
      target: link.to,
      sourceHandle: "s" + from.outgoing.indexOf(link.to),
      targetHandle: "t" + row,
      data: { link, item: to.rows[row].item },
      style: {
        stroke: from.color,
        strokeWidth: 1.6,
        strokeDasharray: link.type ? "5 4" : undefined,
      },
    };
  });
  if (edges.length) dagre.layout(layout);
  // Preserve Dagre's dependency order, compact the empty space between ranks.
  const columns = new Map<number, FlowNode[]>();
  for (const node of nodes) {
    const box = layout.node(node.id);
    if (!box) continue;
    const column = columns.get(box.x) ?? [];
    column.push(node);
    columns.set(box.x, column);
  }
  for (const column of columns.values()) {
    column.sort((a, b) => layout.node(a.id).y - layout.node(b.id).y);
  }
  const isolated = nodes.filter((n) => !layout.hasNode(n.id));
  const height = (column: FlowNode[]) =>
    column.reduce((sum, n) => sum + n.height! + 30, 0);
  if (!columns.size)
    for (let i = 0; i < Math.ceil(Math.sqrt(nodes.length)); i++)
      columns.set(i * (width + 50), []);
  const stacks = [...columns.values()];
  for (const node of isolated)
    stacks.reduce((a, b) => (height(a) <= height(b) ? a : b)).push(node);
  for (const [x, column] of columns) {
    let y = -height(column) / 2;
    for (const node of column) {
      node.position = { x, y };
      y += node.height! + 30;
    }
  }
  return { nodes, edges };
}

export function inView(row: number, offset: number) {
  const center = (row + 0.5) * rowHeight - offset;
  return center >= 0 && center < limit * rowHeight;
}

// Bundle only lines whose destination would be outside the scrolled card.
export function paths(
  edges: FlowEdge[],
  offsets: Record<string, number>,
  selection?: Selection,
) {
  const groups = new Map<string, FlowEdge[]>();
  for (const edge of edges) {
    const row = Number(edge.targetHandle!.slice(1));
    const port = inView(row, offsets[edge.target] ?? 0)
      ? edge.targetHandle
      : "more";
    const id = JSON.stringify([edge.source, edge.target, port]);
    const group = groups.get(id) ?? [];
    group.push({ ...edge, targetHandle: port });
    groups.set(id, group);
  }
  return [...groups.values()].map((group) => {
    const e = group[0];
    const active =
      selection && group.some((g) => matches(g.data!.link, selection));
    const more = e.targetHandle === "more";
    return {
      ...e,
      zIndex: active ? 1 : 0,
      style: {
        ...e.style,
        strokeDasharray: group.every((g) => g.data!.link.type)
          ? "5 4"
          : undefined,
        opacity: active ? 0.98 : selection ? 0.055 : more ? 0.72 : 0.43,
        strokeWidth: (active ? 2.5 : 1.6) + (more ? 1.5 : 0),
      },
    };
  });
}
