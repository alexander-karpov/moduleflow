import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { analyze } from "../src/graph";

function fixture(t: TestContext, files: Record<string, string | object>) {
  const root = mkdtempSync(join(tmpdir(), "moduleflow-test-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const contents = {
    "package.json": { name: "sample", workspaces: ["apps/*", "packages/*"] },
    "apps/web/package.json": { name: "web" },
    "packages/lib/package.json": {
      name: "@repo/lib",
      exports: "." + "/dist/index.js",
    },
    ...files,
  };
  for (const [name, value] of Object.entries(contents)) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(
      path,
      typeof value === "string" ? value : JSON.stringify(value),
    );
  }
  return analyze(root);
}
test("follows aliases and barrels, preserves public names and site lines", (t) => {
  const g = fixture(t, {
    "packages/lib/src/index.ts":
      "export { run, type X, Model as Data } from './api.js'; export * from './extra'",
    "packages/lib/src/api.ts":
      "export function run(){};export type X=string;export interface Model{};export const secret=0",
    "packages/lib/src/extra.ts":
      "export default 0;export * from './index'; export const unused=0",
    "apps/web/src/app.tsx":
      "import {run as start, Data, type X} from '@repo/lib'\nimport {run} from '@repo/lib'",
    "apps/web/dist/out.js": "import {run} from '@repo/lib'",
    "apps/web/node_modules/external/index.ts":
      "import {secret} from '@repo/lib'",
  });
  assert.deepEqual(
    g.packages[1].exports.map((i) => [i.name, i.kind]),
    [
      ["run", "function"],
      ["X", "type"],
      ["Data", "type"],
      ["unused", "value"],
    ],
  );
  assert.equal(g.links.length, 3);
  assert.deepEqual(
    g.links.map((l) => l.type),
    [false, true, true],
  );
  assert.deepEqual(
    g.links[0].sites.map((s) => s.line),
    [1, 2],
  );
  assert.equal(g.links[0].sites[0].file, "apps/web/src/app.tsx");
});
test("pnpm globs, wildcard output paths, exclusions and scoped subpaths", (t) => {
  const g = fixture(t, {
    "pnpm-workspace.yaml":
      "packages:\n  - apps/*\n  - packages/*\n  - '!apps/skip'",
    "apps/skip/package.json": { name: "skip" },
    "packages/lib/package.json": {
      name: "@repo/lib",
      exports: {
        "./*": { types: "./dist/*.d.ts", default: "./dist/*.js" },
        "./private/*": null,
      },
    },
    "packages/lib/src/private/secret.ts": "export const secret=1",
    "packages/lib/src/foo/index.ts": "export const answer=42",
    "packages/lib/src/foo/index.test.ts": "export const test=0",
    "packages/lib/vite.config.ts": "export default {}",
    "apps/web/index.ts": "import {answer} from '@repo/lib/foo/index'",
  });
  assert.equal(g.packages.length, 2);
  assert.deepEqual(g.packages[1].exports, [
    { entry: "./foo/index", name: "answer", kind: "value" },
  ]);
  assert.equal(g.links[0].to, "@repo/lib");
  assert.equal(g.links[0].entry, "./foo/index");
});
test("tracks direct re-exports, dynamic and namespace references without inventing API members", (t) => {
  const g = fixture(t, {
    "packages/lib/src/index.ts":
      "export default class Api{}; export type User=string",
    "apps/web/index.ts":
      "export {default as Thing} from '@repo/lib';import * as ns from '@repo/lib';import('@repo/lib');type U=import('@repo/lib').User;require('@repo/lib');import '@repo/lib'",
  });
  assert.equal(g.packages[1].exports.length, 2);
  assert.deepEqual(
    g.packages[1].references.map((r) => r.name),
    ["*", "(side effect)"],
  );
  assert.deepEqual(
    g.links.find((l) => l.name === "*")!.sites.map((s) => s.mode),
    ["import", "dynamic", "require"],
  );
  assert.equal(g.links.find((l) => l.name === "User")!.type, true);
  assert.equal(g.links[0].sites[0].mode, "re-export");
});
test("resolves inherited paths and relative cross-package files", (t) => {
  const g = fixture(t, {
    "tsconfig.json": {
      compilerOptions: { paths: { "~lib": ["./packages/lib/src/index.ts"] } },
    },
    "apps/web/tsconfig.json": { extends: "../../tsconfig.json" },
    "apps/web/index.ts":
      "import {run} from '~lib'; export {default} from '../../packages/lib/vite.config.ts'",
    "packages/lib/src/index.ts": "export const run=0",
    "packages/lib/vite.config.ts": "export default {}",
  });
  assert.equal(g.links.length, 2);
  assert.deepEqual(
    g.links.map((l) => l.entry),
    [".", "./vite.config.ts"],
  );
  assert.equal(g.packages[1].references[0].name, "default");
});
test("tracks CSS @import and TypeScript config extends", (t) => {
  const g = fixture(t, {
    "packages/lib/package.json": {
      name: "@repo/lib",
      exports: { "./theme.css": "./theme.css", "./base.json": "./base.json" },
    },
    "packages/lib/base.json": {},
    "packages/lib/theme.css": "body { color: red }",
    "apps/web/index.css":
      "/* comment */\n@import '@repo/lib/theme.css' layer(base);",
    "apps/web/tsconfig.node.json":
      '{\n// test\n"extends":"@repo/lib/base.json"\n}',
  });
  assert.deepEqual(
    g.links.map((l) => [l.sites[0].mode, l.sites[0].line]),
    [
      ["css", 2],
      ["extends", 3],
    ],
  );
});
test("separates type and value dependencies for the same export", (t) => {
  const g = fixture(t, {
    "packages/lib/src/index.ts": "export class Example{}",
    "apps/web/index.ts":
      "import {Example} from '@repo/lib';import type {Example as E} from '@repo/lib'",
  });
  assert.deepEqual(
    g.links.map((l) => l.type),
    [false, true],
  );
});
test("rejects duplicate package identifiers", (t) => {
  assert.throws(
    () => fixture(t, { "apps/copy/package.json": { name: "web" } }),
    /Duplicate workspace/,
  );
});
test("fails clearly outside a monorepo", () =>
  assert.throws(() => analyze("test"), /No workspace/));
