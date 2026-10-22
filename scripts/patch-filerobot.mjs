#!/usr/bin/env node
/**
 * Patches react-filerobot-image-editor@5.0.1's lib build where compiled
 * modules use React.createElement <em>without importing React</em> (the
 * release relied on consumer-provided webpack ProvidePlugin). Run after
 * `npm install`:
 *
 *   node scripts/patch-filerobot.mjs
 *
 * Idempotent: files already importing React are skipped.
 */
import { readFile, writeFile, readdir, stat } from "node:fs/promises";
import path from "node:path";

const root = path.join(
  process.cwd(),
  "node_modules",
  "react-filerobot-image-editor",
  "lib"
);

/** bare `React.<x>` usages that require the default binding in scope */
const USES = /(?<![\w$.])React\.(createElement|useRef|useState|useEffect|useMemo|useCallback|useLayoutEffect|Fragment|cloneElement|forwardRef)/g;
function hasReactImport(src) {
  return /import\s+React[\s,}]/.test(src) ||
    /\{[^}]*\bReact\b[^}]*\}\s*from\s*["']react["']/.test(src) ||
    /import\s+\w+\s+from\s*["']react["']/.test(src);
}

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(p);
    else if (entry.name.endsWith(".js")) yield p;
  }
}

let patched = 0;
for await (const file of walk(root)) {
  const src = await readFile(file, "utf8");
  if (!USES.test(src)) continue;
  USES.lastIndex = 0;
  if (hasReactImport(src)) continue;
  const out = `import React from"react";${src}`;
  await writeFile(file, out);
  patched++;
  console.log("patched:", path.relative(process.cwd(), file));
}
console.log(patched === 0 ? "nothing to patch" : `patched ${patched} file(s)`);
