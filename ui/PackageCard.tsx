import { createContext, useContext, useLayoutEffect, useRef } from "react";
import {
  Handle,
  Position,
  useUpdateNodeInternals,
  type NodeProps,
} from "@xyflow/react";
import { Box, ArrowUpRight } from "lucide-react";
import {
  header,
  rowHeight,
  limit,
  graph,
  inView,
  same,
  matches,
  label,
  type FlowNode,
  type Selection,
} from "./model";

export const Focus = createContext<{
  selection?: Selection;
  links: typeof graph.links;
  offsets: Record<string, number>;
  scroll: (id: string, offset: number) => void;
  select: (s?: Selection) => void;
}>({ select: () => {}, links: [], offsets: {}, scroll: () => {} });
export function PackageCard({ id, data }: NodeProps<FlowNode>) {
  const {
    selection,
    select,
    links: visible,
    scroll,
    offsets,
  } = useContext(Focus);
  const { pkg, outgoing, rows, color } = data;
  const body = useRef<HTMLDivElement>(null);
  const offset = offsets[id] ?? 0;
  const refresh = useUpdateNodeInternals();
  const selected = selection?.pkg === id;
  const related =
    selection &&
    visible.some(
      (l) => matches(l, selection) && (l.from === id || l.to === id),
    );
  const active =
    selected && selection.item
      ? rows.findIndex((r) => same(r.item, selection.item!))
      : -1;
  const start = header + outgoing.length * rowHeight + 27;
  useLayoutEffect(() => {
    if (active >= 0 && body.current)
      body.current.scrollTop = Math.max(0, active - 4) * rowHeight;
  }, [active]);
  useLayoutEffect(() => {
    refresh(id);
  }, [id, offset, refresh]);
  return (
    <section
      className={
        "card" + (selected ? " picked" : selection && !related ? " dim" : "")
      }
    >
      <div className="card-title">
        <span className="cube" style={{ background: color + "14", color }}>
          <Box size={19} />
        </span>
        <div>
          <strong title={id}>{id}</strong>
          <small>
            {pkg.files} files · {pkg.exports.length} exports
          </small>
        </div>
      </div>
      {outgoing.map((name, i) => {
        const links = visible.filter((l) => l.to === name && l.from === id);
        return (
          <button
            type="button"
            disabled={!links.length}
            onClick={(e) => {
              e.stopPropagation();
              select({ pkg: name, from: id });
            }}
            key={name}
            className={
              "dependency nodrag" +
              (selection && links.some((l) => matches(l, selection))
                ? " related"
                : "")
            }
          >
            <ArrowUpRight size={14} color={color} />
            <span>{name}</span>
            <small>{links.length}</small>
            <Handle
              type="source"
              position={Position.Right}
              id={"s" + i}
              style={{ background: color }}
            />
          </button>
        );
      })}
      {rows.length > 0 && (
        <>
          <div className="section-label">
            {pkg.references.length ? "Exports & references" : "Exports"}
            {rows.length > limit && (
              <Handle
                type="target"
                id="more"
                position={Position.Left}
                style={{ top: start - 13, background: color }}
              />
            )}
            <span>
              {rows.length > limit
                ? Math.floor(offset / rowHeight) +
                  1 +
                  "–" +
                  Math.min(
                    rows.length,
                    Math.floor(offset / rowHeight) + limit,
                  ) +
                  " of "
                : ""}
              {rows.length}
            </span>
          </div>
          <div
            className="scroll nowheel nodrag nopan"
            ref={body}
            style={{ maxHeight: rowHeight * limit }}
            onScroll={(e) => scroll(id, e.currentTarget.scrollTop)}
          >
            {rows.map(({ item, incoming: all }, i) => {
              const incoming = all.filter((l) => visible.includes(l));
              const type = item.kind === "type";
              const lit =
                selection && incoming.some((l) => matches(l, selection));
              return (
                <button
                  key={i}
                  title={label(item) + " · " + item.kind}
                  className={
                    "symbol" +
                    (active === i ? " active" : lit ? " related" : "") +
                    (incoming.length ? "" : " unused")
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    select({ pkg: id, item });
                  }}
                >
                  <em className={type ? "type" : ""}>
                    {
                      {
                        type: "T",
                        function: "ƒ",
                        class: "C",
                        module: "*",
                        asset: "A",
                        unknown: "?",
                        value: "V",
                      }[item.kind]
                    }
                  </em>
                  <code>
                    {item.name === "default" && item.entry !== "."
                      ? item.entry.slice(2)
                      : item.name}
                  </code>
                  {item.entry !== "." && item.name !== "default" && (
                    <small>{item.entry.slice(2)}</small>
                  )}
                  <b>{new Set(incoming.map((l) => l.from)).size || "–"}</b>
                </button>
              );
            })}
          </div>
          {rows.map(({ incoming: all }, i) => {
            if (!all.length) return null;
            const incoming = all.filter((l) => visible.includes(l));
            const center = (i + 0.5) * rowHeight - offset;
            const top =
              start + Math.max(1, Math.min(rowHeight * limit - 1, center));
            return (
              <Handle
                type="target"
                position={Position.Left}
                id={"t" + i}
                key={i}
                style={{
                  top,
                  visibility:
                    incoming.length && inView(i, offset) ? "visible" : "hidden",
                  background: incoming.every((l) => l.type)
                    ? "#9257d7"
                    : "#6d83a4",
                }}
              />
            );
          })}
        </>
      )}
    </section>
  );
}
