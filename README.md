# infra-motion

Animated diagrams for infrastructure design reviews. Describe your node pools, nodes, pods and the steps of a design in a small JSON file. infra-motion plays it in the browser as a step-by-step animation with captions, and exports MP4 or GIF for slides.

![A surge upgrade of a node pool, animated](docs/img/rolling-upgrade.gif)

**Live demo:** <https://keyanvictorsong.github.io/infra-motion/>

- **Made for infra designs:** clusters, node pools, nodes, pods, a Pending queue, load balancers and autoscalers.
- **The motion comes from the design:** on drain or schedule, pods fly to the node with the most free room. Nodes pop in on scale-up. Failed nodes shake and turn red, and cordoned nodes are hatched. Traffic only flows to healthy nodes.
- **Built for reviews:** every caption is a step. Present mode pauses after each one, so you can talk through it and press → to go on.
- **Easy to share:** bundle a scene into one offline HTML file and send it to reviewers.
- **No dependencies to view:** one plain JavaScript file. Video export uses headless Chromium and ffmpeg.

## Quick start

```sh
git clone <this repo> && cd infra-motion
npm run dev
```

Open one of the links it prints. Edit any JSON under `examples/`, `scenes/` or `private/`, and the open player updates in place. Viewing and editing need no `npm install`. Only video export does.

| Example | What it shows |
| --- | --- |
| [rolling-upgrade](examples/rolling-upgrade.json) | Surge upgrade: add a v1.30 node, cordon, drain, delete, repeat |
| [gpu-autoscale](examples/gpu-autoscale.json) | Pending pods trigger the autoscaler; nodes join, then scale back down |
| [zone-failure](examples/zone-failure.json) | A zone fails, its pods move, and the autoscaler restores headroom (light theme) |

## Present it

In the player, press **P** for present mode, then **→** for the next step and **←** to replay the last one. **F** is fullscreen, **Space** plays or pauses, **[** and **]** change the speed, and **,** and **.** step one frame. The side panel lists the steps. Click one to jump to it.

## Share it

```sh
npm run bundle -- private/my-design.json -o my-design.html
```

You get one self-contained HTML file with the player, engine and scene inside. It opens offline in any browser, so it can go in an email, a chat message or a doc.

## Export video, GIF or a still

```sh
npm install                      # once: installs playwright-core
npm run export -- examples/rolling-upgrade.json -o review.mp4
npm run export -- examples/rolling-upgrade.json -o preview.gif --width 960 --from 4 --to 14
npm run export -- examples/rolling-upgrade.json -o frame.png --at 11.5
```

Frames come from the same `render(t)` the player uses, at 1920×1080 and 30 fps (`--fps` changes the rate). The exporter uses Google Chrome if it is installed. Otherwise run `npx playwright-core install chromium-headless-shell` or set `CHROME_PATH`. A 30-second scene renders in about 30 seconds.

## Write a scene

```json
{
  "title": "Surge upgrade of web-pool",
  "cluster": { "label": "prod-west" },
  "components": [{ "id": "lb", "kind": "lb", "label": "Load balancer" }],
  "pools": [{
    "id": "web", "label": "web-pool", "capacity": 3,
    "nodes": [
      { "id": "w1", "label": "web-1", "sub": "v1.29", "pods": ["api", "web"] },
      { "id": "w2", "label": "web-2", "sub": "v1.29", "pods": ["api", "cache"] },
      { "id": "w3", "label": "web-3", "sub": "v1.30", "hidden": true }
    ]
  }],
  "traffic": [{ "from": "lb", "to": "web" }],
  "beats": [
    { "at": 2.5, "do": "add",    "targets": ["w3"], "caption": "Surge one v1.30 node first." },
    { "at": 5.0, "do": "drain",  "target": "w1",    "caption": "Drain web-1; its pods move to the new node." },
    { "at": 7.5, "do": "remove", "target": "w1",    "caption": "Delete the old node.", "stamp": "Zero downtime", "tone": "green" }
  ]
}
```

The first part says what exists at the start. `beats` are the steps: `add`, `remove`, `move`, `schedule`, `drain`, `cordon`, `fail`, `recover`, `state`, `label`, `meter`, `link`, `traffic`, `stamp`, `note` and `focus`. The layout, sizing and motion are worked out for you. The full reference is [docs/SCENE_FORMAT.md](docs/SCENE_FORMAT.md). To draft a scene from a design doc with an AI assistant, see [docs/WRITE_WITH_AI.md](docs/WRITE_WITH_AI.md).

Check a scene with `npm run check` or `node tools/check.mjs my-scene.json`. The player also lists problems such as an unknown id in its side panel.

## Keep internal designs out of this repo

`private/`, `scenes/` and `*.local.json` are git-ignored. Keep real designs there, or in your own internal repo. Then only generic examples ever get committed here.

## How it works

`src/engine.js` replays the beats once and turns them into tracks: when each element appears, keyframes for where it is, state changes, links, traffic and the camera. `render(timeline, t)` then draws any moment as an SVG string. Since the picture is a pure function of time, the browser player, the exporter and the checks all draw the same frames, and scrubbing or jumping to a step is instant.

```
src/engine.js     compile(scene) → timeline; render(timeline, t) → SVG
src/player.js     playback, steps, present mode, drag-and-drop, live reload
player.html       the player page (the bundler inlines everything into it)
tools/dev.mjs     local server with live reload
tools/bundle.mjs  one-file HTML for sharing
tools/export.mjs  MP4 / GIF / PNG through headless Chromium + ffmpeg
tools/check.mjs   validates scenes and renders them across their timeline
```

## License

MIT
