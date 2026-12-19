#!/usr/bin/env node
// Local preview server with live reload. Edit a scene and the open player
// updates in place; edit src/ and the page reloads. No dependencies.
//   npm run dev                     # then open the printed link
//   PORT=8080 npm run dev
import http from "node:http";
import { createReadStream, existsSync, readdirSync, statSync, watch } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT) || 5173;
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".gif": "image/gif", ".mp4": "video/mp4", ".md": "text/plain; charset=utf-8" };
const clients = new Set();

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/__events") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write(": connected\n\n");
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }
  let path = decodeURIComponent(url.pathname);
  if (path.endsWith("/")) path += "index.html";
  const file = resolve(root, "." + path);
  if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end("forbidden"); return; }
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end("not found"); return; }
  res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
  createReadStream(file).pipe(res);
});

let timer = null;
function notify(kind) {
  clearTimeout(timer);
  timer = setTimeout(() => { for (const c of clients) c.write(`data: ${kind}\n\n`); }, 80);
}
for (const dir of ["examples", "scenes", "private"]) {
  const p = join(root, dir);
  if (existsSync(p)) watch(p, { recursive: true }, (_, name) => { if (String(name).endsWith(".json")) notify("scene"); });
}
watch(join(root, "src"), () => notify("code"));
watch(join(root, "player.html"), () => notify("code"));

server.listen(port, "127.0.0.1", () => {
  const ex = readdirSync(join(root, "examples")).filter((f) => f.endsWith(".json"));
  console.log(`infra-motion dev server on http://localhost:${port}/`);
  for (const f of ex) console.log(`  http://localhost:${port}/player.html?scene=examples/${f}`);
  console.log("Scenes under examples/, scenes/ and private/ reload live.");
});
