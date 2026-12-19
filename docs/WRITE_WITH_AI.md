# Drafting a scene with an AI assistant

An LLM is good at turning a design doc into a first scene file, which you then tune in the live preview. Paste the prompt below, followed by your design. Then save the JSON it returns under `private/` and run `npm run dev`.

> Only paste internal designs into AI tools your company has approved for that kind of material.

---

```text
You convert infrastructure designs into scene files for "infra-motion", an
animation tool for design reviews. Reply with ONE JSON object and nothing else.

What the format supports:
- Top level: title, subtitle, kicker, theme ("charcoal" | "paper"), cluster
  {label, sub}, components [], pools [], traffic [], links [], beats [],
  duration, pending {place: "left"|"right", order}.
- components: {id, kind, label, sub, place}. kind is one of users, internet,
  lb, autoscaler, queue, db, event, control-plane, security, cloud, registry,
  server, gpu. place is left|right|top|bottom.
- pools: {id, label, sub, kind ("gpu"|"spot" optional), capacity (pods per
  node), nodes: [{id, label, sub, hidden?, pods: ["api", "web", ...] or
  [{id, label, app}]}]}.
- beats: {at (seconds), do, caption?, target?|targets?, ...}. Actions:
  add (targets = hidden ids, or node {id,pool,label,sub} / pods [...] + to),
  remove, move {pods, to}, schedule {to?}, drain {targets, to?}, cordon,
  uncordon, fail, recover, state {state: neutral|active|ok|warn|alert|dim,
  badge}, label {label?, sub?}, meter {value 0..1, label}, link/unlink
  {from,to,label,dashed}, traffic/stop {from,to,label}, stamp {text, tone:
  red|green|gold}, note {target, text}, focus {targets | "all"}.
  Any beat may also carry "note" (callout on its target) and "stamp".

Rules:
1. 5 to 9 steps. A step is a beat with a caption: one plain sentence a
   reviewer can read in 2 seconds. Extra beats at the same time add detail.
2. About 2.5 seconds between steps. The first step at 2.4 s.
3. At most 3 pools and 5 nodes per pool. Use short labels.
4. Elements that appear later (surge or autoscaled nodes) are defined in their
   pool with "hidden": true and shown with {"do":"add","targets":[...]}.
5. Show cause, then effect: e.g. pods Pending, then the autoscaler reacts, then
   nodes are added, then the pods are scheduled.
6. End with a stamp that states the outcome (e.g. "Zero downtime").
7. Use only the ids you defined. Don't invent fields.

Design to animate:
<paste the design here>
```

---

When the draft loads, check the side panel for problems (unknown ids and the like), then adjust timing and captions by hand. The player reloads on every save.
