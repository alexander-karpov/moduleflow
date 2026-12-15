import { dirname, relative, resolve } from "node:path";
import { inspect, type Kind, type Reference } from "./syntax";
import { workspace, sourceFile, slash } from "./workspace";

export type Item = { name: string; entry: string; kind: Kind };
export type Link = {
  from: string;
  to: string;
  entry: string;
  name: string;
  type: boolean;
  sites: {
    file: string;
    line: number;
    mode: Reference["mode"];
    specifier: string;
  }[];
};
export type Graph = {
  project: string;
  packages: {
    name: string;
    path: string;
    files: number;
    exports: Item[];
    references: Item[];
  }[];
  links: Link[];
  warnings: string[];
};
type Package = ReturnType<typeof workspace>["packages"][number];

export function analyze(root: string): Graph {
  root = resolve(root);
  const { project, packages, warnings } = workspace(root);
  const byName = new Map(packages.map((p) => [p.name, p]));
  const owner = new Map<string, Package>();
  const parsed = new Map<string, ReturnType<typeof inspect>>();
  for (const pkg of packages) {
    for (const file of pkg.files) {
      owner.set(file, pkg);
      parsed.set(file, inspect(file));
    }
  }
  const sources = new Set(owner.keys());
  function locate(pkg: Package, file: string, specifier: string) {
    const bare = specifier.replace(/[?#].*$/, "");
    const name = bare
      .split("/")
      .slice(0, bare.startsWith("@") ? 2 : 1)
      .join("/");
    const target = byName.get(name);
    if (target) {
      const entry = "." + bare.slice(name.length);
      return { pkg: target, entry, file: target.entries.get(entry) };
    }
    const candidates = bare.startsWith(".")
      ? [resolve(dirname(file), bare)]
      : pkg.aliases.flatMap((match) => match(bare));
    for (const path of candidates) {
      const actual = sourceFile(path, sources);
      if (!actual) continue;
      const target = owner.get(actual)!;
      const entry =
        [...target.entries].find(([, v]) => v === actual)?.[0] ??
        "./" + slash(relative(target.dir, actual));
      return { pkg: target, entry, file: actual };
    }
  }

  // Follow barrel exports using syntax only. A star never forwards the default.
  function publicNames(
    file: string,
    seen = new Set<string>(),
  ): Map<string, Kind> {
    const mod = parsed.get(file);
    if (!mod) return new Map([["default", "asset"]]);
    if (seen.has(file)) return new Map();
    seen.add(file);
    const result = new Map(mod.exported);
    const resolved = new Map<string, Map<string, Kind>>();
    for (const entry of mod.named) {
      if (!resolved.has(entry.specifier)) {
        const ref = locate(owner.get(file)!, file, entry.specifier);
        resolved.set(
          entry.specifier,
          ref?.file ? publicNames(ref.file, seen) : new Map(),
        );
      }
      const kind = resolved.get(entry.specifier)?.get(entry.original);
      if (kind) result.set(entry.alias, kind);
    }
    for (const star of mod.stars) {
      const ref = locate(owner.get(file)!, file, star.specifier);
      if (!ref?.file) continue;
      for (const [name, kind] of publicNames(ref.file, seen)) {
        if (name !== "default" && !result.has(name))
          result.set(name, star.type ? "type" : kind);
      }
    }
    seen.delete(file);
    return result;
  }

  const items = new Map<string, Map<string, Item>>();
  const key = (entry: string, name: string) => JSON.stringify([entry, name]);
  for (const pkg of packages) {
    const list = new Map<string, Item>();
    for (const [entry, file] of pkg.entries) {
      for (const [name, kind] of publicNames(file))
        list.set(key(entry, name), { entry, name, kind });
    }
    items.set(pkg.name, list);
  }
  const references = new Map(
    packages.map((p) => [p.name, new Map<string, Item>()]),
  );
  const links = new Map<string, Link>();
  for (const [file, mod] of parsed) {
    const pkg = owner.get(file)!;
    for (const ref of mod.refs) {
      const target = locate(pkg, file, ref.specifier);
      if (!target || target.pkg === pkg) continue;
      const to = target.pkg.name,
        entry = target.entry;
      const list = items.get(to)!;
      for (const { name, type } of ref.bindings.length
        ? ref.bindings
        : [{ name: "(side effect)", type: false }]) {
        const id = key(entry, name);
        if (!list.has(id)) {
          const kind =
            name === "*" || !ref.bindings.length
              ? "module"
              : /\.(json|css|svg)$/.test(entry)
                ? "asset"
                : "unknown";
          references.get(to)!.set(id, { entry, name, kind });
        }
        const isType = type || list.get(id)?.kind === "type";
        const linkKey = JSON.stringify([pkg.name, to, entry, name, isType]);
        let link = links.get(linkKey);
        if (!link) {
          link = { from: pkg.name, to, entry, name, type: isType, sites: [] };
          links.set(linkKey, link);
        }
        link.sites.push({
          file: slash(relative(root, file)),
          line: ref.line,
          mode: ref.mode,
          specifier: ref.specifier,
        });
      }
    }
  }
  return {
    project,
    packages: packages.map((p) => ({
      name: p.name,
      path: slash(relative(root, p.dir)),
      files: p.files.size,
      exports: [...items.get(p.name)!.values()],
      references: [...references.get(p.name)!.values()],
    })),
    links: [...links.values()],
    warnings,
  };
}
