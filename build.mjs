import { build } from "esbuild";
import { chmodSync, readFileSync, readdirSync, appendFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
await build({
  entryPoints: ["src/cli.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  outfile: "dist/cli.js",
  target: "node22",
  define: { VERSION: JSON.stringify(version) },
  banner: { js: "#!/usr/bin/env node" },
});
chmodSync("dist/cli.js", 0o755);
const { metafile } = await build({
  metafile: true,
  entryPoints: ["ui/main.tsx"],
  bundle: true,
  jsx: "automatic",
  outfile: "dist/view.js",
  target: "es2022",
  minify: true,
  legalComments: "eof",
  define: { "process.env.NODE_ENV": '"production"' },
});

// Keep the licenses of bundled dependencies in offline reports too.
const packages = new Set(
  Object.keys(metafile.outputs["dist/view.js"].inputs)
    .map((path) => path.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1])
    .filter(Boolean),
);
for (const name of [...packages].sort()) {
  const dir = "node_modules/" + name;
  const file = readdirSync(dir).find((f) => /^licen[cs]e(\..+)?$/i.test(f));
  if (!file) continue;
  const notice = readFileSync(dir + "/" + file, "utf8")
    .replaceAll("*/", "* /")
    .replaceAll("</", "<\\/");
  appendFileSync("dist/view.js", "\n/*! " + name + "\n" + notice + "\n*/\n");
}
