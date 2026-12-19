#!/usr/bin/env node
// Bundle a scene into ONE self-contained HTML file (player + engine + scene),
// handy for sending to reviewers. It works offline and needs no server.
//   node tools/bundle.mjs examples/rolling-upgrade.json            -> dist/rolling-upgrade.html
//   node tools/bundle.mjs a.json b.json -o out/                     -> out/a.html, out/b.html
//   node tools/bundle.mjs design.json -o design-review.html
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export function bundle(scene) {
  const read = (p) => readFileSync(join(root, p), "utf8");
  const noClose = (s) => s.replace(/<\/script/gi, "<\\/script");
  const data = JSON.stringify(scene).replace(/</g, "\\u003c");
  let html = read("player.html");
  const swaps = [
    ['<link rel="stylesheet" href="src/player.css">', `<style>\n${read("src/player.css")}\n</style>`],
    ['<script src="src/engine.js"></script>', `<script type="application/json" id="scene-data">${data}</script>\n<script>\n${noClose(read("src/engine.js"))}\n</script>`],
    ['<script src="src/player.js"></script>', `<script>\n${noClose(read("src/player.js"))}\n</script>`],
  ];
  for (const [from, to] of swaps) {
    if (!html.includes(from)) throw new Error(`player.html no longer contains ${from}`);
    html = html.replace(from, () => to);
  }
  return html;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const oi = args.indexOf("-o");
  const out = oi >= 0 ? args.splice(oi, 2)[1] : "dist";
  if (!args.length) { console.error("usage: node tools/bundle.mjs scene.json [more.json] [-o dir/ | -o file.html]"); process.exit(2); }
  const toFile = out.endsWith(".html") && args.length === 1;
  for (const file of args) {
    const scene = JSON.parse(readFileSync(file, "utf8"));
    const dest = toFile ? resolve(out) : resolve(out, basename(file, extname(file)) + ".html");
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, bundle(scene));
    console.log(`wrote ${dest}`);
  }
}
