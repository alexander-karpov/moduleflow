import { useState } from "react";
import {
  ArrowRight,
  Box,
  ChevronRight,
  FileCode2,
  Search,
  X,
} from "lucide-react";
import {
  graph,
  label,
  matches,
  same,
  type Selection,
  type FlowNode,
} from "./model";
import type { Link } from "../src/graph";

type Props = {
  nodes: FlowNode[];
  links: Link[];
  selection?: Selection;
  go: (s?: Selection) => void;
};
function Results({ nodes, go }: { nodes: FlowNode[]; go: Props["go"] }) {
  const [query, set] = useState("");
  const q = query.toLowerCase().trim();
  const packages = nodes.filter((n) => n.id.toLowerCase().includes(q));
  const items = q
    ? nodes.flatMap((n) =>
        n.data.rows
          .filter((r) => label(r.item).toLowerCase().includes(q))
          .map((r) => ({ pkg: n.id, item: r.item })),
      )
    : [];
  return (
    <>
      <div className="search">
        <Search size={16} />
        <input
          aria-label="Search packages and exports"
          placeholder="Find package or export"
          value={query}
          onChange={(e) => set(e.target.value)}
        />
        {query && (
          <button onClick={() => set("")} aria-label="Clear">
            <X size={15} />
          </button>
        )}
      </div>
      <div className="side-scroll">
        <h3>
          Packages <span>{packages.length}</span>
        </h3>
        {packages.map(({ id, data }) => (
          <button key={id} className="result" onClick={() => go({ pkg: id })}>
            <Box color={data.color} size={16} />
            <strong>{id}</strong>
            <ChevronRight size={14} />
          </button>
        ))}
        {q && (
          <h3>
            Exports <span>{items.length}</span>
          </h3>
        )}
        {items.map(({ pkg, item }, i) => (
          <button key={i} className="entry" onClick={() => go({ pkg, item })}>
            <code>{item.name}</code>
            <small>
              {pkg}
              {item.entry.slice(1)}
            </small>
          </button>
        ))}
        {q && !items.length && !packages.length && (
          <p>No results for “{query}”</p>
        )}
        {!q && (
          <div className="tips">
            <h3>Reading the graph</h3>
            <p>
              Follow a line from a consumer to the export it imports. Select a
              row or a line to inspect source locations. Thick lines group
              imports outside the visible rows. Select a dependency to see its
              imports.
            </p>
            <div>
              <i />
              Value import
            </div>
            <div>
              <i className="dashed" />
              Type import
            </div>
            <p>
              Drag a package to move it. Scroll inside a package to see more
              exports. Press Esc to clear selection.
            </p>
          </div>
        )}
        {graph.warnings.map((w) => (
          <p key={w}>{w}</p>
        ))}
      </div>
    </>
  );
}

function Sources({ links, go }: { links: Link[]; go: Props["go"] }) {
  return (
    <>
      {links.map((link, i) => (
        <div className="sites" key={i}>
          <button className="result" onClick={() => go({ pkg: link.from })}>
            <strong>{link.from}</strong>
            <small>{link.type ? "type" : "value"}</small>
            <ChevronRight size={15} />
          </button>
          {link.sites.map((site, index) => (
            <div className="site" key={index}>
              <FileCode2 size={14} />
              <div>
                <code>
                  {site.file}:{site.line}
                </code>
                <small>
                  {site.mode} · {site.specifier}
                </small>
              </div>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

export function Inspector({ nodes, selection: s, go, links: visible }: Props) {
  if (!s) return <Results nodes={nodes} go={go} />;
  const node = nodes.find((n) => n.id === s.pkg)!;
  const { pkg, rows } = node.data;
  const links = visible.filter((l) => matches(l, s));
  const incoming = links.filter((l) => l.to === s.pkg);
  const outgoing = links.filter((l) => l.from === s.pkg);
  function inspect(link: Link) {
    const target = nodes.find((n) => n.id === link.to)!;
    const item = target.data.rows.find((r) => same(r.item, link))!.item;
    go({ pkg: link.to, item, from: link.from });
  }
  return (
    <div className="side-scroll" key={JSON.stringify(s)}>
      <button className="back" onClick={() => go()}>
        <X size={15} /> Clear selection
      </button>
      <button className="result" onClick={() => go({ pkg: s.pkg })}>
        <Box color={node.data.color} size={18} />
        <strong>{pkg.name}</strong>
      </button>
      {s.from && !s.item ? (
        <>
          <p>Imported by {s.from}</p>
          <h3>
            Imports <span>{incoming.length}</span>
          </h3>
          {incoming.map((link, i) => (
            <button className="entry" key={i} onClick={() => inspect(link)}>
              <code>{link.name}</code>
              <small>
                {link.entry} · {link.type ? "type" : "value"} ·{" "}
                {link.sites.length} sites
              </small>
            </button>
          ))}
        </>
      ) : s.item ? (
        <>
          <h2>{s.item.name}</h2>
          <p>
            {s.item.kind === "unknown" ? "Unresolved export" : s.item.kind} ·{" "}
            {s.item.entry}
          </p>
          {s.from && (
            <button
              className="back"
              onClick={() => go({ pkg: s.pkg, item: s.item })}
            >
              Show all consumers <ArrowRight size={14} />
            </button>
          )}
          <h3>
            Import sites{" "}
            <span>{incoming.reduce((sum, l) => sum + l.sites.length, 0)}</span>
          </h3>
          {!incoming.length && <p>No matching direct imports in this view.</p>}
          <Sources links={incoming} go={go} />
        </>
      ) : (
        <>
          <p>
            {pkg.path} · {pkg.files} files
          </p>
          <h3>
            Imported by <span>{new Set(incoming.map((l) => l.from)).size}</span>
          </h3>
          {[...new Set(incoming.map((l) => l.from))].map((from) => (
            <button
              key={from}
              className="result"
              onClick={() => go({ pkg: s.pkg, from })}
            >
              <strong>{from}</strong>
              <ChevronRight size={14} />
            </button>
          ))}
          {rows.length > 0 && (
            <h3>
              Exports & references <span>{rows.length}</span>
            </h3>
          )}
          {rows.map(({ item, incoming }, i) => (
            <button
              key={i}
              className="entry"
              onClick={() => go({ pkg: s.pkg, item })}
            >
              <code>{item.name}</code>
              <small>
                {item.entry} ·{" "}
                {
                  new Set(
                    incoming
                      .filter((l) => visible.includes(l))
                      .map((l) => l.from),
                  ).size
                }{" "}
                consumers
              </small>
            </button>
          ))}
          <h3>
            Imports <span>{outgoing.length}</span>
          </h3>
          {outgoing.map((link, i) => (
            <button className="entry" key={i} onClick={() => inspect(link)}>
              <code>{link.name}</code>
              <small>
                {link.to}
                {link.entry.slice(1)}
              </small>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
