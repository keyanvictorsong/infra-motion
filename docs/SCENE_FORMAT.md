# Scene format

A scene is one JSON file with two parts. The first part describes what exists at the start: components, pools, nodes and pods. The second part is a list of **beats**, the steps of your design, each at a time in seconds. infra-motion lays everything out and animates the moves between beats.

```json
{
  "title": "Surge upgrade of web-pool",
  "cluster": { "label": "prod-west" },
  "components": [{ "id": "lb", "kind": "lb", "label": "Load balancer" }],
  "pools": [{
    "id": "web", "label": "web-pool", "capacity": 3,
    "nodes": [
      { "id": "w1", "label": "web-1", "sub": "v1.29", "pods": ["api", "web"] },
      { "id": "w2", "label": "web-2", "sub": "v1.29", "pods": ["api", "cache"] }
    ]
  }],
  "traffic": [{ "from": "lb", "to": "web" }],
  "beats": [
    { "at": 2.5, "do": "add", "node": { "id": "w3", "pool": "web", "label": "web-3", "sub": "v1.30" }, "caption": "Surge one new node." },
    { "at": 5.0, "do": "drain", "target": "w1", "caption": "Drain web-1; its pods move." },
    { "at": 7.5, "do": "remove", "target": "w1", "caption": "Delete it." }
  ]
}
```

Run `npm run check` (or `node tools/check.mjs my-scene.json`) to validate a scene. The player lists any problems in its side panel.

## Top level

| Field | Meaning |
| --- | --- |
| `title`, `subtitle`, `kicker` | Header text. `kicker` is the small gold line above the title. |
| `theme` | `"charcoal"` (dark, default) or `"paper"` (light). |
| `cluster` | `{ "label", "sub", "hidden" }`. Draws a dashed frame around the pools. Optional. |
| `components` | Things outside the pools: users, load balancers, autoscalers, databases. See below. |
| `pools` | Node pools, each with its nodes, and each node with its pods. |
| `pods` | Optional extra pods defined at the top level, with `"node": "<id>"`, or none for Pending. |
| `links`, `traffic` | Arrows and flowing traffic present from the start, the same shape as the `link` and `traffic` beats. |
| `pending` | `{ "place": "left" \| "right", "order": 1 }`: where the Pending tray goes in its column. It appears once a pod is pending. |
| `podsPerNode` | Default pod capacity per node (4). Pools and nodes can override it with `capacity`. |
| `duration` | Total seconds. Default: last beat + 3.5 s. |
| `fps` | Frame rate for export (30). |
| `beats` | The steps. See below. |

## Elements

Every element has a unique `id`. Optional on all of them: `label` (shown name, default the id), `sub` (a second line, e.g. a version), `state`, `badge` (a small pill on the top edge), and `hidden: true` (it exists but only appears when a beat adds it).

**Component**: `{ "id", "kind", "label", "sub", "place" }`
- `kind`: `users`, `person`, `internet`/`globe`, `lb`/`gateway`/`ingress`, `autoscaler`/`gauge`, `queue`/`scheduler`, `db`/`storage`, `event`/`bolt`, `control-plane`/`api`, `security`/`shield`, `cloud`, `registry`/`image`, `server`/`vm`, `gpu`/`chip`.
- `place`: `left` (default), `right`, `top` or `bottom`.

**Pool**: `{ "id", "label", "sub", "kind", "tag", "capacity", "nodes": [...] }`
- `kind: "gpu"` draws accelerator chips on its nodes and a GPU tag. `"spot"` adds a SPOT tag. `tag` sets any tag text.
- `capacity`: pods per node. Empty slots are drawn, so spare room is visible.

**Node**: `{ "id", "label", "sub", "capacity", "pods": [...] }`, inside a pool's `nodes`. A plain string works as `{ "id": "<string>" }`.

**Pod**: `{ "id", "label", "app", "color" }`, inside a node's `pods`. A plain string is a label, with the id generated as `<node>.<index>`. Give pods real ids if a beat needs to refer to them.
- Pods are coloured by `app`, which defaults to the label up to the first `-`, so `api-1` and `api-2` match. `color` takes a hex value or a palette index.

**States**: `neutral`, `active` (gold), `ok` (green), `warn` (gold), `alert` (red, shakes once), `dim` (faded).

## Beats

```json
{ "at": 8.4, "do": "cordon", "target": "w1", "caption": "Cordon web-1." }
```

- `at`: seconds from the start. Leave it out to use `after` seconds after the previous beat (default 2.6).
- `caption`: the subtitle line. **Every beat with a caption is a step**: it gets a tick on the timeline, an entry in the side panel and a stop in present mode. Beats without a caption add detail to the current step.
- `target` (one id) or `targets` (a list): what the beat acts on.
- Optional on any beat: `note` (a callout on the first target), `stamp` (a big stamp in the middle of the screen) with `tone` set to `red`, `green` or `gold`.

Several beats can share the same `at`. They apply in file order.

| `do` | Fields | What happens |
| --- | --- | --- |
| `caption` | `caption` | Changes only the caption (the default when `do` is left out). |
| `add` | `targets` (hidden ids), or new definitions: `node` + `pool`, `nodes`, `pod`/`pods` + `to`, `pool`, `component`/`components` | Elements pop in. New pods go to `to` (a node id or `"pending"`). Adding a node also brings its pods. |
| `remove` | `targets` and/or `pods` | Elements pop out. Neighbours slide to close the gap. Removing a node removes its pods too. |
| `move` | `pods`/`pod`, `to` | Pods fly in an arc to a node, or to `"pending"`. |
| `schedule` | `to` (nodes or pools, optional), `pods` (optional) | Places pending pods, or the listed pods, on the node with the most free capacity. A pod that fits nowhere stays where it is. |
| `drain` | `targets` (nodes), `to` (nodes or pools, optional), `badge` | Cordons the nodes and moves their pods: to `to` if given, else to the same pool, else anywhere, else Pending. |
| `cordon` / `uncordon` | `targets` | Hatched, unschedulable node with a "Cordoned" badge, or back to normal. Traffic skips cordoned nodes. |
| `fail` | `targets` (nodes, pools, components), `badge` | Turns red and shakes. Nodes get "NotReady", and their pods turn red. Failing a pool fails all of its nodes. |
| `recover` | `targets`, `state`, `badge` | Back to `neutral` (or `state`), uncordoned, and pods back to normal. |
| `state` | `targets`, `state`, `badge` | Sets the state and/or badge. Use `"badge": null` to clear the badge. |
| `label` | `targets`, `label`, `sub` | Changes the text with a short morph, e.g. `"sub": "v1.30"`. |
| `meter` | `targets` (pools, nodes, components), `value` (0–1 or `null`), `label` | A utilisation bar that animates to the value: green, then gold from 70 %, red from 86 %. |
| `link` / `unlink` | `from`, `to`, `label`, `dashed` | An arrow that draws itself. `unlink` with only `from` removes every arrow from that element. |
| `traffic` / `stop` | `from`, `to`, `label`, `rate`, `tone`, `spread` | Flowing dots. When `to` is a pool, the dots spread over its healthy nodes and skip cordoned or failed ones, unless `spread` is `false`. |
| `stamp` | `text`, `target` (optional), `tone`, `for` (seconds, default 2.4) | A stamp slams onto the target, or the middle of the screen. |
| `note` | `target`, `text`, `for`, `keep` | A callout next to the target. It lasts until shortly after the next step, for `for` seconds, or for good with `keep: true`. |
| `focus` | `targets` (or `"all"`), `zoom` | The camera frames the targets. `"all"` returns to the full view. |

`pending` and `cluster` are valid ids for `link`, `traffic`, `note`, `stamp` and `focus`.

## Tips

- **Write the captions first.** One sentence per step, the way you'd say it in the review. Then add the beats that make each sentence happen.
- **Leave about 2.5 s per step.** Moves take 0.6–0.8 s. The rest is reading time.
- **Keep pools to four or five nodes each.** The layout sizes every pool for the most nodes it ever has, so nothing jumps.
- **Use `hidden: true` for nodes that appear later**, such as surge or autoscaled nodes. Then a beat only needs `{"do": "add", "targets": ["g2"]}`.
- **Use `focus` sparingly**, once or twice per scene, on the part that matters. Remember to return with `"all"`.
