import { readFileSync } from "node:fs";
import ts from "typescript";
import postcss from "postcss";
import parseValue from "postcss-value-parser";

export type Kind =
  "type" | "function" | "class" | "value" | "module" | "asset" | "unknown";
export type Binding = { name: string; type: boolean };
export type Reference = {
  specifier: string;
  line: number;
  mode:
    | "import"
    | "re-export"
    | "dynamic"
    | "side effect"
    | "require"
    | "css"
    | "extends";
  bindings: Binding[];
};
const binding = (name: string, type = false) => ({ name, type });
const has = (node: ts.Node, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) &&
  ts.getModifiers(node)?.some((m) => m.kind === kind);
function names(node: ts.BindingName): string[] {
  return ts.isIdentifier(node)
    ? [node.text]
    : node.elements.flatMap((e) =>
        ts.isBindingElement(e) ? names(e.name) : [],
      );
}

export function inspect(file: string) {
  const source = readFileSync(file, "utf8");
  const exported = new Map<string, Kind>();
  const local = new Map<string, Kind>();
  const stars: { specifier: string; type: boolean }[] = [];
  const refs: Reference[] = [];
  const named: { specifier: string; original: string; alias: string }[] = [];
  const result = { exported, stars, named, refs };
  if (file.endsWith(".css")) {
    exported.set("default", "asset");
    postcss.parse(source, { from: file }).walkAtRules("import", (rule) => {
      const first = parseValue(rule.params).nodes[0];
      const path =
        first?.type === "function" && first.value === "url"
          ? first.nodes[0]
          : first;
      if (path?.type === "string" || path?.type === "word")
        refs.push({
          specifier: path.value,
          line: rule.source?.start?.line ?? 1,
          mode: "css",
          bindings: [binding("default")],
        });
    });
    return result;
  }
  if (file.endsWith(".json")) {
    exported.set("default", "asset");
    const config = ts.parseJsonText(file, source);
    const object = config.statements[0]?.expression;
    if (object && ts.isObjectLiteralExpression(object)) {
      for (const field of object.properties) {
        if (
          !ts.isPropertyAssignment(field) ||
          field.name.getText(config) !== '"extends"'
        )
          continue;
        const base = field.initializer;
        for (const value of ts.isArrayLiteralExpression(base)
          ? base.elements
          : [base]) {
          if (ts.isStringLiteral(value))
            refs.push({
              specifier: value.text,
              line:
                config.getLineAndCharacterOfPosition(value.getStart(config))
                  .line + 1,
              mode: "extends",
              bindings: [binding("default")],
            });
        }
      }
    }
    return result;
  }
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  const position = (node: ts.Node) =>
    tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
  for (const node of tree.statements) {
    const kind =
      ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)
        ? "type"
        : ts.isFunctionDeclaration(node)
          ? "function"
          : ts.isClassDeclaration(node)
            ? "class"
            : "value";
    const ids = ts.isVariableStatement(node)
      ? node.declarationList.declarations.flatMap((d) => names(d.name))
      : "name" in node && node.name && ts.isIdentifier(node.name as ts.Node)
        ? [(node.name as ts.Identifier).text]
        : [];
    for (const id of ids) local.set(id, kind);
    if (has(node, ts.SyntaxKind.DefaultKeyword) || ts.isExportAssignment(node))
      exported.set("default", kind);
    else if (has(node, ts.SyntaxKind.ExportKeyword))
      for (const id of ids) exported.set(id, kind);
  }
  for (const node of tree.statements) {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const c = node.importClause;
      const bindings: Binding[] = [];
      if (c?.name) bindings.push(binding("default", c.isTypeOnly));
      if (c?.namedBindings) {
        if (ts.isNamespaceImport(c.namedBindings))
          bindings.push(binding("*", c.isTypeOnly));
        else
          for (const item of c.namedBindings.elements)
            bindings.push(
              binding(
                (item.propertyName || item.name).text,
                c.isTypeOnly || item.isTypeOnly,
              ),
            );
      }
      refs.push({
        specifier: node.moduleSpecifier.text,
        line: position(node),
        mode: bindings.length ? "import" : "side effect",
        bindings,
      });
    }
    if (ts.isExportDeclaration(node)) {
      const specifier =
        node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)
          ? node.moduleSpecifier.text
          : null;
      const bindings: Binding[] = [];
      if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const item of node.exportClause.elements) {
          const original = (item.propertyName || item.name).text;
          const type = node.isTypeOnly || item.isTypeOnly;
          exported.set(
            item.name.text,
            type ? "type" : (!specifier && local.get(original)) || "value",
          );
          if (specifier && !type)
            named.push({ specifier, original, alias: item.name.text });
          bindings.push(binding(original, type));
        }
      } else {
        if (node.exportClause)
          exported.set(
            node.exportClause.name.text,
            node.isTypeOnly ? "type" : "module",
          );
        else if (specifier) stars.push({ specifier, type: node.isTypeOnly });
        bindings.push(binding("*", node.isTypeOnly));
      }
      if (specifier)
        refs.push({
          specifier,
          line: position(node),
          mode: "re-export",
          bindings,
        });
    }
  }
  function visit(node: ts.Node) {
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === "require"))
    ) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteralLike(arg))
        refs.push({
          specifier: arg.text,
          line: position(node),
          mode:
            node.expression.kind === ts.SyntaxKind.ImportKeyword
              ? "dynamic"
              : "require",
          bindings: [binding("*")],
        });
    }
    if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      let qualifier = node.qualifier;
      while (qualifier && ts.isQualifiedName(qualifier))
        qualifier = qualifier.left;
      refs.push({
        specifier: node.argument.literal.text,
        line: position(node),
        mode: "import",
        bindings: [binding(qualifier?.text || "*", true)],
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return result;
}
