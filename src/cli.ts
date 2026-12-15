import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { Command, Option } from "commander";
import open from "open";
import { analyze, type Graph } from "./graph";

declare const VERSION: string;
function html(graph: Graph) {
  const read = (name: string) =>
    readFileSync(new URL(name, import.meta.url), "utf8");
  return [
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>Moduleflow</title><style>",
    read("view.css"),
    '</style><div id="root"></div>',
    '<script type="application/json" id="graph">',
    JSON.stringify(graph).replaceAll("<", "\\u003c"),
    "</script>",
    "<script>",
    read("view.js"),
    "</script></html>",
  ].join("");
}

const cli = new Command()
  .name("moduleflow")
  .version(VERSION)
  .description(
    "Explore imports between workspace packages and their public exports.",
  )
  .argument("[root]", "monorepo directory", ".")
  .option("--no-open", "serve without opening a browser")
  .option(
    "-p, --port <number>",
    "bind a specific local port (default: automatic)",
    Number,
    0,
  )
  .addOption(
    new Option(
      "--html <file>",
      "write an offline interactive report and exit",
    ).conflicts("json"),
  )
  .option("--json", "write the graph as JSON to stdout and exit")
  .parse();
const options = cli.opts();
const root = resolve(cli.args[0] ?? ".");

async function main() {
  const graph = analyze(root);
  if (options.json) {
    console.log(JSON.stringify(graph, null, 2));
    return;
  }
  const page = html(graph);
  console.log(
    graph.project +
      " · " +
      graph.packages.length +
      " packages · " +
      graph.links.length +
      " links",
  );
  for (const warning of graph.warnings) console.warn(warning);
  if (options.html) {
    writeFileSync(options.html, page);
    console.log("Saved " + resolve(options.html));
    return;
  }
  const server = createServer((req, res) => {
    if (req.url !== "/") {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(page);
  });
  server.on("error", (error) => cli.error(error.message));
  server.listen(options.port, "127.0.0.1", () => {
    const address = server.address();
    if (!address || typeof address === "string") return;
    const url = "http://127.0.0.1:" + address.port + "/";
    console.log(url + "  ·  Press Ctrl+C to stop");
    if (options.open)
      open(url).catch(() =>
        console.warn("Open the URL above in your browser."),
      );
  });
}
main().catch((error) => cli.error(error.message));
