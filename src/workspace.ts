import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { createPathsMatcher, parseTsconfig } from "get-tsconfig";
import { globSync } from "tinyglobby";
import { parse } from "yaml";

export const slash = (path: string) => path.split(sep).join("/");
const json = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const skip = [
  "**/node_modules/**",
  "**/dist/**",
  "**/build/**",
  "**/coverage/**",
  "**/.*/**",
  "**/out/**",
];
const code = ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,css}", "**/tsconfig*.json"];
const extensions = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".d.ts",
];
const strip = (file: string) => file.replace(/(?:\.d)?\.[cm]?[jt]sx?$/, "");

function targets(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap(targets);
  const map = value as Record<string, unknown>;
  return [
    ...new Set(["source", "import", "default", "types", ...Object.keys(map)]),
  ].flatMap((key) => targets(map[key]));
}

export function sourceFile(stem: string, files: Set<string>) {
  if (files.has(stem) && /\.(css|json)$/.test(stem)) return stem;
  const base = strip(stem);
  for (const path of [base, join(stem, "index")]) {
    for (const ext of extensions) if (files.has(path + ext)) return path + ext;
  }
  return files.has(stem) ? stem : undefined;
}

function entryFiles(pkg: any, dir: string, files: Set<string>, config: any) {
  const entries = new Map<string, string>();
  const map = pkg.exports;
  const routes =
    map == null
      ? {
          ".": [
            pkg.source,
            pkg.module,
            pkg.main,
            pkg.types,
            "./src/index",
            "./index",
          ],
        }
      : typeof map === "object" &&
          Object.keys(map).some((k) => k.startsWith("."))
        ? map
        : { ".": map };
  const out = config?.compilerOptions?.outDir;
  const src = config?.compilerOptions?.rootDir;
  function bases(target: string) {
    const paths = [target];
    const path = relative(resolve(dir, out || "dist"), target);
    if (!path.startsWith(".."))
      paths.unshift(resolve(dir, src || "src", path), resolve(dir, path));
    else if (!out) {
      const match = slash(relative(dir, target)).match(
        /^(?:build|lib|out)\/(.+)$/,
      );
      if (match)
        paths.unshift(resolve(dir, "src", match[1]), resolve(dir, match[1]));
    }
    return paths;
  }
  const excluded = Object.keys(routes).filter((k) => routes[k] === null);
  function blocked(sub: string) {
    return excluded.some((rule) => {
      if (!rule.includes("*")) return sub === rule;
      const [before, after] = rule.split("*");
      return sub.startsWith(before) && sub.endsWith(after);
    });
  }
  for (const [key, value] of Object.entries(routes)) {
    for (const pattern of targets(value)) {
      const paths = bases(resolve(dir, pattern));
      if (key.includes("*")) {
        let matched = false;
        for (const target of new Set(paths)) {
          const [prefix, suffix] = slash(target).split("*");
          if (suffix === undefined) continue;
          const end = strip(suffix);
          for (const file of files) {
            const path = slash(file);
            if (
              !path.startsWith(prefix) ||
              /\.(test|spec)\.[cm]?[jt]sx?$/.test(file)
            )
              continue;
            if (suffix !== end && strip(path) === path) continue;
            const tail =
              suffix === end
                ? path.slice(prefix.length)
                : strip(path.slice(prefix.length));
            if (!tail.endsWith(end) || tail.length <= end.length) continue;
            const sub = key.replace(
              "*",
              tail.slice(0, tail.length - end.length),
            );
            if (blocked(sub)) continue;
            matched = true;
            if (!entries.has(sub)) entries.set(sub, file);
          }
          if (matched) break;
        }
        if (matched) break;
      } else {
        const file = paths.map((p) => sourceFile(p, files)).find(Boolean);
        if (file) {
          entries.set(key, file);
          break;
        }
        if (/\.(css|json|svg)$/.test(pattern) && existsSync(paths.at(-1)!)) {
          entries.set(key, paths.at(-1)!);
          break;
        }
      }
    }
  }
  return entries;
}

export function workspace(root: string) {
  const manifest = join(root, "package.json");
  const pkg = existsSync(manifest) ? json(manifest) : {};
  const yaml = join(root, "pnpm-workspace.yaml");
  const patterns: string[] = (existsSync(yaml)
    ? parse(readFileSync(yaml, "utf8"))?.packages
    : null) ??
    pkg.workspaces?.packages ??
    pkg.workspaces ?? ["packages/*", "apps/*"];
  const dirs = globSync(
    patterns.map((p) => p.replace(/\/$/, "") + "/package.json"),
    { cwd: root, ignore: skip, absolute: true },
  )
    .map((file) => dirname(file))
    .filter((dir) => dir !== root)
    .sort();
  if (!dirs.length)
    throw Error(
      "No workspace packages in " +
        root +
        ". Run from a monorepo root with workspaces, packages/* or apps/*.",
    );
  const names = new Set<string>();
  const warnings: string[] = [];
  const packages = dirs.map((dir) => {
    const manifest = json(join(dir, "package.json"));
    const name = manifest.name || slash(relative(root, dir));
    if (names.has(name)) throw Error("Duplicate workspace package " + name);
    names.add(name);
    const ignore = [
      ...skip,
      ...dirs
        .filter((child) => child.startsWith(dir + sep))
        .map((child) => slash(relative(dir, child)) + "/**"),
    ];
    const files = new Set(
      globSync(code, { cwd: dir, absolute: true, ignore })
        .map((file) => resolve(file))
        .sort(),
    );
    const configs = ["tsconfig.app.json", "tsconfig.json"].map((file) =>
      join(dir, file),
    );
    if (!configs.some(existsSync)) configs.push(join(root, "tsconfig.json"));
    const parsed = configs.filter(existsSync).flatMap((path) => {
      try {
        return [{ path, config: parseTsconfig(path) }];
      } catch {
        warnings.push("Could not read " + slash(relative(root, path)));
        return [];
      }
    });
    const aliases = parsed
      .map((c) => createPathsMatcher(c))
      .filter((m) => m !== null);
    const entries = entryFiles(manifest, dir, files, parsed[0]?.config);
    return { name, dir, files, entries, aliases };
  });
  return { packages, warnings, project: pkg.name || root.split(sep).at(-1) };
}
