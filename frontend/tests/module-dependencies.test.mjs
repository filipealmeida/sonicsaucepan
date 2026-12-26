import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../src/", import.meta.url));

async function sourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.map((entry) => {
    const name = path.join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(name) : name.endsWith(".ts") ? [name] : [];
  }))).flat();
}

test("frontend TypeScript modules have no circular local dependencies", async () => {
  const files = await sourceFiles(root);
  const known = new Set(files);
  const edges = new Map();
  for (const file of files) {
    const source = ts.createSourceFile(file, await readFile(file, "utf8"), ts.ScriptTarget.Latest, true);
    const dependencies = [];
    for (const statement of source.statements) {
      if ((!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement))
        || !statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier)
        || !statement.moduleSpecifier.text.startsWith(".")) continue;
      const target = path.resolve(path.dirname(file), statement.moduleSpecifier.text);
      const resolved = [target, `${target}.ts`, path.join(target, "index.ts")].find((candidate) => known.has(candidate));
      if (resolved) dependencies.push(resolved);
    }
    edges.set(file, dependencies);
  }
  const done = new Set();
  const active = new Set();
  function visit(file, stack) {
    assert.ok(!active.has(file), `Circular dependency: ${[...stack, file].map((item) => path.relative(root, item)).join(" -> ")}`);
    if (done.has(file)) return;
    active.add(file);
    for (const dependency of edges.get(file)) visit(dependency, [...stack, file]);
    active.delete(file);
    done.add(file);
  }
  for (const file of files) visit(file, []);
});
