#!/usr/bin/env node
// Compile every scene and render it at many moments. Fails on scene errors or
// on broken SVG output (NaN, undefined, Infinity). No dependencies.
//   node tools/check.mjs                 # all examples/*.json
//   node tools/check.mjs my-scene.json   # specific files
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const IM = createRequire(import.meta.url)(join(root, "src/engine.js"));

const files = process.argv.slice(2).length
  ? process.argv.slice(2)
  : readdirSync(join(root, "examples")).filter((f) => f.endsWith(".json")).map((f) => join(root, "examples", f));

let failed = 0;
for (const file of files) {
  let scene;
  try { scene = JSON.parse(readFileSync(file, "utf8")); }
  catch (e) { console.error(`✗ ${file}: not valid JSON (${e.message})`); failed++; continue; }
  const tl = IM.compile(scene);
  const problems = tl.errors.slice();
  for (let t = 0; t <= tl.duration + 0.001; t += 1 / 8) {
    const svg = IM.render(tl, t);
    const bad = svg.match(/NaN|undefined|Infinity/);
    if (bad) { problems.push(`render at ${t.toFixed(2)}s contains "${bad[0]}"`); break; }
  }
  if (problems.length) { failed++; console.error(`✗ ${file}`); for (const p of problems) console.error(`    ${p}`); }
  else console.log(`✓ ${file}  (${tl.duration.toFixed(1)} s, ${tl.steps.length} steps)`);
}
process.exit(failed ? 1 : 0);
