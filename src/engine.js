/*!
 * infra-motion: animated infrastructure design diagrams from a small JSON scene.
 * MIT License. No dependencies.
 *
 * compile(scene) replays the scene's beats once and turns them into tracks
 * (presence, geometry keyframes, attribute changes, links, traffic, camera).
 * render(timeline, t) draws any moment as an SVG string. Because the picture
 * is a pure function of time, the browser player, the MP4 exporter and the
 * checks all produce the same frames.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.InfraMotion = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const VERSION = "0.1.0";
  const W = 1920, H = 1080;
  const FONT = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans CJK SC', sans-serif";
  const MONO = "'JetBrains Mono', 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace";

  // Motion timing in seconds.
  const T = { move: 0.6, fly: 0.8, cam: 1.0, out: 0.28, stagger: 0.16, draw: 0.4, caption: 0.35 };

  const THEMES = {
    // Warm charcoal: dark, high-contrast, made for screens and video.
    charcoal: {
      bg: "#181410", bgInner: "#272019", bgEdge: "#0b0907",
      pool: "rgba(235,229,217,0.035)", card: "#221d17", ink: "#ebe5d9", soft: "#9d9587",
      line: "rgba(235,229,217,0.42)", faint: "rgba(235,229,217,0.16)", hair: "rgba(235,229,217,0.045)",
      red: "#fe5d33", redSoft: "rgba(254,93,51,0.16)", green: "#48c77e", greenSoft: "rgba(72,199,126,0.15)",
      gold: "#f0b446", goldSoft: "rgba(240,180,70,0.14)",
      pods: ["#f0b446", "#48c77e", "#6cb6ff", "#c79bf2", "#ff9e6b", "#5fd3c6", "#e8e1d3"],
      podInk: "#181410", capBg: "rgba(11,9,7,0.8)", capInk: "#f5f0e6", calloutBg: "#ebe5d9", calloutInk: "#181410",
    },
    // Paper: light, for documents and projectors in bright rooms.
    paper: {
      bg: "#faf5e9", bgInner: "#fffdf7", bgEdge: "#ece2cc",
      pool: "rgba(20,47,68,0.035)", card: "#fffdf5", ink: "#142f44", soft: "#56707d",
      line: "rgba(20,47,68,0.45)", faint: "rgba(20,47,68,0.2)", hair: "rgba(20,47,68,0.045)",
      red: "#ce4b25", redSoft: "rgba(206,75,37,0.12)", green: "#00786f", greenSoft: "rgba(0,120,111,0.12)",
      gold: "#c98a12", goldSoft: "rgba(237,182,65,0.2)",
      pods: ["#edb641", "#3aa58f", "#5b8fd6", "#9a72cf", "#e58a52", "#43b3a6", "#8aa0ad"],
      podInk: "#10283a", capBg: "rgba(20,47,68,0.92)", capInk: "#fff8e7", calloutBg: "#142f44", calloutInk: "#fff8e7",
    },
  };

  const STATES = { neutral: 1, active: 1, ok: 1, warn: 1, alert: 1, dim: 1 };
  const SIDES = { left: 1, right: 1, top: 1, bottom: 1 };
  const TONES = { red: 1, green: 1, gold: 1 };

  // Component kinds and their aliases -> glyph.
  const KIND = {
    users: "users", clients: "users", user: "person", person: "person",
    internet: "globe", globe: "globe", region: "globe",
    lb: "lb", "load-balancer": "lb", gateway: "lb", ingress: "lb",
    autoscaler: "gauge", gauge: "gauge", metrics: "gauge",
    queue: "funnel", funnel: "funnel", scheduler: "funnel",
    db: "db", database: "db", storage: "db",
    event: "bolt", bolt: "bolt", alert: "bolt",
    "control-plane": "layers", control: "layers", layers: "layers", api: "layers",
    security: "shield", shield: "shield", policy: "shield",
    cloud: "cloud",
    registry: "box", box: "box", package: "box", image: "box",
    server: "server", vm: "server", node: "server",
    gpu: "chip", chip: "chip", tpu: "chip", accelerator: "chip",
  };

  const ACTIONS = {
    add: 1, remove: 1, move: 1, schedule: 1, drain: 1, cordon: 1, uncordon: 1,
    fail: 1, recover: 1, state: 1, label: 1, meter: 1,
    link: 1, unlink: 1, traffic: 1, stop: 1,
    stamp: 1, note: 1, focus: 1, caption: 1,
  };

  // ---------- small helpers ----------
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const lerp = (a, b, p) => a + (b - a) * p;
  const easeOut = (x) => 1 - Math.pow(1 - clamp01(x), 3);
  const easeIn = (x) => Math.pow(clamp01(x), 3);
  const easeInOut = (x) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  const backOut = (x, s) => { x = clamp01(x); s = s == null ? 1.3 : s; const c = s + 1; return 1 + c * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2); };
  // Damped spring 0 -> 1 (stiffness 280, damping 13, mass 0.65): a quick pop with ~18% overshoot.
  function spring(dt) {
    if (dt <= 0) return 0;
    const k = 280, c = 13, m = 0.65;
    const w0 = Math.sqrt(k / m), z = c / (2 * Math.sqrt(k * m)), wd = w0 * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w0 * dt) * (Math.cos(wd * dt) + (z * w0 / wd) * Math.sin(wd * dt));
  }
  const f = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : 0);
  const f3 = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : 0);
  const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const arr = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const fmtT = (t) => `${(Math.round(t * 10) / 10).toFixed(1)}s`;

  // Approximate text width; CJK and other wide characters count as one em.
  function textW(s, size, ls) {
    let u = 0, n = 0;
    for (const ch of String(s)) { n++; const c = ch.codePointAt(0); u += c > 0x2e7f ? 1 : /[A-Z0-9MWmw@#%&]/.test(ch) ? 0.64 : ch === " " ? 0.3 : 0.53; }
    return u * size + (ls || 0) * n;
  }
  const fit = (s, size, w) => Math.max(9, Math.min(size, (size * w) / Math.max(1, textW(s, size))));

  const R = (x, y, w, h) => ({ x, y, w, h });
  const same = (a, b) => !!a && !!b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;
  const lerpRect = (a, b, p) => R(lerp(a.x, b.x, p), lerp(a.y, b.y, p), lerp(a.w, b.w, p), lerp(a.h, b.h, p));
  const center = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  function edgePoint(r, toward) {
    const c = center(r), dx = toward.x - c.x, dy = toward.y - c.y;
    if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return c;
    const sx = Math.abs(dx) < 1e-6 ? Infinity : r.w / 2 / Math.abs(dx);
    const sy = Math.abs(dy) < 1e-6 ? Infinity : r.h / 2 / Math.abs(dy);
    const s = Math.min(sx, sy);
    return { x: c.x + dx * s, y: c.y + dy * s };
  }

  function tone(P, state) {
    switch (state) {
      case "alert": return { stroke: P.red, fill: P.redSoft, ink: P.red };
      case "ok": return { stroke: P.green, fill: P.greenSoft, ink: P.green };
      case "warn": case "active": return { stroke: P.gold, fill: P.goldSoft, ink: P.gold };
      default: return { stroke: P.line, fill: null, ink: P.ink };
    }
  }
  const toneOf = (P, name) => (name === "red" ? P.red : name === "green" ? P.green : P.gold);
  const toneSoft = (P, name) => (name === "red" ? P.redSoft : name === "green" ? P.greenSoft : P.goldSoft);

  // ---------- glyphs (drawn around 0,0 in a ~110px box) ----------
  function glyph(kind, P, t, state) {
    const ink = state === "alert" ? P.red : state === "ok" ? P.green : state === "warn" || state === "active" ? P.gold : P.ink;
    const acc = state === "alert" ? P.red : P.gold;
    const fill = P.card;
    const pulse = 0.5 + 0.5 * Math.sin(t * 4.8);
    const bob = Math.sin(t * 3.3) * 2.4;
    const s = `stroke="${ink}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
    let g = `<g ${s}>`;
    switch (kind) {
      case "server":
        [-34, -8, 18].forEach((y, i) => {
          const led = state === "alert" ? P.red : state === "dim" ? P.soft : i === 0 ? acc : P.green;
          const blink = state === "dim" ? 0.4 : 0.45 + 0.55 * Math.abs(Math.sin(t * 6 + i * 1.7));
          g += `<rect x="-46" y="${y}" width="92" height="22" rx="5" fill="${fill}"/>`
            + `<circle cx="-30" cy="${y + 11}" r="3.8" fill="${led}" stroke="none" opacity="${f3(blink)}"/>`
            + `<line x1="-14" y1="${y + 11}" x2="32" y2="${y + 11}" stroke-width="2.6" opacity="0.6"/>`;
        });
        break;
      case "chip":
        [-26, -9, 9, 26].forEach((o) => {
          g += `<line x1="${o}" y1="-40" x2="${o}" y2="-53"/><line x1="${o}" y1="40" x2="${o}" y2="53"/>`
            + `<line x1="-40" y1="${o}" x2="-53" y2="${o}"/><line x1="40" y1="${o}" x2="53" y2="${o}"/>`;
        });
        g += `<rect x="-40" y="-40" width="80" height="80" rx="12" fill="${fill}"/>`
          + `<rect x="-20" y="-20" width="40" height="40" rx="5" fill="${acc}" fill-opacity="${f3(0.18 + pulse * 0.25)}" stroke="${acc}"/>`;
        break;
      case "users":
        [-38, 0, 38].forEach((ox, i) => {
          const dy = i === 1 ? -4 + bob : 4 + bob * 0.5;
          g += `<g transform="translate(${ox} ${f(dy)})"><circle cy="-26" r="12" fill="${fill}"/><rect x="-13" y="-10" width="26" height="34" rx="10" fill="${fill}"/>`
            + `<line x1="-6" y1="24" x2="-10" y2="46"/><line x1="6" y1="24" x2="10" y2="46"/></g>`;
        });
        break;
      case "person":
        g += `<g transform="translate(0 ${f(bob)})"><circle cy="-30" r="17" fill="${fill}"/><rect x="-18" y="-8" width="36" height="46" rx="14" fill="${fill}"/></g>`
          + `<line x1="-8" y1="${f(38 + bob)}" x2="-12" y2="56"/><line x1="8" y1="${f(38 + bob)}" x2="12" y2="56"/>`;
        break;
      case "globe":
        g += `<circle r="42" fill="${fill}"/><ellipse rx="18" ry="42"/><line x1="-42" y1="0" x2="42" y2="0"/>`
          + `<path d="M -36 -21 Q 0 -12 36 -21"/><path d="M -36 21 Q 0 12 36 21"/>`;
        break;
      case "lb": {
        const ends = [[-38, 30], [0, 30], [38, 30]];
        ends.forEach(([x, y]) => { g += `<line x1="0" y1="-14" x2="${x}" y2="${y - 11}" stroke-width="3"/>`; });
        g += `<rect x="-28" y="-46" width="56" height="32" rx="9" fill="${fill}"/>`;
        ends.forEach(([x, y]) => { g += `<circle cx="${x}" cy="${y}" r="11" fill="${fill}"/>`; });
        const cyc = t * 1.3, br = ends[Math.floor(cyc) % 3], q = cyc % 1;
        g += `<circle cx="${f(br[0] * q)}" cy="${f(-14 + (br[1] - 11 + 14) * q)}" r="5" fill="${acc}" stroke="none"/>`;
        break;
      }
      case "gauge": {
        const ang = state === "alert" ? 64 : state === "ok" ? 42 : -40 + pulse * 72;
        g += `<path d="M -46 18 A 46 46 0 0 1 46 18" stroke-width="8" opacity="0.25"/>`
          + `<path d="M -46 18 A 46 46 0 0 1 46 18" stroke="${acc}" stroke-width="8" stroke-dasharray="145" stroke-dashoffset="${state === "alert" ? 15 : 48}"/>`
          + `<g transform="translate(0 18) rotate(${f(ang)})"><line x1="0" y1="4" x2="0" y2="-38" stroke="${acc}" stroke-width="4.5"/><circle r="6" fill="${ink}" stroke="none"/></g>`;
        break;
      }
      case "funnel":
        g += `<polygon points="-46,-38 46,-38 14,6 14,42 -14,42 -14,6" fill="${fill}"/>`;
        [-20, 0, 20].forEach((x, i) => { g += `<circle cx="${f(x * 0.6)}" cy="${f(-26 + ((t * 42 + i * 18) % 52))}" r="4" fill="${acc}" stroke="none"/>`; });
        break;
      case "db":
        g += `<path d="M -40 -32 V 32 A 40 12 0 0 0 40 32 V -32" fill="${fill}"/><ellipse cy="-32" rx="40" ry="12" fill="${fill}"/>`
          + `<path d="M -40 0 A 40 12 0 0 0 40 0" opacity="0.7"/>`;
        break;
      case "bolt":
        g += `<polygon points="8,-46 -26,4 -4,4 -14,46 28,-8 4,-8" fill="${acc}" fill-opacity="${f3(0.25 + pulse * 0.35)}" stroke="${acc}"/>`;
        break;
      case "layers":
        [22, 0, -22].forEach((y, i) => {
          g += `<path d="M 0 ${y - 22} L 46 ${y} L 0 ${y + 22} L -46 ${y} Z" fill="${fill}"${i === 2 ? ` stroke="${acc}" stroke-opacity="${f3(0.6 + 0.4 * pulse)}"` : ""}/>`;
        });
        break;
      case "shield":
        g += `<path d="M 0 -46 L 38 -32 V 2 Q 38 30 0 48 Q -38 30 -38 2 V -32 Z" fill="${fill}"/><path d="M -15 2 L -3 14 L 18 -12" stroke="${acc}" stroke-width="5"/>`;
        break;
      case "cloud":
        g += `<path d="M -30 26 H 30 A 22 22 0 0 0 28 -16 A 30 30 0 0 0 -28 -12 A 19 19 0 0 0 -30 26 Z" fill="${fill}"/>`;
        break;
      case "box":
        g += `<path d="M 0 -44 L 40 -22 L 40 24 L 0 46 L -40 24 L -40 -22 Z" fill="${fill}"/><path d="M -40 -22 L 0 0 L 40 -22 M 0 0 V 46"/>`;
        break;
      default:
        g += `<rect x="-40" y="-40" width="80" height="80" rx="14" fill="${fill}"/>`;
    }
    return g + "</g>";
  }

  // ---------- geometry shared by layout and drawing ----------
  const nodeHeader = (r) => Math.max(30, Math.min(48, r.h * 0.27));
  function podSlots(r, n) {
    n = Math.max(1, n);
    const hh = nodeHeader(r), pad = 12, g = 8;
    const area = R(r.x + pad, r.y + hh + 8, r.w - pad * 2, r.h - hh - 8 - pad - 4);
    const cols = n <= 2 ? (r.w > r.h * 1.6 ? n : 1) : n <= 4 ? 2 : n <= 9 ? 3 : 4;
    const rows = Math.ceil(n / cols);
    const ph = Math.max(10, Math.min(38, (area.h - g * (rows - 1)) / rows));
    const pw = Math.max(10, (area.w - g * (cols - 1)) / cols);
    const out = [];
    for (let k = 0; k < n; k++) out.push(R(area.x + (k % cols) * (pw + g), area.y + Math.floor(k / cols) * (ph + g), pw, ph));
    return out;
  }
  const TRAY_HEAD = 58;
  function traySlot(r, k) {
    const g = 8, pw = (r.w - 28 - g) / 2, ph = 34;
    return R(r.x + 14 + (k % 2) * (pw + g), r.y + TRAY_HEAD + Math.floor(k / 2) * (ph + g), pw, ph);
  }

  // =====================================================================
  // compile
  // =====================================================================
  function compile(sceneIn) {
    const errors = [];
    const err = (m) => { if (!errors.includes(m)) errors.push(m); };
    let scene = sceneIn;
    if (!scene || typeof scene !== "object" || Array.isArray(scene)) { err("The scene must be a JSON object."); scene = {}; }
    const theme = THEMES[scene.theme] ? scene.theme : "charcoal";
    if (scene.theme != null && !THEMES[scene.theme]) err(`Unknown theme "${scene.theme}": use "charcoal" or "paper".`);

    // ---- 1. register every element (including ones that appear later) ----
    const defs = Object.create(null);
    const order = [];
    function define(type, d, where, extra) {
      if (!d || typeof d !== "object" || Array.isArray(d)) { err(`${where}: expected an object.`); return null; }
      if (d.id == null || d.id === "") { err(`${where}: this ${type} needs an "id".`); return null; }
      const id = String(d.id);
      if (id === "pending" || id === "cluster" || id === "all") { err(`${where}: the id "${id}" is reserved.`); return null; }
      if (defs[id]) { err(`${where}: duplicate id "${id}".`); return null; }
      const def = Object.assign({}, d, extra || {}, { id, type });
      if (def.state != null && !STATES[def.state]) { err(`${where}: unknown state "${def.state}".`); def.state = "neutral"; }
      defs[id] = def;
      order.push(id);
      return def;
    }
    function defineComp(c, where, later) {
      const d = define("comp", c, where, { _later: !!later });
      if (!d) return null;
      d.glyph = KIND[d.kind] || (d.kind == null ? "server" : null);
      if (!d.glyph) { err(`${where}: unknown kind "${d.kind}". Known: ${Object.keys(KIND).join(", ")}.`); d.glyph = "server"; }
      d.place = d.place || "left";
      if (!SIDES[d.place]) { err(`${where}: place must be left, right, top or bottom.`); d.place = "left"; }
      return d;
    }
    function definePod(p, where, nodeId, k, later) {
      if (typeof p === "string") p = { id: `${nodeId || "pending"}.${k}`, label: p };
      const nodeRef = p && p.node != null ? String(p.node) : nodeId;
      const d = define("pod", p, where, { node: nodeRef || null, _later: !!later });
      if (!d) return null;
      d.app = String(d.app != null ? d.app : (d.label != null ? d.label : d.id)).split(/[-_.\s/]/)[0];
      return d;
    }
    function defineNode(n, where, poolId, later) {
      if (typeof n === "string") n = { id: n };
      const d = define("node", n, where, { pool: poolId, _later: !!later });
      if (!d) return null;
      arr(n.pods).forEach((p, k) => definePod(p, `${where}.pods[${k}]`, d.id, k, later));
      return d;
    }
    function definePool(p, where, later) {
      const d = define("pool", p, where, { _later: !!later });
      if (!d) return null;
      arr(p.nodes).forEach((n, j) => defineNode(n, `${where}.nodes[${j}]`, d.id, later));
      return d;
    }

    arr(scene.components).forEach((c, i) => defineComp(c, `components[${i}]`));
    arr(scene.pools).forEach((p, i) => definePool(p, `pools[${i}]`));
    arr(scene.pods).forEach((p, i) => definePod(p, `pods[${i}]`, null, i));

    // Beats may define new elements inline ("add" a node, pod, pool or component).
    const beatsIn = arr(scene.beats).map((b, i) => {
      if (!b || typeof b !== "object" || Array.isArray(b)) { err(`beats[${i}]: expected an object.`); return null; }
      const c = Object.assign({}, b, { _i: i, _new: [], _refs: [] });
      if (c.do != null && !ACTIONS[c.do]) err(`beats[${i}]: unknown action "${c.do}". Known: ${Object.keys(ACTIONS).join(", ")}.`);
      if (c.do === "add") {
        const where = `beats[${i}]`;
        const pushNew = (d) => { if (d) c._new.push(d.id); };
        if (c.pool && typeof c.pool === "object") {
          const pd = definePool(c.pool, `${where}.pool`, true);
          pushNew(pd);
        }
        const poolRef = typeof c.pool === "string" ? c.pool : null;
        arr(c.component).concat(arr(c.components)).forEach((x, k) => {
          if (typeof x === "string") c._refs.push(x); else pushNew(defineComp(x, `${where}.components[${k}]`, true));
        });
        arr(c.node).concat(arr(c.nodes)).forEach((x, k) => {
          if (typeof x === "string") { c._refs.push(x); return; }
          const pool = x && x.pool != null ? String(x.pool) : poolRef;
          if (!pool) { err(`${where}.nodes[${k}]: a new node needs "pool".`); return; }
          const nd = defineNode(x, `${where}.nodes[${k}]`, pool, true);
          if (nd) nd._own = true; // shown by this beat, never by a parent pool
          pushNew(nd);
        });
        arr(c.pod).concat(arr(c.pods)).forEach((x, k) => {
          if (typeof x === "string") { c._refs.push(x); return; }
          const to = c.to != null && c.to !== "pending" ? String(c.to) : null;
          const pd = definePod(x, `${where}.pods[${k}]`, to, k, true);
          if (pd) pd._own = true; // shown by this beat, never by its node
          pushNew(pd);
        });
      }
      return c;
    }).filter(Boolean);

    // Cross-references.
    const childNodes = Object.create(null), childPods = Object.create(null);
    for (const id of order) {
      const d = defs[id];
      if (d.type === "node") {
        if (!defs[d.pool] || defs[d.pool].type !== "pool") { err(`node "${id}": unknown pool "${d.pool}".`); delete defs[id]; continue; }
        (childNodes[d.pool] = childNodes[d.pool] || []).push(id);
      }
    }
    for (let i = order.length - 1; i >= 0; i--) if (!defs[order[i]]) order.splice(i, 1);
    for (const id of order) {
      const d = defs[id];
      if (d.type === "pod" && d.node) {
        if (!defs[d.node] || defs[d.node].type !== "node") { err(`pod "${id}": unknown node "${d.node}"; it starts in Pending.`); d.node = null; }
        else (childPods[d.node] = childPods[d.node] || []).push(id);
      }
    }
    const rank = Object.create(null);
    order.forEach((id, i) => { rank[id] = i; });
    const byRank = (a, b) => rank[a] - rank[b];

    // Pod colours: one per app, in order of first appearance.
    const apps = [];
    const podColor = Object.create(null);
    for (const id of order) {
      const d = defs[id];
      if (d.type !== "pod") continue;
      if (typeof d.color === "string" && /^#[0-9a-f]{3,8}$/i.test(d.color)) { podColor[id] = d.color; continue; }
      let k = num(d.color);
      if (k == null) { let a = apps.indexOf(d.app); if (a < 0) { apps.push(d.app); a = apps.length - 1; } k = a; }
      podColor[id] = THEMES[theme].pods[Math.abs(Math.round(k)) % THEMES[theme].pods.length];
    }

    // ---- 2. live state and the operations beats perform on it ----
    const S = { shown: {}, pools: [], poolNodes: {}, nodePods: {}, pending: [], tray: false, attrs: {}, links: {}, traffic: {}, focus: null, zoom: null };
    for (const id of order) {
      const d = defs[id];
      S.attrs[id] = {
        label: d.label != null ? String(d.label) : id,
        sub: d.sub != null ? String(d.sub) : "",
        state: d.state || "neutral",
        cordoned: false,
        badge: d.badge != null ? String(d.badge) : "",
        meter: num(d.meter),
        meterLabel: d.meterLabel != null ? String(d.meterLabel) : "",
        parent: d.type === "node" ? d.pool : d.type === "pod" ? d.node || "pending" : "",
      };
    }

    let fx = null; // per-beat start delays, by element id
    const delay = (id, d) => { if (fx && !(id in fx)) fx[id] = d; };

    function detach(s, pid) {
      if (!s.shown[pid]) return;
      const a = s.attrs[pid].parent;
      if (a === "pending") s.pending = s.pending.filter((x) => x !== pid);
      else if (s.nodePods[a]) s.nodePods[a] = s.nodePods[a].filter((x) => x !== pid);
    }
    function placePod(s, pid, where) {
      detach(s, pid);
      if (where !== "pending" && !s.shown[where]) where = "pending";
      if (where === "pending") { s.pending.push(pid); s.tray = true; }
      else (s.nodePods[where] = s.nodePods[where] || []).push(pid);
      s.attrs[pid].parent = where;
      s.shown[pid] = true;
    }
    function showNode(s, id, d0) {
      if (s.shown[id]) return;
      const pool = defs[id].pool;
      if (!s.shown[pool]) showPool(s, pool, false, d0);
      s.shown[id] = true;
      (s.poolNodes[pool] = s.poolNodes[pool] || []).push(id);
      s.nodePods[id] = s.nodePods[id] || [];
      delay(id, d0);
      let k = 0;
      for (const pid of childPods[id] || []) {
        if (defs[pid].hidden || defs[pid]._own || s.shown[pid]) continue;
        placePod(s, pid, id);
        delay(pid, d0 + 0.3 + 0.07 * k++);
      }
    }
    function showPool(s, id, cascade, d0) {
      if (!s.shown[id]) {
        s.shown[id] = true;
        s.pools.push(id);
        s.pools.sort(byRank);
        s.poolNodes[id] = s.poolNodes[id] || [];
        delay(id, d0 || 0);
      }
      if (!cascade) return;
      let k = 0;
      for (const nid of childNodes[id] || []) if (!defs[nid].hidden && !defs[nid]._own && !s.shown[nid]) showNode(s, nid, (d0 || 0) + 0.2 + 0.1 * k++);
    }
    function hide(s, id, d0) {
      if (!s.shown[id]) return;
      const d = defs[id];
      delay(id, d0);
      if (d.type === "pod") detach(s, id);
      else if (d.type === "node") {
        for (const pid of (s.nodePods[id] || []).slice()) hide(s, pid, d0);
        s.poolNodes[d.pool] = (s.poolNodes[d.pool] || []).filter((x) => x !== id);
        delete s.nodePods[id];
      } else if (d.type === "pool") {
        for (const nid of (s.poolNodes[id] || []).slice()) hide(s, nid, d0);
        s.pools = s.pools.filter((x) => x !== id);
      }
      delete s.shown[id];
      for (const k in s.links) if (s.links[k].from === id || s.links[k].to === id) delete s.links[k];
      for (const k in s.traffic) if (s.traffic[k].from === id || s.traffic[k].to === id) delete s.traffic[k];
      if (s.focus) { s.focus = s.focus.filter((x) => x !== id); if (!s.focus.length) s.focus = null; }
    }

    const capOf = (nid) => {
      const d = defs[nid];
      return num(d.capacity) != null ? num(d.capacity) : num(defs[d.pool].capacity) != null ? num(defs[d.pool].capacity) : num(scene.podsPerNode) != null ? num(scene.podsPerNode) : 4;
    };
    const freeOf = (s, nid) => capOf(nid) - (s.nodePods[nid] || []).length;
    const usable = (s, nid) => !!s.shown[nid] && !s.attrs[nid].cordoned && s.attrs[nid].state !== "alert";
    function pick(s, cands) {
      let best = null, bf = 0;
      for (const nid of cands) { if (!usable(s, nid)) continue; const fr = freeOf(s, nid); if (fr > bf) { bf = fr; best = nid; } }
      return best;
    }
    const allNodes = (s) => s.pools.reduce((a, p) => a.concat(s.poolNodes[p] || []), []);

    // ---- 3. beat timing ----
    const shown0 = {};
    // A dry run of the initial state, only to know what the intro shows.
    for (const id of order) initialShow(S, id);
    Object.assign(shown0, S.shown);
    function initialShow(s, id) {
      const d = defs[id];
      if (d.hidden || d._later || s.shown[id]) return;
      if (d.type === "comp") s.shown[id] = true;
      else if (d.type === "pool") showPool(s, id, false);
      else if (d.type === "node") { if (s.shown[d.pool]) showNode(s, id, 0); }
      else if (d.type === "pod" && !d.node) placePod(s, id, "pending");
    }
    const hasCluster = !!(scene.cluster && typeof scene.cluster === "object");
    const clusterShown = hasCluster && !scene.cluster.hidden;

    const introAt = Object.create(null);
    {
      if (clusterShown) introAt.cluster = 0.1;
      const kinds = { comp: [0.25, 0.12, 1.2], pool: [0.3, 0.14, 1.2], node: [0.55, 0.07, 1.5], pod: [0.9, 0.035, 2.0] };
      for (const ty of ["comp", "pool", "node", "pod"]) {
        let i = 0;
        for (const id of order) if (defs[id].type === ty && shown0[id]) introAt[id] = Math.min(kinds[ty][2], kinds[ty][0] + kinds[ty][1] * i++);
      }
      if (S.tray) introAt.pending = 0.4;
    }
    const introEnd = Math.max(0.6, ...Object.values(introAt)) + 0.6;

    let prevAt = null;
    const beats = beatsIn.map((b) => {
      let at = num(b.at);
      if (at == null) at = prevAt == null ? Math.max(2, introEnd) + (num(b.after) || 0) : prevAt + (num(b.after) != null ? num(b.after) : 2.6);
      if (b.at != null && num(b.at) == null) err(`beats[${b._i}]: "at" must be a number of seconds.`);
      prevAt = at;
      return Object.assign(b, { at: Math.max(0, at), do: b.do || "caption" });
    }).sort((a, b) => a.at - b.at || a._i - b._i);

    const bWhere = (b) => `beats[${b._i}] (${b.do} at ${fmtT(b.at)})`;
    const known = (b, id, types) => {
      if (id === "pending" || id === "cluster") return !types || types.includes(id);
      const d = defs[id];
      if (!d) { err(`${bWhere(b)}: unknown id "${id}".`); return false; }
      if (types && !types.includes(d.type)) { err(`${bWhere(b)}: "${id}" is a ${d.type}; expected ${types.join(" or ")}.`); return false; }
      return true;
    };
    const targetsOf = (b) => arr(b.targets).concat(b.target != null && b.target !== "all" ? [b.target] : []).map(String);
    function nodeList(s, b, spec) {
      const out = [];
      for (const id of arr(spec).map(String)) {
        if (!known(b, id, ["node", "pool"])) continue;
        if (defs[id].type === "node") out.push(id); else out.push(...(s.poolNodes[id] || []));
      }
      return out;
    }
    const podList = (b) => arr(b.pods).concat(b.pod != null ? [b.pod] : []).map(String);

    // ---- 4. apply a beat ----
    function apply(s, b) {
      const ids = targetsOf(b);
      switch (b.do) {
        case "add": {
          let k = 0;
          for (const id of b._new.concat(b._refs, ids)) {
            if (!known(b, id, ["comp", "pool", "node", "pod"])) continue;
            const d = defs[id];
            if (d.type === "comp") { s.shown[id] = true; delay(id, 0.1 * k++); }
            else if (d.type === "pool") showPool(s, id, true, 0.1 * k++);
            else if (d.type === "node") showNode(s, id, 0.15 * k++);
            else {
              const to = b.to != null ? String(b.to) : d.node || "pending";
              if (to !== "pending" && !known(b, to, ["node"])) continue;
              placePod(s, id, to);
              delay(id, 0.09 * k++);
            }
          }
          break;
        }
        case "remove": {
          let k = 0;
          for (const id of ids.concat(podList(b))) if (known(b, id, ["comp", "pool", "node", "pod"])) hide(s, id, 0.08 * k++);
          break;
        }
        case "move": {
          const to = b.to != null ? String(b.to) : null;
          if (!to) { err(`${bWhere(b)}: "move" needs "to" (a node or "pending").`); break; }
          if (to !== "pending" && !known(b, to, ["node"])) break;
          let k = 0;
          for (const pid of podList(b).concat(ids)) {
            if (!known(b, pid, ["pod"])) continue;
            placePod(s, pid, to);
            if (to !== "pending" && s.attrs[pid].state === "alert") s.attrs[pid].state = "neutral";
            delay(pid, T.stagger * k++);
          }
          break;
        }
        case "schedule": {
          const cands = b.to != null ? nodeList(s, b, b.to) : allNodes(s);
          const pods = podList(b).length ? podList(b).filter((p) => known(b, p, ["pod"])) : s.pending.slice();
          let k = 0;
          for (const pid of pods) {
            const nid = pick(s, cands);
            if (!nid) continue;
            placePod(s, pid, nid);
            if (s.attrs[pid].state === "alert") s.attrs[pid].state = "neutral";
            delay(pid, T.stagger * k++);
          }
          break;
        }
        case "drain": {
          const drained = ids.filter((id) => known(b, id, ["node"]));
          let k = 0;
          for (const nid of drained) {
            s.attrs[nid].cordoned = true;
            if (!s.attrs[nid].badge || s.attrs[nid].badge === "Cordoned") s.attrs[nid].badge = b.badge != null ? String(b.badge) : "Drained";
          }
          for (const nid of drained) {
            const pool = defs[nid].pool;
            const cands = (b.to != null ? nodeList(s, b, b.to) : (s.poolNodes[pool] || [])).filter((x) => !drained.includes(x));
            for (const pid of (s.nodePods[nid] || []).slice()) {
              const dest = pick(s, cands) || (b.to == null ? pick(s, allNodes(s).filter((x) => !drained.includes(x))) : null) || "pending";
              placePod(s, pid, dest);
              if (dest !== "pending" && s.attrs[pid].state === "alert") s.attrs[pid].state = "neutral";
              delay(pid, 0.2 + T.stagger * k++);
            }
          }
          break;
        }
        case "cordon":
        case "uncordon":
          for (const id of ids) {
            if (!known(b, id, ["node"])) continue;
            const a = s.attrs[id];
            if (b.do === "cordon") { a.cordoned = true; if (!a.badge) a.badge = b.badge != null ? String(b.badge) : "Cordoned"; }
            else { a.cordoned = false; if (a.badge === "Cordoned" || a.badge === "Drained") a.badge = ""; }
          }
          break;
        case "fail":
        case "recover": {
          const failing = b.do === "fail";
          let k = 0;
          const one = (id, d0) => {
            const a = s.attrs[id];
            a.state = failing ? "alert" : b.state && STATES[b.state] ? b.state : "neutral";
            if (!failing) a.cordoned = false; // a recovered node is schedulable again
            if (defs[id].type === "node") a.badge = b.badge != null ? String(b.badge) : failing ? "NotReady" : "";
            else if (b.badge != null) a.badge = String(b.badge);
            else if (!failing) a.badge = "";
            delay(id, d0);
            if (defs[id].type === "node") for (const pid of s.nodePods[id] || []) {
              s.attrs[pid].state = failing ? "alert" : "neutral";
              delay(pid, d0 + 0.05);
            }
          };
          for (const id of ids) {
            if (!known(b, id, ["node", "pool", "comp"])) continue;
            one(id, 0);
            if (defs[id].type === "pool") for (const nid of s.poolNodes[id] || []) one(nid, 0.12 * ++k);
          }
          if (b.state && !STATES[b.state]) err(`${bWhere(b)}: unknown state "${b.state}".`);
          break;
        }
        case "state":
          if (b.state != null && !STATES[b.state]) { err(`${bWhere(b)}: unknown state "${b.state}". Use ${Object.keys(STATES).join(", ")}.`); break; }
          ids.forEach((id, k) => {
            if (!known(b, id, ["comp", "pool", "node", "pod"])) return;
            if (b.state != null) s.attrs[id].state = b.state;
            if (b.badge !== undefined) s.attrs[id].badge = b.badge == null ? "" : String(b.badge);
            delay(id, 0.08 * k);
          });
          break;
        case "label":
          for (const id of ids) {
            if (!known(b, id, ["comp", "pool", "node", "pod"])) continue;
            if (b.label != null) s.attrs[id].label = String(b.label);
            if (b.sub != null) s.attrs[id].sub = String(b.sub);
          }
          break;
        case "meter":
          if (num(b.value) == null && b.value !== null) { err(`${bWhere(b)}: "meter" needs a numeric "value" from 0 to 1 (or null to hide it).`); break; }
          for (const id of ids) {
            if (!known(b, id, ["pool", "node", "comp"])) continue;
            s.attrs[id].meter = b.value === null ? null : num(b.value);
            s.attrs[id].meterLabel = b.label != null ? String(b.label) : "";
          }
          break;
        case "link":
        case "unlink":
        case "traffic":
        case "stop": {
          const map = b.do === "link" || b.do === "unlink" ? s.links : s.traffic;
          const from = b.from != null ? String(b.from) : null, to = b.to != null ? String(b.to) : null;
          if (b.do === "link" || b.do === "traffic") {
            if (!from || !to) { err(`${bWhere(b)}: needs "from" and "to".`); break; }
            if (!known(b, from) || !known(b, to)) break;
            map[`${from}>${to}`] = b.do === "link"
              ? { from, to, label: b.label != null ? String(b.label) : "", dashed: !!b.dashed }
              : { from, to, label: b.label != null ? String(b.label) : "", rate: Math.max(1, Math.min(40, num(b.rate) || 6)), spread: b.spread !== false, tone: TONES[b.tone] ? b.tone : "gold" };
          } else {
            for (const k in map) if ((!from || map[k].from === from) && (!to || map[k].to === to)) delete map[k];
          }
          break;
        }
        case "focus": {
          const list = ids.filter((id) => known(b, id));
          s.focus = list.length ? list : null;
          s.zoom = num(b.zoom);
          break;
        }
        case "stamp":
          if (!b.text) err(`${bWhere(b)}: "stamp" needs "text".`);
          if (b.target != null) known(b, String(b.target));
          break;
        case "note":
          if (!b.text) err(`${bWhere(b)}: "note" needs "text".`);
          if (!ids.length) err(`${bWhere(b)}: "note" needs a "target".`);
          else known(b, ids[0]);
          break;
        default:
          break;
      }
    }

    // ---- 5. replay all beats, keeping a snapshot after each ----
    if (scene.links || scene.traffic) {
      const pseudo = { _i: "-", do: "link", at: 0 };
      for (const l of arr(scene.links)) apply(S, Object.assign({}, pseudo, l, { do: "link" }));
      for (const l of arr(scene.traffic)) apply(S, Object.assign({}, pseudo, l, { do: "traffic" }));
    }
    const snaps = [clone(S)], fxs = [{}];
    for (const b of beats) { fx = {}; apply(S, b); fxs.push(fx); snaps.push(clone(S)); }
    fx = null;

    // ---- 6. scene-wide sizes, so the layout never jumps ----
    const stats = { poolMax: {}, slots: {}, pendingMax: 0, usesPending: false, pools: [], sides: { left: [], right: [], top: [], bottom: [] } };
    const poolsEver = new Set(), compsEver = new Set();
    for (const s of snaps) {
      for (const p of s.pools) {
        poolsEver.add(p);
        stats.poolMax[p] = Math.max(stats.poolMax[p] || 0, (s.poolNodes[p] || []).length);
        for (const n of s.poolNodes[p] || []) stats.slots[p] = Math.max(stats.slots[p] || 0, (s.nodePods[n] || []).length);
      }
      stats.pendingMax = Math.max(stats.pendingMax, s.pending.length);
      if (s.tray) stats.usesPending = true;
      for (const id in s.shown) if (defs[id] && defs[id].type === "comp") compsEver.add(id);
    }
    for (const p of poolsEver) {
      const declared = num(defs[p].capacity) != null ? num(defs[p].capacity) : num(scene.podsPerNode);
      stats.slots[p] = Math.max(stats.slots[p] || 0, declared || 0, 1);
    }
    stats.pools = order.filter((id) => poolsEver.has(id));
    for (const id of order) if (compsEver.has(id)) stats.sides[defs[id].place].push(id);
    if (stats.usesPending) {
      const pc = scene.pending && typeof scene.pending === "object" ? scene.pending : {};
      const side = pc.place === "right" ? "right" : "left";
      if (pc.place != null && pc.place !== "left" && pc.place !== "right") err(`pending.place must be "left" or "right".`);
      const list = stats.sides[side];
      const at = num(pc.order);
      list.splice(at == null ? list.length : Math.max(0, Math.min(list.length, Math.round(at))), 0, "pending");
    }

    // ---- 7. layout ----
    const HEAD = 92; // pool header height above the node grid
    function gridFor(pool, pw, maxH) {
      const n = Math.max(1, stats.poolMax[pool] || 1);
      const aw = pw - 36, ah = maxH - HEAD - 18, g = 18;
      // Nodes are only as tall as their pod slots need; near-ties go to more columns.
      const slotsN = stats.slots[pool];
      const sCols = slotsN <= 2 ? slotsN : slotsN <= 4 ? 2 : slotsN <= 9 ? 3 : 4;
      const contentH = 48 + 8 + Math.ceil(slotsN / sCols) * 46 + 20;
      let best = null;
      for (let c = 1; c <= n; c++) {
        const rows = Math.ceil(n / c);
        const cw = (aw - g * (c - 1)) / c, ch = (ah - g * (rows - 1)) / rows;
        if (cw <= 0 || ch <= 0) continue;
        const nh = Math.min(ch, contentH, 250), nw = Math.min(cw, 460);
        const score = Math.min(nw / 2, nh);
        if (!best || score >= best.score * 0.88) best = { c, rows, nw, nh, score };
      }
      if (!best) best = { c: 1, rows: n, nw: Math.max(40, aw), nh: Math.max(40, ah / n) };
      const nw = Math.max(40, best.nw), nh = Math.max(40, best.nh);
      const gridW = best.c * nw + (best.c - 1) * g, gridH = best.rows * nh + (best.rows - 1) * g;
      return { c: best.c, nw, nh, g, gridW, gridH, poolH: HEAD + gridH + 24 };
    }

    function layout(s) {
      const r = {};
      let x0 = 72, x1 = W - 72, y0 = 200, y1 = 902;
      const sd = stats.sides;
      const COL = 250, GAP = 60;
      if (sd.top.length) { row(sd.top, x0, y0, x1 - x0, 130); y0 += 162; }
      if (sd.bottom.length) { row(sd.bottom, x0, y1 - 130, x1 - x0, 130); y1 -= 162; }
      if (sd.left.length) { column(sd.left, x0, y0, COL, y1 - y0); x0 += COL + GAP; }
      if (sd.right.length) { column(sd.right, x1 - COL, y0, COL, y1 - y0); x1 -= COL + GAP; }

      function isShown(id) { return id === "pending" ? s.tray : !!s.shown[id]; }
      function row(ids, x, y, w, h) {
        const cw = Math.min(COL, (w - 40 * (ids.length - 1)) / ids.length);
        const gap = ids.length > 1 ? Math.min(160, (w - cw * ids.length) / (ids.length - 1)) : 0;
        let xx = x + (w - (cw * ids.length + gap * (ids.length - 1))) / 2;
        for (const id of ids) { if (isShown(id)) r[id] = R(xx, y, cw, h); xx += cw + gap; }
      }
      function column(ids, x, y, w, h) {
        const trayH = 64 + Math.ceil(Math.max(1, stats.pendingMax) / 2) * 42;
        const hs = ids.map((id) => (id === "pending" ? trayH : 150));
        const gap = 36;
        const sum = hs.reduce((a, b) => a + b, 0);
        const k = sum + gap * (ids.length - 1) > h ? Math.max(0.3, (h - gap * (ids.length - 1)) / sum) : 1;
        const total = sum * k + gap * (ids.length - 1);
        let yy = y + Math.max(0, (h - total) / 2);
        ids.forEach((id, i) => { if (isShown(id)) r[id] = R(x, yy, w, hs[i] * k); yy += hs[i] * k + gap; });
      }

      // The cluster and its pools shrink to fit the nodes and sit centred in
      // the space left over, so every pool shares one height and rows line up.
      const head = hasCluster ? 58 : 0, foot = hasCluster ? 24 : 0, pad = hasCluster ? 24 : 0;
      const pools = stats.pools, gap = 26;
      const weights = pools.map((p) => Math.max(1.6, stats.poolMax[p] || 1));
      const wsum = weights.reduce((a, b) => a + b, 0) || 1;
      const innerW = x1 - x0 - pad * 2 - gap * Math.max(0, pools.length - 1);
      const maxPH = y1 - y0 - head - foot;
      const widths = pools.map((p, i) => (innerW * weights[i]) / wsum);
      const grids = pools.map((p, i) => gridFor(p, widths[i], maxPH));
      const PH = Math.min(maxPH, Math.max(240, ...grids.map((g) => g.poolH)));
      const CH = PH + head + foot;
      const C = R(x0, y0 + (y1 - y0 - CH) / 2, x1 - x0, CH);
      if (hasCluster && s.cluster) r.cluster = C;
      let x = C.x + pad;
      pools.forEach((p, i) => {
        const pr = R(x, C.y + head, widths[i], PH), gd = grids[i];
        x += widths[i] + gap;
        if (!s.shown[p]) return;
        r[p] = pr;
        const gx = pr.x + 18 + (pr.w - 36 - gd.gridW) / 2, gy = pr.y + HEAD;
        (s.poolNodes[p] || []).forEach((id, j) => {
          const nr = R(gx + (j % gd.c) * (gd.nw + gd.g), gy + Math.floor(j / gd.c) * (gd.nh + gd.g), gd.nw, gd.nh);
          r[id] = nr;
          const slots = podSlots(nr, stats.slots[p]);
          (s.nodePods[id] || []).forEach((pid, k) => { r[pid] = slots[Math.min(k, slots.length - 1)]; });
        });
      });
      if (r.pending) s.pending.forEach((pid, k) => { r[pid] = traySlot(r.pending, k); });
      return r;
    }

    // ---- 8. turn snapshots into tracks ----
    snaps.forEach((s) => { s.cluster = clusterShown; });
    const rects = snaps.map(layout);

    function camRect(rs, ids, zoom) {
      const present = (ids || []).filter((id) => rs[id]);
      if (!present.length) return R(0, 0, W, H);
      const x0 = Math.min(...present.map((id) => rs[id].x)), y0 = Math.min(...present.map((id) => rs[id].y));
      const x1 = Math.max(...present.map((id) => rs[id].x + rs[id].w)), y1 = Math.max(...present.map((id) => rs[id].y + rs[id].h));
      const r = R(x0, y0, x1 - x0, y1 - y0), pad = 70;
      let w = Math.max(r.w + pad * 2, ((r.h + pad * 2) * (H / 700)) * (W / H));
      if (zoom) w = W / zoom;
      w = Math.min(W, Math.max(W / 2.4, w));
      const h = (w * H) / W, c = center(r);
      return R(c.x - w / 2, c.y - h / 2, w, h);
    }

    const el = Object.create(null);
    const track = (id) => el[id] || (el[id] = { id, type: id === "cluster" ? "cluster" : id === "pending" ? "tray" : defs[id].type, pres: [], geo0: null, kf: [], attr: {} });
    for (const id of order) {
      const e = track(id);
      for (const k in snaps[0].attrs[id]) e.attr[k] = [{ t: -1e9, v: snaps[0].attrs[id][k] }];
    }
    for (const id in rects[0]) {
      const e = track(id);
      e.pres.push({ in: introAt[id] != null ? introAt[id] : 0.3, out: Infinity });
      e.geo0 = rects[0][id];
    }

    const tl = {
      version: VERSION, theme, W, H,
      fps: num(scene.fps) || 30,
      title: scene.title != null ? String(scene.title) : "",
      subtitle: scene.subtitle != null ? String(scene.subtitle) : "",
      kicker: scene.kicker != null ? String(scene.kicker) : "",
      cluster: hasCluster ? { label: scene.cluster.label != null ? String(scene.cluster.label) : "", sub: scene.cluster.sub != null ? String(scene.cluster.sub) : "" } : null,
      el, order, defs, podColor, stats,
      links: [], traffic: [], stamps: [], notes: [], cam: [], captions: [], steps: [], beats: [],
      errors,
    };

    // Links and traffic that exist from the start fade in after the intro.
    const openIv = (list, key) => { for (let i = list.length - 1; i >= 0; i--) if (list[i].key === key && list[i].out === Infinity) return list[i]; return null; };
    function diffMap(a, b, list, t0) {
      for (const k in a) if (!b[k] || JSON.stringify(a[k]) !== JSON.stringify(b[k])) { const iv = openIv(list, k); if (iv) iv.out = t0; }
      for (const k in b) if (!a[k] || JSON.stringify(a[k]) !== JSON.stringify(b[k])) list.push(Object.assign({ key: k, in: t0, out: Infinity }, b[k]));
    }
    diffMap({}, snaps[0].links, tl.links, introEnd - 0.4);
    diffMap({}, snaps[0].traffic, tl.traffic, introEnd - 0.4);

    const stepTimes = beats.filter((b) => b.caption).map((b) => b.at);
    let lastCam = R(0, 0, W, H);
    beats.forEach((b, j) => {
      const k = j + 1, t0 = b.at, d = fxs[k];
      const prev = rects[k - 1], cur = rects[k], sp = snaps[k - 1], sc = snaps[k];
      for (const id in cur) {
        const e = track(id), tt = t0 + (d[id] || 0);
        if (!(id in prev)) {
          e.pres.push({ in: tt, out: Infinity });
          if (!e.geo0) e.geo0 = cur[id]; else e.kf.push({ t: tt, dur: 0, to: cur[id] });
        } else if (!same(prev[id], cur[id])) {
          const arc = e.type === "pod" && sp.attrs[id].parent !== sc.attrs[id].parent;
          e.kf.push({ t: tt, dur: arc ? T.fly : T.move, to: cur[id], arc });
        }
      }
      for (const id in prev) if (!(id in cur)) {
        const e = track(id), p = e.pres[e.pres.length - 1];
        if (p && p.out === Infinity) p.out = t0 + (d[id] || 0);
      }
      for (const id of order) for (const key in sc.attrs[id]) {
        if (sc.attrs[id][key] !== sp.attrs[id][key]) el[id].attr[key].push({ t: t0 + (d[id] || 0), v: sc.attrs[id][key] });
      }
      diffMap(sp.links, sc.links, tl.links, t0);
      diffMap(sp.traffic, sc.traffic, tl.traffic, t0);
      const camTo = camRect(cur, sc.focus, sc.zoom);
      if (!same(camTo, lastCam)) { tl.cam.push({ t: t0, dur: T.cam, to: camTo }); lastCam = camTo; }
      const nextStep = stepTimes.find((x) => x > t0 + 0.01);
      const ids = targetsOf(b);
      const stampText = b.do === "stamp" ? b.text : typeof b.stamp === "string" ? b.stamp : null;
      if (stampText) {
        const target = b.do === "stamp" && b.target != null ? String(b.target) : null;
        tl.stamps.push({ t: t0 + (num(b.delay) || 0), text: String(stampText), target: target && (cur[target] || target === "pending") ? target : null, tone: TONES[b.tone] ? b.tone : "gold", dur: num(b.for) || 2.4 });
      }
      const noteText = b.do === "note" ? b.text : typeof b.note === "string" ? b.note : null;
      const noteOn = b.do === "note" ? ids[0] : b.noteOn != null ? String(b.noteOn) : ids[0];
      if (noteText && noteOn && (defs[noteOn] || noteOn === "pending" || noteOn === "cluster")) {
        for (const n of tl.notes) if (n.target === noteOn && n.out > t0) n.out = t0;
        const out = num(b.for) != null && b.do === "note" ? t0 + num(b.for) : b.keep ? Infinity : Math.max(t0 + 2.5, (nextStep != null ? nextStep : t0 + 3) + 0.2);
        tl.notes.push({ t: t0 + 0.15, out, target: noteOn, text: String(noteText) });
      }
      if (b.caption) tl.captions.push({ t: t0, text: String(b.caption) });
      tl.beats.push({ at: t0, do: b.do, caption: b.caption ? String(b.caption) : "" });
    });

    // Resolve keyframe start points in time order.
    function finishTrack(kfs, base) {
      kfs.sort((a, b) => a.t - b.t);
      let prev = null;
      for (const k of kfs) {
        k.from = prev ? interpKf(prev, k.t).r : base;
        if (k.arc) {
          const a = center(k.from), c = center(k.to);
          k.lift = Math.min(220, 70 + Math.hypot(c.x - a.x, c.y - a.y) * 0.22);
        }
        prev = k;
      }
    }
    for (const id in el) if (el[id].geo0) finishTrack(el[id].kf, el[id].geo0);
    finishTrack(tl.cam, R(0, 0, W, H));

    tl.steps = tl.captions.map((c, i) => ({ t: c.t, text: c.text, n: i + 1 }));
    const lastAt = beats.length ? beats[beats.length - 1].at : introEnd;
    tl.duration = num(scene.duration) || lastAt + 3.5;
    tl.introEnd = introEnd;
    return tl;
  }

  // =====================================================================
  // evaluation helpers
  // =====================================================================
  function interpKf(k, t) {
    if (k.dur <= 0 || t >= k.t + k.dur) return { r: k.to, done: t - (k.t + k.dur), k };
    const e = easeInOut((t - k.t) / k.dur);
    const r = lerpRect(k.from, k.to, e);
    if (k.arc) r.y -= Math.sin(Math.PI * e) * k.lift;
    return { r, fly: k.arc ? e : null, k };
  }
  function geoAt(e, t) {
    for (let i = e.kf.length - 1; i >= 0; i--) if (e.kf[i].t <= t) return interpKf(e.kf[i], t);
    return { r: e.geo0, k: null };
  }
  function attrAt(e, key, t) {
    const a = e.attr[key];
    if (!a) return { v: undefined, since: -1e9, prev: undefined };
    for (let i = a.length - 1; i >= 0; i--) if (a[i].t <= t) return { v: a[i].v, since: a[i].t, prev: i > 0 ? a[i - 1].v : undefined, prevSince: i > 0 ? a[i - 1].t : -1e9 };
    return { v: a[0].v, since: -1e9, prev: undefined };
  }
  function presence(e, t, soft) {
    for (let i = e.pres.length - 1; i >= 0; i--) {
      const p = e.pres[i];
      if (t < p.in) continue;
      if (t >= p.out + T.out) return null;
      if (t >= p.out) { const q = clamp01((t - p.out) / T.out); return { s: 1 - 0.3 * easeIn(q), o: 1 - q }; }
      const dt = t - p.in;
      if (soft) return { s: 0.94 + 0.06 * easeOut(dt / 0.5), o: easeOut(dt / 0.4) };
      return { s: spring(dt), o: clamp01(dt / 0.12) };
    }
    return null;
  }
  function meterAt(e, t) {
    const a = attrAt(e, "meter", t);
    if (a.v == null) return null;
    const from = a.prev == null ? 0 : a.prev;
    return lerp(from, a.v, easeOut((t - a.since) / 0.8));
  }
  function camAt(tl, t) {
    for (let i = tl.cam.length - 1; i >= 0; i--) if (tl.cam[i].t <= t) return interpKf(tl.cam[i], t).r;
    return R(0, 0, W, H);
  }

  // =====================================================================
  // render
  // =====================================================================
  function render(tl, t, opts) {
    opts = opts || {};
    const P = THEMES[tl.theme] || THEMES.charcoal;
    const pre = opts.idPrefix || "im";
    const o = [];
    o.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}" text-rendering="geometricPrecision">`);
    o.push(`<defs>`
      + `<radialGradient id="${pre}-bg" cx="50%" cy="42%" r="75%"><stop offset="0" stop-color="${P.bgInner}"/><stop offset="0.62" stop-color="${P.bg}"/><stop offset="1" stop-color="${P.bgEdge}"/></radialGradient>`
      + `<pattern id="${pre}-grid" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0H0V48" fill="none" stroke="${P.hair}" stroke-width="1"/></pattern>`
      + `<pattern id="${pre}-hatch" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="14" stroke="${P.gold}" stroke-opacity="0.32" stroke-width="5"/></pattern>`
      + `<filter id="${pre}-glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`
      + `<linearGradient id="${pre}-scrim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.bg}" stop-opacity="0.97"/><stop offset="0.72" stop-color="${P.bg}" stop-opacity="0.9"/><stop offset="1" stop-color="${P.bg}" stop-opacity="0"/></linearGradient>`
      + `</defs>`);
    o.push(`<rect width="${W}" height="${H}" fill="url(#${pre}-bg)"/><rect width="${W}" height="${H}" fill="url(#${pre}-grid)"/>`);

    const cam = camAt(tl, t);
    const breathe = 1 + 0.018 * clamp01(t / Math.max(1, tl.duration));
    const sc = (W / cam.w) * breathe;
    const ccx = cam.x + cam.w / 2, ccy = cam.y + cam.h / 2;
    o.push(`<g transform="translate(${W / 2} ${H / 2}) scale(${f3(sc)}) translate(${f(-ccx)} ${f(-ccy)})">`);

    const ids = (type) => tl.order.filter((id) => tl.el[id] && tl.el[id].type === type);
    const ctx = { tl, P, t, pre };

    if (tl.el.cluster) o.push(drawCluster(ctx, tl.el.cluster));
    for (const id of ids("pool")) o.push(drawPool(ctx, tl.el[id]));
    o.push(drawLinks(ctx));
    o.push(drawTraffic(ctx));
    if (tl.el.pending) o.push(drawTray(ctx, tl.el.pending));
    for (const id of ids("comp")) o.push(drawComp(ctx, tl.el[id]));
    for (const id of ids("node")) o.push(drawNode(ctx, tl.el[id]));
    const pods = ids("pod");
    const flying = [];
    for (const id of pods) { const g = tl.el[id].geo0 && geoAt(tl.el[id], t); if (g && g.fly != null) flying.push(id); else o.push(drawPod(ctx, tl.el[id])); }
    for (const id of flying) o.push(drawTrail(ctx, tl.el[id]));
    for (const id of flying) o.push(drawPod(ctx, tl.el[id]));
    o.push(drawNotes(ctx));
    o.push(drawStamps(ctx, true));
    o.push(`</g>`);

    // HUD (screen space)
    const zoom = W / cam.w;
    if (zoom > 1.03) o.push(`<rect width="${W}" height="262" fill="url(#${pre}-scrim)" opacity="${f3(clamp01((zoom - 1) * 3))}"/>`);
    o.push(drawHud(ctx));
    o.push(drawStamps(ctx, false));
    o.push(drawCaption(ctx));
    o.push(`</svg>`);
    return o.join("");
  }

  function txt(x, y, s, size, fill, opt) {
    opt = opt || {};
    return `<text x="${f(x)}" y="${f(y)}" font-size="${f(size)}" font-weight="${opt.weight || 600}" fill="${fill}"`
      + (opt.anchor ? ` text-anchor="${opt.anchor}"` : "")
      + (opt.mono ? ` font-family="${MONO}"` : "")
      + (opt.ls ? ` letter-spacing="${opt.ls}"` : "")
      + (opt.opacity != null ? ` opacity="${f3(opt.opacity)}"` : "")
      + `>${esc(s)}</text>`;
  }
  const around = (r, v, dx) => {
    const cx = r.x + r.w / 2 + (dx || 0), cy = r.y + r.h / 2;
    return `transform="translate(${f(cx)} ${f(cy)}) scale(${f3(v.s)}) translate(${f(-r.x - r.w / 2)} ${f(-cy)})"`;
  };
  function badgeAt(P, xRight, yMid, label, st) {
    if (!label) return "";
    const size = 14, w = textW(label, size, 0.5) + 24, h = 26;
    const tn = st === "alert" ? P.red : st === "ok" ? P.green : st === "neutral" || st === "dim" ? P.soft : P.gold;
    const bg = st === "alert" ? P.redSoft : st === "ok" ? P.greenSoft : st === "neutral" || st === "dim" ? P.card : P.goldSoft;
    return `<rect x="${f(xRight - w)}" y="${f(yMid - h / 2)}" width="${f(w)}" height="${h}" rx="13" fill="${P.card}"/>`
      + `<rect x="${f(xRight - w)}" y="${f(yMid - h / 2)}" width="${f(w)}" height="${h}" rx="13" fill="${bg}" stroke="${tn}" stroke-width="2"/>`
      + txt(xRight - w / 2, yMid + 5, label, size, tn, { weight: 750, anchor: "middle", ls: 0.5 });
  }
  function meterBar(P, x, y, w, h, v) {
    const c = v < 0.7 ? P.green : v < 0.86 ? P.gold : P.red;
    return `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${h}" rx="${h / 2}" fill="${P.faint}"/>`
      + `<rect x="${f(x)}" y="${f(y)}" width="${f(Math.max(h, w * clamp01(v)))}" height="${h}" rx="${h / 2}" fill="${c}"/>`;
  }
  const meterColor = (P, v) => (v < 0.7 ? P.green : v < 0.86 ? P.gold : P.red);
  // Morph between an old and new label for 0.45 s after a change.
  function morphText(a, t, draw) {
    const p = clamp01((t - a.since) / 0.45);
    if (p >= 1 || a.prev == null || a.prev === a.v) return draw(a.v, 1, 0);
    const e = easeOut(p);
    return draw(a.prev, 1 - e, -14 * e) + draw(a.v, e, 14 * (1 - e));
  }

  function drawCluster(ctx, e) {
    const { P, t, tl } = ctx;
    const v = presence(e, t, true);
    if (!v) return "";
    const r = geoAt(e, t).r;
    let o = `<g opacity="${f3(v.o)}" ${around(r, v)}>`;
    o += `<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" rx="28" fill="none" stroke="${P.faint}" stroke-width="2" stroke-dasharray="10 10"/>`;
    let x = r.x + 28;
    o += txt(x, r.y + 38, "CLUSTER", 15, P.gold, { weight: 800, ls: 3 });
    x += textW("CLUSTER", 15, 3) + 14;
    if (tl.cluster.label) { o += txt(x, r.y + 38, tl.cluster.label, 22, P.ink, { weight: 800 }); x += textW(tl.cluster.label, 22) + 14; }
    if (tl.cluster.sub) o += txt(x, r.y + 38, tl.cluster.sub, 17, P.soft, { weight: 500 });
    return o + `</g>`;
  }

  function drawPool(ctx, e) {
    const { P, t, tl } = ctx;
    const v = presence(e, t, true);
    if (!v) return "";
    const r = geoAt(e, t).r, d = tl.defs[e.id];
    const st = attrAt(e, "state", t).v;
    const alert = st === "alert";
    let o = `<g opacity="${f3(v.o * (st === "dim" ? 0.5 : 1))}" ${around(r, v)}>`;
    const stroke = alert ? P.red : st === "ok" ? P.green : st === "warn" || st === "active" ? P.gold : P.faint;
    o += `<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" rx="22" fill="${alert ? P.redSoft : P.pool}" stroke="${stroke}" stroke-width="2"${alert ? ' stroke-dasharray="12 8"' : ""}/>`;
    const meter = meterAt(e, t);
    const mw = meter != null ? Math.min(200, r.w * 0.32) : 0;
    const tag = d.tag != null ? String(d.tag) : d.kind === "gpu" ? "GPU" : d.kind === "spot" ? "SPOT" : d.kind === "tpu" ? "TPU" : "";
    const tagW = tag ? textW(tag, 13, 1.5) + 18 : 0;
    const labelW = r.w - 44 - (mw ? mw + 24 : 0) - (tag ? tagW + 12 : 0);
    const la = attrAt(e, "label", t);
    o += morphText(la, t, (s, op, dy) => { const size = fit(s, 24, labelW); return txt(r.x + 22, r.y + 40 + dy, s, size, P.ink, { weight: 800, opacity: op }); });
    if (tag) {
      const lw = Math.min(labelW, textW(la.v, fit(la.v, 24, labelW)));
      o += `<rect x="${f(r.x + 22 + lw + 12)}" y="${f(r.y + 22)}" width="${f(tagW)}" height="24" rx="6" fill="${P.goldSoft}" stroke="${P.gold}" stroke-width="1.5"/>`
        + txt(r.x + 22 + lw + 12 + tagW / 2, r.y + 39, tag, 13, P.gold, { weight: 800, anchor: "middle", ls: 1.5 });
    }
    const sa = attrAt(e, "sub", t);
    o += morphText(sa, t, (s, op, dy) => txt(r.x + 22, r.y + 64 + dy, s, fit(s, 16, r.w - 44 - (mw ? mw + 24 : 0)), P.soft, { weight: 500, opacity: op }));
    if (meter != null) {
      const ml = attrAt(e, "meterLabel", t).v || `${Math.round(meter * 100)}%`;
      o += meterBar(P, r.x + r.w - 22 - mw, r.y + 52, mw, 10, meter);
      o += txt(r.x + r.w - 22, r.y + 40, ml, fit(ml, 16, mw), meterColor(P, meter), { weight: 750, anchor: "end" });
    }
    const badge = attrAt(e, "badge", t).v;
    if (badge) o += badgeAt(P, r.x + r.w - 22, r.y, badge, st);
    return o + `</g>`;
  }

  function drawTray(ctx, e) {
    const { P, t, tl } = ctx;
    const v = presence(e, t, true);
    if (!v) return "";
    const r = geoAt(e, t).r;
    let n = 0;
    for (const id of tl.order) {
      const p = tl.el[id];
      if (p && p.type === "pod" && attrAt(p, "parent", t).v === "pending" && presence(p, t)) n++;
    }
    const busy = n > 0;
    let o = `<g opacity="${f3(v.o)}" ${around(r, v)}>`;
    o += `<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" rx="18" fill="${busy ? P.goldSoft : P.pool}" stroke="${busy ? P.gold : P.green}" stroke-width="2" stroke-dasharray="8 7"/>`;
    o += `<g transform="translate(${f(r.x + 32)} ${f(r.y + 30)}) scale(0.36)">${glyph("funnel", P, t, busy ? "warn" : "ok")}</g>`;
    o += txt(r.x + 58, r.y + 37, "Pending", 20, P.ink, { weight: 800 });
    o += badgeAt(P, r.x + r.w - 14, r.y + 30, String(n), busy ? "warn" : "ok");
    return o + `</g>`;
  }

  function drawComp(ctx, e) {
    const { P, t, tl } = ctx;
    const v = presence(e, t);
    if (!v) return "";
    const r = geoAt(e, t).r, d = tl.defs[e.id];
    const st = attrAt(e, "state", t);
    const tn = tone(P, st.v);
    const shake = st.v === "alert" && t - st.since < 0.6 ? Math.sin((t - st.since) * 55) * 6 * (1 - (t - st.since) / 0.6) : 0;
    let o = `<g opacity="${f3(v.o * (st.v === "dim" ? 0.45 : 1))}" ${around(r, v, shake)}>`;
    o += `<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" rx="18" fill="${P.card}" stroke="${st.v === "neutral" ? P.faint : tn.stroke}" stroke-width="2"/>`;
    if (tn.fill) o += `<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" rx="18" fill="${tn.fill}"/>`;
    const gs = Math.min(0.85, (r.h / 150) * 0.85);
    o += `<g transform="translate(${f(r.x + r.w / 2)} ${f(r.y + r.h * 0.38)}) scale(${f3(gs)})">${glyph(d.glyph, P, t, st.v)}</g>`;
    const la = attrAt(e, "label", t), sa = attrAt(e, "sub", t);
    o += morphText(la, t, (s, op, dy) => txt(r.x + r.w / 2, r.y + r.h * 0.79 + dy, s, fit(s, 21, r.w - 24), P.ink, { weight: 800, anchor: "middle", opacity: op }));
    o += morphText(sa, t, (s, op, dy) => txt(r.x + r.w / 2, r.y + r.h * 0.79 + 22 + dy, s, fit(s, 15, r.w - 24), P.soft, { weight: 500, anchor: "middle", opacity: op }));
    const meter = meterAt(e, t);
    if (meter != null) o += meterBar(P, r.x + 18, r.y + r.h - 12, r.w - 36, 5, meter);
    const badge = attrAt(e, "badge", t).v;
    if (badge) o += badgeAt(P, r.x + r.w - 12, r.y, badge, st.v);
    o += flash(P, r, st, t, 18);
    return o + `</g>`;
  }

  // A ring that expands once when an element changes state.
  function flash(P, r, st, t, rx) {
    const dt = t - st.since;
    if (dt < 0 || dt > 0.55 || st.prev == null || st.prev === st.v || st.v === "neutral" || st.v === "dim") return "";
    const q = dt / 0.55, pad = 4 + 18 * easeOut(q);
    return `<rect x="${f(r.x - pad)}" y="${f(r.y - pad)}" width="${f(r.w + pad * 2)}" height="${f(r.h + pad * 2)}" rx="${rx + pad}" fill="none" stroke="${tone(P, st.v).stroke}" stroke-width="3" opacity="${f3(1 - q)}"/>`;
  }

  function drawNode(ctx, e) {
    const { P, t, tl } = ctx;
    const v = presence(e, t);
    if (!v) return "";
    const r = geoAt(e, t).r, d = tl.defs[e.id], pool = tl.defs[d.pool];
    const st = attrAt(e, "state", t), cord = attrAt(e, "cordoned", t).v;
    const tn = tone(P, st.v);
    const shake = st.v === "alert" && t - st.since < 0.6 ? Math.sin((t - st.since) * 55) * 7 * (1 - (t - st.since) / 0.6) : 0;
    let o = `<g opacity="${f3(v.o * (st.v === "dim" ? 0.42 : 1))}" ${around(r, v, shake)}>`;
    const stroke = st.v === "neutral" ? (cord ? P.gold : P.line) : tn.stroke;
    o += `<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" rx="14" fill="${P.card}" stroke="${stroke}" stroke-width="2.5"${cord ? ' stroke-dasharray="9 7"' : ""}/>`;
    if (tn.fill) o += `<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" rx="14" fill="${tn.fill}"/>`;
    if (cord) o += `<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" rx="14" fill="url(#${ctx.pre}-hatch)"/>`;
    const hh = nodeHeader(r);
    const kind = KIND[d.kind] || (pool.kind === "gpu" || pool.kind === "tpu" ? "chip" : "server");
    o += `<g transform="translate(${f(r.x + hh * 0.62)} ${f(r.y + hh / 2 + 1)}) scale(${f3(hh / 125)})">${glyph(kind, P, t + (tl.order.indexOf(e.id) * 0.37), st.v)}</g>`;
    const sa = attrAt(e, "sub", t);
    const subSize = Math.min(15, hh * 0.34);
    const subW = sa.v ? textW(sa.v, subSize) * 1.08 + 8 : 0;
    o += morphText(sa, t, (s, op, dy) => txt(r.x + r.w - 14, r.y + hh / 2 + subSize * 0.36 + dy * 0.6, s, subSize, st.v === "ok" ? P.green : P.soft, { weight: 600, anchor: "end", mono: true, opacity: op }));
    const lx = r.x + hh * 1.2, lw = Math.max(20, r.w - hh * 1.2 - subW - 14);
    const la = attrAt(e, "label", t);
    o += morphText(la, t, (s, op, dy) => { const size = fit(s, Math.min(20, hh * 0.46), lw); return txt(lx, r.y + hh / 2 + size * 0.36 + dy * 0.6, s, size, P.ink, { weight: 750, opacity: op }); });
    o += `<line x1="${f(r.x + 10)}" y1="${f(r.y + hh)}" x2="${f(r.x + r.w - 10)}" y2="${f(r.y + hh)}" stroke="${P.faint}" stroke-width="1.5"/>`;
    for (const s of podSlots(r, tl.stats.slots[d.pool])) {
      o += `<rect x="${f(s.x)}" y="${f(s.y)}" width="${f(s.w)}" height="${f(s.h)}" rx="${f(s.h / 2)}" fill="none" stroke="${P.faint}" stroke-width="1.5" stroke-dasharray="5 6"/>`;
    }
    const meter = meterAt(e, t);
    if (meter != null) o += meterBar(P, r.x + 12, r.y + r.h - 9, r.w - 24, 4, meter);
    const badge = attrAt(e, "badge", t).v;
    if (badge) o += badgeAt(P, r.x + r.w - 10, r.y, badge, cord && st.v === "neutral" ? "warn" : st.v);
    o += flash(P, r, st, t, 14);
    return o + `</g>`;
  }

  function drawPod(ctx, e) {
    const { P, t, tl } = ctx;
    if (!e.geo0) return "";
    const v = presence(e, t);
    if (!v) return "";
    const g = geoAt(e, t), r = g.r;
    const st = attrAt(e, "state", t).v;
    const color = tl.podColor[e.id];
    const alert = st === "alert";
    let o = `<g opacity="${f3(v.o * (st === "dim" ? 0.4 : 1))}" ${around(r, v)}>`;
    if (g.fly != null) o = o.replace("<g ", `<g filter="url(#${ctx.pre}-glow)" `);
    o += `<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" rx="${f(r.h / 2)}" fill="${alert ? P.card : color}"${alert ? ` stroke="${P.red}" stroke-width="2.5"` : ""}/>`;
    if (alert) o += `<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" rx="${f(r.h / 2)}" fill="${P.redSoft}"/>`;
    if (st === "ok" || st === "warn" || st === "active") o += `<rect x="${f(r.x - 3)}" y="${f(r.y - 3)}" width="${f(r.w + 6)}" height="${f(r.h + 6)}" rx="${f(r.h / 2 + 3)}" fill="none" stroke="${tone(P, st).stroke}" stroke-width="2.5"/>`;
    const label = attrAt(e, "label", t).v;
    const size = fit(label, Math.min(16, r.h * 0.5), r.w - 16);
    o += txt(r.x + r.w / 2, r.y + r.h / 2 + size * 0.36, label, size, alert ? P.red : P.podInk, { weight: 750, anchor: "middle" });
    if (g.k && g.k.arc && g.done != null && g.done < 0.45) {
      const q = g.done / 0.45, pad = 3 + 12 * easeOut(q);
      o += `<rect x="${f(r.x - pad)}" y="${f(r.y - pad)}" width="${f(r.w + pad * 2)}" height="${f(r.h + pad * 2)}" rx="${f(r.h / 2 + pad)}" fill="none" stroke="${P.green}" stroke-width="2.5" opacity="${f3(1 - q)}"/>`;
    }
    return o + `</g>`;
  }

  function drawTrail(ctx, e) {
    const { P, t } = ctx;
    const g = geoAt(e, t);
    if (g.fly == null) return "";
    const k = g.k, a = center(k.from), b = center(k.to);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - 2 * k.lift;
    return `<path d="M ${f(a.x)} ${f(a.y)} Q ${f(mx)} ${f(my)} ${f(b.x)} ${f(b.y)}" fill="none" stroke="${P.ink}" stroke-opacity="${f3(0.28 * Math.sin(Math.PI * g.fly))}" stroke-width="2.5" stroke-dasharray="8 8"/>`;
  }

  function elRect(ctx, id) {
    const e = ctx.tl.el[id];
    if (!e || !e.geo0) return null;
    const v = presence(e, ctx.t, e.type === "pool" || e.type === "cluster" || e.type === "tray");
    if (!v) return null;
    return { r: geoAt(e, ctx.t).r, o: v.o };
  }

  function pillLabel(P, x, y, s) {
    const size = 15, w = textW(s, size) + 22;
    return `<rect x="${f(x - w / 2)}" y="${f(y - 14)}" width="${f(w)}" height="28" rx="14" fill="${P.card}" stroke="${P.faint}" stroke-width="1.5"/>` + txt(x, y + 5, s, size, P.ink, { weight: 650, anchor: "middle" });
  }

  function drawLinks(ctx) {
    const { P, t, tl } = ctx;
    let o = "";
    for (const L of tl.links) {
      if (t < L.in || t > L.out + 0.3) continue;
      const A = elRect(ctx, L.from), B = elRect(ctx, L.to);
      if (!A || !B) continue;
      const p = easeOut((t - L.in) / T.draw);
      const fade = t > L.out ? 1 - (t - L.out) / 0.3 : 1;
      const a = edgePoint(A.r, center(B.r)), b = edgePoint(B.r, center(A.r));
      const ex = lerp(a.x, b.x, p), ey = lerp(a.y, b.y, p);
      const ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      o += `<g opacity="${f3(fade * Math.min(A.o, B.o))}">`;
      o += `<line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(ex)}" y2="${f(ey)}" stroke="${P.ink}" stroke-width="3.5" stroke-linecap="round"${L.dashed ? ' stroke-dasharray="10 9"' : ""}/>`;
      if (p > 0.8) o += `<g transform="translate(${f(ex)} ${f(ey)}) rotate(${f(ang)})"><path d="M -15 -9 L 2 0 L -15 9" fill="none" stroke="${P.ink}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></g>`;
      if (L.label && p > 0.9) o += pillLabel(P, (a.x + b.x) / 2, (a.y + b.y) / 2, L.label);
      o += `</g>`;
    }
    return o;
  }

  function drawTraffic(ctx) {
    const { P, t, tl } = ctx;
    let o = "";
    for (const F of tl.traffic) {
      if (t < F.in || t > F.out + 0.35) continue;
      const A = elRect(ctx, F.from);
      if (!A) continue;
      let targets = [];
      const toDef = tl.defs[F.to];
      if (toDef && toDef.type === "pool" && F.spread) {
        for (const id of tl.order) {
          const e = tl.el[id];
          if (!e || e.type !== "node" || tl.defs[id].pool !== F.to) continue;
          if (attrAt(e, "cordoned", t).v || attrAt(e, "state", t).v === "alert") continue;
          const R2 = elRect(ctx, id);
          if (R2 && R2.o > 0.5) targets.push(R2.r);
        }
      }
      if (!targets.length) { const B = elRect(ctx, F.to); if (B) targets = [B.r]; }
      if (!targets.length) continue;
      const fade = (t > F.out ? 1 - (t - F.out) / 0.35 : 1) * A.o;
      const draw = easeOut((t - F.in) / T.draw);
      const col = toneOf(P, F.tone);
      o += `<g opacity="${f3(fade)}">`;
      const paths = targets.map((r) => { const a = edgePoint(A.r, center(r)), b = edgePoint(r, center(A.r)); return { a, b }; });
      for (const { a, b } of paths) o += `<line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(lerp(a.x, b.x, draw))}" y2="${f(lerp(a.y, b.y, draw))}" stroke="${col}" stroke-opacity="0.35" stroke-width="2.5" stroke-dasharray="6 9"/>`;
      if (draw > 0.6) {
        const n = Math.max(F.rate, paths.length * 2);
        for (let i = 0; i < n; i++) {
          const { a, b } = paths[i % paths.length];
          const len = Math.hypot(b.x - a.x, b.y - a.y);
          // Short hops get fewer dots so they don't merge into a bar.
          const per = Math.max(1, Math.round(n / paths.length));
          if (Math.floor(i / paths.length) >= Math.max(1, Math.min(per, Math.floor(len / 45)))) continue;
          const q = ((t - F.in) / 1.5 + i / n) % 1;
          const op = Math.min(1, q * 6, (1 - q) * 6);
          o += `<circle cx="${f(lerp(a.x, b.x, q))}" cy="${f(lerp(a.y, b.y, q))}" r="6.5" fill="${col}" opacity="${f3(op)}" filter="url(#${ctx.pre}-glow)"/>`;
        }
      }
      if (F.label) { const { a, b } = paths[0]; o += pillLabel(P, lerp(a.x, b.x, 0.5), lerp(a.y, b.y, 0.5) - 26, F.label); }
      o += `</g>`;
    }
    return o;
  }

  function drawNotes(ctx) {
    const { P, t, tl } = ctx;
    let o = "";
    for (const N of tl.notes) {
      if (t < N.t || t > N.out + 0.25) continue;
      const A = elRect(ctx, N.target);
      if (!A) continue;
      const s = spring(t - N.t), fade = t > N.out ? 1 - (t - N.out) / 0.25 : 1;
      const size = 19, w = Math.min(560, textW(N.text, size) + 34), h = 44;
      const cx = A.r.x + A.r.w / 2;
      // Prefer the free space below the target, then above, else inside it.
      const below = A.r.y + A.r.h + 16 + h < 905;
      const above = !below && A.r.y - 16 - h > 190;
      const inside = !above && !below;
      const y = above ? A.r.y - 16 - h : below ? A.r.y + A.r.h + 16 : A.r.y + A.r.h - h - 16;
      const py = above ? y + h : y;
      o += `<g opacity="${f3(clamp01((t - N.t) / 0.12) * fade)}" transform="translate(${f(cx)} ${f(py)}) scale(${f3(s)}) translate(${f(-cx)} ${f(-py)})">`;
      o += `<rect x="${f(cx - w / 2)}" y="${f(y)}" width="${f(w)}" height="${h}" rx="12" fill="${P.calloutBg}"/>`;
      if (!inside) o += above ? `<path d="M ${f(cx - 9)} ${f(y + h - 1)} L ${f(cx)} ${f(y + h + 10)} L ${f(cx + 9)} ${f(y + h - 1)} Z" fill="${P.calloutBg}"/>` : `<path d="M ${f(cx - 9)} ${f(y + 1)} L ${f(cx)} ${f(y - 10)} L ${f(cx + 9)} ${f(y + 1)} Z" fill="${P.calloutBg}"/>`;
      o += txt(cx, y + h / 2 + 7, N.text, fit(N.text, size, w - 30), P.calloutInk, { weight: 700, anchor: "middle" });
      o += `</g>`;
    }
    return o;
  }

  function drawStamps(ctx, world) {
    const { P, t } = ctx;
    let o = "";
    for (const s of ctx.tl.stamps) {
      if (!!s.target !== world) continue;
      if (t < s.t || t > s.t + s.dur + 0.3) continue;
      let x = W / 2, y = 500, size = 46;
      if (world) { const A = elRect(ctx, s.target); if (!A) continue; x = A.r.x + A.r.w / 2; y = A.r.y + A.r.h / 2; size = 34; }
      const p = backOut((t - s.t) / 0.15);
      const scale = 1.65 - 0.65 * p;
      const op = Math.min(clamp01((t - s.t) / 0.05), t > s.t + s.dur ? 1 - (t - s.t - s.dur) / 0.3 : 1);
      const col = toneOf(P, s.tone), soft = toneSoft(P, s.tone);
      const w = textW(s.text, size, 2) + 60, h = size + 30;
      o += `<g transform="translate(${f(x)} ${f(y)}) rotate(-5) scale(${f3(scale)})" opacity="${f3(op)}">`;
      o += `<rect x="${f(-w / 2)}" y="${f(-h / 2)}" width="${f(w)}" height="${f(h)}" rx="10" fill="${P.bg}" fill-opacity="0.85"/>`;
      o += `<rect x="${f(-w / 2)}" y="${f(-h / 2)}" width="${f(w)}" height="${f(h)}" rx="10" fill="${soft}" stroke="${col}" stroke-width="4.5"/>`;
      o += `<rect x="${f(-w / 2 + 7)}" y="${f(-h / 2 + 7)}" width="${f(w - 14)}" height="${f(h - 14)}" rx="6" fill="none" stroke="${col}" stroke-width="1.8"/>`;
      o += txt(0, size * 0.36, s.text, size, col, { weight: 900, anchor: "middle", ls: 2 });
      o += `</g>`;
    }
    return o;
  }

  function drawHud(ctx) {
    const { P, t, tl } = ctx;
    const op = easeOut(t / 0.5);
    let o = `<g opacity="${f3(op)}">`;
    let y = 84;
    if (tl.kicker) { o += txt(72, y, tl.kicker.toUpperCase(), 16, P.gold, { weight: 800, ls: 4 }); y += 48; } else y = 104;
    if (tl.title) o += txt(72, y, tl.title, fit(tl.title, 44, 1250), P.ink, { weight: 800 });
    if (tl.subtitle) o += txt(72, y + 38, tl.subtitle, fit(tl.subtitle, 22, 1250), P.soft, { weight: 500 });
    const steps = tl.steps;
    if (steps.length) {
      let cur = 0;
      for (const s of steps) if (s.t <= t) cur = s.n;
      o += txt(W - 72, 84, `STEP ${String(cur).padStart(2, "0")} / ${String(steps.length).padStart(2, "0")}`, 16, P.soft, { weight: 800, anchor: "end", ls: 3, mono: true });
      if (steps.length <= 24) {
        const bw = 22, gap = 6, x0 = W - 72 - (steps.length * (bw + gap) - gap);
        steps.forEach((s, i) => {
          const c = s.n < cur ? P.ink : s.n === cur ? P.gold : P.faint;
          o += `<rect x="${f(x0 + i * (bw + gap))}" y="100" width="${bw}" height="5" rx="2.5" fill="${c}"/>`;
        });
      }
    }
    return o + `</g>`;
  }

  function wrap(text, size, maxW) {
    const tokens = String(text).match(/[\u2e80-\uffff]|[^\s\u2e80-\uffff]+|\s+/g) || [];
    const lines = [];
    let line = "", w = 0;
    for (const tok of tokens) {
      const tw = textW(tok, size);
      if (w + tw > maxW && line.trim()) { lines.push(line.trim()); line = ""; w = 0; if (/^\s+$/.test(tok)) continue; }
      line += tok; w += tw;
    }
    if (line.trim()) lines.push(line.trim());
    return lines;
  }

  function drawCaption(ctx) {
    const { P, t, tl } = ctx;
    let c = null;
    for (const x of tl.captions) if (x.t <= t) c = x;
    if (!c) return "";
    const p = easeOut((t - c.t) / T.caption);
    const maxW = 1560;
    let size = 38, lines = wrap(c.text, size, maxW);
    while (lines.length > 2 && size > 26) { size -= 4; lines = wrap(c.text, size, maxW); }
    if (lines.length === 2) {
      // Balance two lines so the second one isn't a single dangling word.
      const even = wrap(c.text, size, textW(c.text, size) / 2 + 60);
      if (even.length === 2) lines = even;
    }
    const lh = size * 1.3;
    const w = Math.min(maxW, Math.max(...lines.map((l) => textW(l, size)))) + 64;
    const h = lines.length * lh + 30;
    const y = 1040 - h + (1 - p) * 14;
    let o = `<g opacity="${f3(p)}">`;
    o += `<rect x="${f(W / 2 - w / 2)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="16" fill="${P.capBg}"/>`;
    lines.forEach((l, i) => { o += txt(W / 2, y + 15 + lh * i + size * 1.0, l, size, P.capInk, { weight: 650, anchor: "middle" }); });
    return o + `</g>`;
  }

  return {
    VERSION, W, H, THEMES, KIND, ACTIONS, STATES,
    compile, render,
    validate: (scene) => compile(scene).errors,
  };
});
