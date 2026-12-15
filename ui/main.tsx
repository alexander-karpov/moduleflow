import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  useNodesState,
  useNodesInitialized,
  useReactFlow,
} from "@xyflow/react";
import {
  Waypoints,
  Maximize2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  PanelRightOpen,
  PanelRightClose,
} from "lucide-react";
import "@xyflow/react/dist/style.css";
import "./styles.css";
import {
  model,
  paths,
  matches,
  graph,
  type Selection,
  type FlowNode,
  type FlowEdge,
} from "./model";
import { Focus, PackageCard } from "./PackageCard";
import { Inspector } from "./Inspector";

const nodeTypes = { package: PackageCard };
const initial = model();
const fit = { padding: 32, maxZoom: 1.15 };
document.title = graph.project + " · Moduleflow";
function App() {
  const [nodes, setNodes, onNodesChange] = useNodesState(initial.nodes);
  const [selection, select] = useState<Selection>();
  const [show, panel] = useState(innerWidth > 760);
  const [mode, setMode] = useState("All");
  const flow = useReactFlow<FlowNode, FlowEdge>();
  const visible = initial.edges.filter(
    (e) => mode === "All" || e.data!.link.type === (mode === "Types"),
  );
  const ready = useNodesInitialized();
  const [offsets, setOffsets] = useState<Record<string, number>>({});
  const edges = paths(visible, offsets, selection);
  const links = visible.map((e) => e.data!.link);
  function scroll(id: string, offset: number) {
    setOffsets((prev) => ({ ...prev, [id]: offset }));
  }
  function choose(s?: Selection) {
    select(s);
    if (s) panel(true);
  }
  function go(s?: Selection) {
    choose(s);
    if (!s) return;
    const relevant = new Set([s.pkg]);
    if (s.item || s.from)
      for (const e of visible)
        if (matches(e.data!.link, s)) {
          relevant.add(e.source);
          relevant.add(e.target);
        }
    flow.fitView({
      ...fit,
      nodes: nodes.filter((n) => relevant.has(n.id)),
      duration: 260,
    });
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") select(undefined);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (ready) requestAnimationFrame(() => flow.fitView(fit));
  }, [ready, show]);
  return (
    <>
      <header>
        <span className="logo">
          <Waypoints size={20} />
        </span>
        <strong>moduleflow</strong>
        <span className="slash">/</span>
        <strong className="project">{graph.project}</strong>
        <small>
          {nodes.length} packages · {visible.length} links
        </small>
        <div className="modes">
          {["All", "Values", "Types"].map((name) => (
            <button
              key={name}
              aria-pressed={mode === name}
              onClick={() => {
                setMode(name);
                select(undefined);
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <button
          title="Toggle inspector"
          aria-label="Toggle inspector"
          onClick={() => panel(!show)}
        >
          {show ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
        </button>
      </header>
      <main>
        <div className="canvas">
          <Focus.Provider
            value={{ selection, select: choose, links, scroll, offsets }}
          >
            <ReactFlow<FlowNode, FlowEdge>
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              nodeTypes={nodeTypes}
              nodesConnectable={false}
              elementsSelectable={false}
              deleteKeyCode={null}
              onPaneClick={() => select(undefined)}
              onNodeClick={(_, node) => choose({ pkg: node.id })}
              onNodeDoubleClick={(_, node) => go({ pkg: node.id })}
              onEdgeClick={(_, e) =>
                choose({
                  pkg: e.target,
                  from: e.source,
                  item: e.targetHandle === "more" ? undefined : e.data!.item,
                })
              }
              minZoom={0.08}
              maxZoom={2.2}
              fitView
              fitViewOptions={fit}
            >
              <Background gap={20} size={1.2} color="#cdd6e2" />
            </ReactFlow>
          </Focus.Provider>
          <div className="tools">
            <button title="Zoom out" onClick={() => flow.zoomOut()}>
              <ZoomOut size={17} />
            </button>
            <button title="Zoom in" onClick={() => flow.zoomIn()}>
              <ZoomIn size={17} />
            </button>
            <button
              title="Fit graph"
              onClick={() => flow.fitView({ ...fit, duration: 260 })}
            >
              <Maximize2 size={16} />
            </button>
            <button
              title="Reset layout"
              onClick={() => {
                setNodes(initial.nodes);
                select(undefined);
                setMode("All");
                requestAnimationFrame(() => flow.fitView(fit));
              }}
            >
              <RotateCcw size={16} />
            </button>
          </div>
        </div>
        {show && (
          <aside>
            <Inspector
              links={links}
              nodes={nodes}
              selection={selection}
              go={go}
            />
          </aside>
        )}
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <ReactFlowProvider>
    <App />
  </ReactFlowProvider>,
);
