/* infra-motion player: plays a compiled scene, with steps, scrubbing and a
   present mode that pauses after every step. Loads a scene from (in order)
   an embedded <script id="scene-data">, ?scene=URL, or a dropped .json file. */
(function () {
  "use strict";
  const IM = window.InfraMotion;
  const $ = (id) => document.getElementById(id);
  const stage = $("stage"), range = $("range"), playBtn = $("play"), msg = $("msg");
  const present = $("present"), speedSel = $("speed");
  const params = new URLSearchParams(location.search);
  const exportMode = params.has("export");
  if (exportMode) document.body.classList.add("export");
  if (params.has("present")) present.checked = true;

  let tl = null, t = 0, playing = false, stopAt = null, last = 0, sceneUrl = null;

  const fmt = (s) => { const m = Math.floor(s / 60), r = s - m * 60; return `${m}:${r < 10 ? "0" : ""}${r.toFixed(1)}`; };
  const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function showMsg(html) { msg.innerHTML = html; msg.hidden = false; }

  function load(scene, keepTime) {
    tl = IM.compile(scene);
    document.title = `${tl.title || "Scene"} · infra-motion`;
    $("scene-title").textContent = tl.title || "Untitled scene";
    $("dur").textContent = fmt(tl.duration);
    $("errors").innerHTML = tl.errors.length
      ? `<b>${tl.errors.length} problem${tl.errors.length > 1 ? "s" : ""} in this scene</b><ul>${tl.errors.map((e) => `<li>${escapeHtml(e)}</li>`).join("")}</ul>`
      : "";
    const list = $("steps");
    list.innerHTML = "";
    tl.steps.forEach((s, i) => {
      const li = document.createElement("li");
      li.innerHTML = `<span class="t">${fmt(s.t)}</span><span class="c"></span>`;
      li.querySelector(".c").textContent = s.text;
      li.onclick = () => gotoStep(i);
      list.appendChild(li);
    });
    $("ticks").innerHTML = tl.steps.map((s) => `<span style="left:${(100 * s.t) / tl.duration}%"></span>`).join("");
    msg.hidden = true;
    t = keepTime ? Math.min(t, tl.duration) : 0;
    draw();
    if (!exportMode && !keepTime) play();
  }

  function draw() {
    if (!tl) return;
    stage.innerHTML = IM.render(tl, t);
    range.value = String(Math.round((1000 * t) / tl.duration));
    $("time").textContent = fmt(t);
    let cur = -1;
    tl.steps.forEach((s, i) => { if (s.t <= t + 1e-6) cur = i; });
    const items = $("steps").children;
    for (let i = 0; i < items.length; i++) items[i].classList.toggle("on", i === cur);
  }

  // In present mode playback stops just before the next step begins.
  function nextBoundary(from) {
    for (const s of tl.steps) if (s.t > from + 0.02) return s.t - 0.001;
    return tl.duration;
  }
  function play() {
    if (!tl) return;
    if (t >= tl.duration - 0.01) t = 0;
    playing = true;
    stopAt = present.checked ? nextBoundary(t) : null;
    last = performance.now();
    playBtn.textContent = "❚❚";
  }
  function pause() { playing = false; stopAt = null; playBtn.textContent = "▶"; }
  function toggle() { playing ? pause() : play(); }
  function seek(x) { t = Math.max(0, Math.min(tl.duration, x)); draw(); }

  function gotoStep(i) {
    if (!tl || !tl.steps.length) return;
    i = Math.max(0, Math.min(tl.steps.length - 1, i));
    seek(tl.steps[i].t);
    play();
  }
  // A step has started once the playhead reaches its time; present mode parks just before it.
  function currentStep() { let cur = -1; tl.steps.forEach((s, i) => { if (s.t <= t + 1e-6) cur = i; }); return cur; }
  function next() {
    if (!tl) return;
    if (present.checked) { play(); return; }
    const i = currentStep() + 1;
    if (i < tl.steps.length) gotoStep(i); else seek(tl.duration);
  }
  function prev() {
    if (!tl) return;
    let i = currentStep();
    if (i >= 0 && t - tl.steps[i].t < 0.8) i--;
    if (i < 0) { seek(0); if (present.checked) play(); return; }
    gotoStep(i);
  }

  function tick(now) {
    if (playing && tl) {
      const dt = Math.min(0.1, (now - last) / 1000) * Number(speedSel.value);
      last = now;
      t += dt;
      if (stopAt != null && t >= stopAt) { t = stopAt; pause(); }
      else if (t >= tl.duration) { if (params.has("loop")) t = 0; else { t = tl.duration; pause(); } }
      draw();
    }
    requestAnimationFrame(tick);
  }

  playBtn.onclick = toggle;
  $("next").onclick = next;
  $("prev").onclick = prev;
  $("full").onclick = () => { const el = $("wrap"); document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen && el.requestFullscreen(); };
  range.oninput = () => { if (tl) { t = (Number(range.value) / 1000) * tl.duration; if (playing && present.checked) stopAt = nextBoundary(t); draw(); } };
  present.onchange = () => { if (playing) stopAt = present.checked ? nextBoundary(t) : null; };
  document.addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" && e.target.type !== "range" && e.target.type !== "checkbox" || e.target.tagName === "SELECT")) return;
    const k = e.key;
    if (k === " " || k === "k") { e.preventDefault(); toggle(); }
    else if (k === "ArrowRight") { e.preventDefault(); next(); }
    else if (k === "ArrowLeft") { e.preventDefault(); prev(); }
    else if (k === "," && tl) { pause(); seek(t - 1 / tl.fps); }
    else if (k === "." && tl) { pause(); seek(t + 1 / tl.fps); }
    else if (k === "Home" && tl) { seek(0); }
    else if (k === "p" || k === "P") { present.checked = !present.checked; present.onchange(); }
    else if (k === "f" || k === "F") $("full").onclick();
    else if (k === "[" || k === "]") {
      const opts = Array.from(speedSel.options), i = speedSel.selectedIndex + (k === "]" ? 1 : -1);
      if (i >= 0 && i < opts.length) speedSel.selectedIndex = i;
    }
  });

  // Drag and drop a scene file.
  let dragDepth = 0;
  document.addEventListener("dragenter", (e) => { e.preventDefault(); if (++dragDepth === 1) { document.body.classList.add("dragging"); if (msg.hidden) showMsg("Drop the scene .json to load it"); } });
  document.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove("dragging"); if (tl) msg.hidden = true; } });
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => {
    e.preventDefault(); dragDepth = 0; document.body.classList.remove("dragging");
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (!file) return;
    file.text().then((s) => load(JSON.parse(s))).catch((err) => showMsg(`Could not read ${escapeHtml(file.name)}: ${escapeHtml(err.message)}`));
  });

  function fetchScene(keepTime) {
    return fetch(sceneUrl, { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error(`${r.status} ${r.statusText}`); return r.json(); })
      .then((s) => load(s, keepTime))
      .catch((err) => showMsg(location.protocol === "file:"
        ? `Browsers block loading <code>${escapeHtml(sceneUrl)}</code> from a local file.<br>Run <code>npm run dev</code> and open the link it prints, or drop the .json here.`
        : `Could not load <code>${escapeHtml(sceneUrl)}</code>: ${escapeHtml(err.message)}`));
  }

  // Test and export hooks.
  window.__infraMotion = {
    ready: () => !!tl,
    duration: () => (tl ? tl.duration : 0),
    fps: () => (tl ? tl.fps : 30),
    errors: () => (tl ? tl.errors : []),
    renderAt: (x) => { if (!tl) return false; pause(); t = x; stage.innerHTML = IM.render(tl, t); return true; },
  };

  const embedded = document.getElementById("scene-data");
  if (embedded) load(JSON.parse(embedded.textContent));
  else if (params.get("scene")) {
    sceneUrl = params.get("scene");
    fetchScene(false);
    // Live reload with `npm run dev`: scene edits keep the playhead, code edits reload the page.
    if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
      try {
        const es = new EventSource("/__events");
        es.onmessage = (e) => { if (e.data === "code") location.reload(); else fetchScene(true); };
        es.onerror = () => { if (es.readyState === EventSource.CLOSED) es.close(); };
      } catch (_) { /* not the dev server */ }
    }
  } else {
    showMsg("Drop a scene <code>.json</code> file here.<br>Or run <code>npm run dev</code> and open <code>player.html?scene=examples/rolling-upgrade.json</code>.");
  }
  requestAnimationFrame(tick);
})();
