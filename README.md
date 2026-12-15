# Moduleflow

Explore which pieces of a TypeScript package each workspace imports. Moduleflow reads a local monorepo and opens an interactive map in your browser. The analyzed project needs no plugin, build step or running Vite server.

## Run

Requires Node.js 22.12 or newer. From a workspace root, run `npx moduleflow`. To pin the tool locally, run `npm install --save-dev moduleflow` and add `"graph": "moduleflow"` to your scripts.

```sh
moduleflow ~/Documents/my-project
moduleflow . --no-open --port 4545
moduleflow . --html map.html
moduleflow . --json > graph.json
```

By default the CLI serves a snapshot on a free loopback port and opens your browser. Press Ctrl+C to stop the server. Run the command again to refresh after editing sources. The HTML report is self-contained and works offline. Both output formats contain package names, exported identifiers, import specifiers, relative paths and line numbers. Review these details before sharing a report.

## Explore

- Each package has a card. Outgoing rows name its dependencies. Select one to see the specific names imported from that package.
- Follow a line to the left edge of an export. A dashed line indicates a type import. Thick lines collect links to rows above or below the scroll area.
- Click an export for its consumers and source locations. A row’s rightmost number counts distinct consumers. A dash means no matching direct import was found in the current view.
- Switch between All, Values and Types to filter connections. The package API remains visible. Values includes asset imports and configuration references.
- Use the inspector to search by package, export or subpath. Click a package in the sidebar to zoom in. Drag the canvas or a card to rearrange the view. Scroll within a card to browse longer lists. Esc clears the selection.

## Scope

Moduleflow discovers packages in pnpm-workspace.yaml or package.json workspaces, with apps/* and packages/* as a fallback. It analyzes JS and TS sources, including tests and declaration files, CSS @import and tsconfig extends. It skips common output, dependency and hidden directories. It follows named and star re-exports, relative imports, TypeScript path aliases, conventional source layouts behind compiled entry points, and common package exports maps including wildcards.

The graph describes static imports. An import does not establish a runtime call. A name with no consumers here may still be used by another repository, a namespace import or a framework. Literal dynamic imports, require calls and namespace imports appear as module references (`*`). Computed imports, CommonJS export inference, Vite-only aliases and custom resolution plugins are outside the current analysis. Conditional exports and output-to-source mapping use heuristics.

JSON contains `project`, `packages`, `links` and `warnings`. Each package separates `exports` from other `references` such as direct file imports. Each link groups sites by consumer, provider, entry point, imported name and type/value mode. Lines are one-based.

## Develop

```sh
npm ci
npm test
npm run build
node dist/cli.js /path/to/monorepo --html /tmp/map.html
npm run test:browser -- /tmp/map.html
npm pack
```

The optional browser test uses local Chrome or a Chromium executable specified via `CHROME`. The output of `npm pack` can be installed from the tarball without cloning the repository.
