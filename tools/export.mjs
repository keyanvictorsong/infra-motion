#!/usr/bin/env node
// Render a scene to MP4, GIF or a PNG still, frame by frame, in headless Chromium.
// Every frame is drawn by the same render(t) as the browser player, so the video
// matches what reviewers see.
//
// Needs: `npm install` (playwright-core), ffmpeg on PATH (not for stills), and a
// Chromium: either `npx playwright-core install chromium-headless-shell`, an
// installed Google Chrome (used automatically), or CHROME_PATH=/path/to/chrome.
//
//   node tools/export.mjs examples/rolling-upgrade.json                 -> dist/rolling-upgrade.mp4
//   node tools/export.mjs scene.json -o review.mp4 --fps 30
//   node tools/export.mjs scene.json -o preview.gif --width 960 --gif-fps 15
//   node tools/export.mjs scene.json -o frame.png --at 12.5
//   node tools/export.mjs scene.json --from 5 --to 12                   (a clip)
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { bundle } from "./bundle.mjs";

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
const out0 = opt("-o", null);
const fps = Number(opt("--fps", 30));
const at = opt("--at", null);
const from = Number(opt("--from", 0));
const to0 = opt("--to", null);
const width = Number(opt("--width", 960));
const gifFps = Number(opt("--gif-fps", 15));
const crf = Number(opt("--crf", 18));
const sceneFile = args[0];
if (!sceneFile) {
  console.error("usage: node tools/export.mjs scene.json [-o out.mp4|out.gif|out.png] [--at seconds] [--fps 30] [--from s] [--to s] [--width 960] [--gif-fps 15]");
  process.exit(2);
}
const name = basename(sceneFile, extname(sceneFile));
const out = resolve(out0 || join("dist", `${name}${at != null ? ".png" : ".mp4"}`));
mkdirSync(dirname(out), { recursive: true });
const kind = extname(out).toLowerCase();

let chromium;
try { ({ chromium } = await import("playwright-core")); }
catch { console.error("playwright-core is missing: run `npm install` first."); process.exit(1); }

async function launch() {
  const tries = process.env.CHROME_PATH ? [{ executablePath: process.env.CHROME_PATH }] : [{}, { channel: "chrome" }, { channel: "msedge" }];
  let lastErr;
  for (const t of tries) { try { return await chromium.launch(t); } catch (e) { lastErr = e; } }
  console.error("No Chromium found. Run `npx playwright-core install chromium-headless-shell`, install Google Chrome, or set CHROME_PATH.");
  console.error(String(lastErr && lastErr.message).split("\n")[0]);
  process.exit(1);
}

const work = mkdtempSync(join(tmpdir(), "infra-motion-"));
const page_ = join(work, "scene.html");
writeFileSync(page_, bundle(JSON.parse(readFileSync(sceneFile, "utf8"))));
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(page_).href + "?export=1");
  await page.waitForFunction(() => window.__infraMotion && window.__infraMotion.ready());
  await page.evaluate(() => document.fonts && document.fonts.ready);
  const errors = await page.evaluate(() => window.__infraMotion.errors());
  if (errors.length) { console.warn(`warning: ${errors.length} scene problem(s):`); for (const e of errors) console.warn(`  - ${e}`); }
  const duration = await page.evaluate(() => window.__infraMotion.duration());
  const clip = { x: 0, y: 0, width: 1920, height: 1080 };
  const frameAt = async (t, type) => { await page.evaluate((x) => window.__infraMotion.renderAt(x), t); return page.screenshot({ clip, type, ...(type === "jpeg" ? { quality: 92 } : {}) }); };

  if (kind === ".png") {
    writeFileSync(out, await frameAt(Number(at != null ? at : duration / 2), "png"));
    console.log(`wrote ${out}`);
  } else {
    const end = Math.min(duration, to0 != null ? Number(to0) : duration);
    const n = Math.max(1, Math.round((end - from) * fps));
    const vf = kind === ".gif"
      ? ["-vf", `fps=${gifFps},scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`]
      : ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", String(crf), "-preset", "medium", "-movflags", "+faststart"];
    const ff = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", String(fps), "-i", "-", ...vf, out], { stdio: ["pipe", "inherit", "inherit"] });
    const done = new Promise((ok, bad) => { ff.on("error", bad); ff.on("close", (c) => (c === 0 ? ok() : bad(new Error(`ffmpeg exited with ${c}`)))); });
    ff.on("error", () => { console.error("ffmpeg not found on PATH."); process.exit(1); });
    const t0 = Date.now();
    for (let i = 0; i < n; i++) {
      const buf = await frameAt(from + i / fps, "jpeg");
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
      if (i % fps === 0) process.stdout.write(`\rframe ${i}/${n}  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    }
    ff.stdin.end();
    await done;
    process.stdout.write("\n");
    console.log(`wrote ${out}  (${n} frames, ${(n / fps).toFixed(1)} s)`);
  }
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}
