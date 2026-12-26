import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

test("a recolha não depende de pacotes instalados: no GitHub corre só com o Node", () => {
  const seen = new Set<string>(), bare: string[] = [], queue = [path.resolve("scripts/recolher.ts")];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, types, from] of fs.readFileSync(file, "utf8").matchAll(/^(?:import|export)\s+(type\s)?[^;]*?from\s+"([^"]+)"/gm)) {
      if (types || from.startsWith("node:")) continue;
      if (from.startsWith(".")) queue.push(path.resolve(path.dirname(file), from)); else bare.push(`${path.relative(".", file)} → ${from}`);
    }
  }
  assert.ok(seen.size > 20);
  assert.deepEqual(bare, []);
});
