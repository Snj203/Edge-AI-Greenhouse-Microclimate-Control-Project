// Day replay: two greenhouses (PID, NN-MPC) and synced charts, step by step through a simulated 24-hour run.
// Data: data/index.json and data/days/<day>.json, written by scripts/export_replay.py from the saved results.

const NS = "http://www.w3.org/2000/svg";
const C = {
  pid: "#C7734B", mpc: "#08633D", ink: "#343A38", muted: "#5F645F", limit: "#55695A", limitFill: "#78917A",
  grid: "#E4E0D6", card: "#F8F6EF", forest: "#233B32", sunLine: "#9C8F6A", sunFill: "#E2DCC8", outLine: "#6B706C",
};
const STEPS = 288;
const PER_HOUR = 12;
const SPEEDS = [0.5, 1, 2, 4];           // replay speed, hours of the day per second
const T_MIN = 10, T_MAX = 40;            // thermometer scale, °C
const AIR = [[12, "#86A8CE"], [15, "#9DB9D6"], [18, "#B9CCDF"], [20, "#D3DDE6"], [22, "#E9E6DD"],
  [24, "#F0D9C6"], [27, "#EBC0A3"], [31, "#E3A486"], [35, "#D88A6E"]];
const HOUSE = "M100,310 L100,205 C100,128 196,100 320,100 C444,100 540,128 540,205 L540,310 Z";
const PLANTS = [[150, 44], [205, 56], [262, 48], [378, 52], [434, 58], [490, 42]];

const S = { index: null, goal: null, dayId: null, day: null, step: 0, playing: false, speed: 1, story: null,
  hover: null, dragging: false };
const cache = new Map();
const panels = {};
let charts = [];

// ---------- small helpers ----------
const $ = (sel) => document.querySelector(sel);
function svg(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
function node(tag, attrs = {}, parent, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, d = 1) => (v == null || Number.isNaN(v) ? "–" : v.toFixed(d).replace("-", "−"));
const signed = (v, d = 1) => (v > 0 ? "+" : "") + num(v, d);
function clock(k) {
  const m = Math.round(k * 5);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
function hexToRgb(h) { return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); }
function mix(a, b, t) {
  const x = hexToRgb(a), y = hexToRgb(b);
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
}
function airColor(t) {
  if (t <= AIR[0][0]) return AIR[0][1];
  for (let i = 1; i < AIR.length; i++) {
    if (t <= AIR[i][0]) return mix(AIR[i - 1][1], AIR[i][1], (t - AIR[i - 1][0]) / (AIR[i][0] - AIR[i - 1][0]));
  }
  return AIR[AIR.length - 1][1];
}
function lerpAt(arr, s) {
  const k0 = Math.floor(s), k1 = Math.min(arr.length - 1, k0 + 1), f = s - k0;
  return arr[k0] + (arr[k1] - arr[k0]) * f;
}
const stepOf = (s) => clamp(Math.floor(s + 1e-6), 0, STEPS - 1);
const goal = () => S.index.goals[S.goal];
const goalFits = (g, dayId) => !S.index.goals[g].days || S.index.goals[g].days.includes(dayId);
const dayMeta = (id) => S.index.days.find((d) => d.id === id);
const runs = () => ({ pid: S.day.runs[goal().pid], mpc: S.day.runs[goal().mpc] });

// ---------- greenhouse drawing ----------
function buildHouse(el, side) {
  el.textContent = "";
  const id = (n) => `${side}-${n}`;
  const defs = svg("defs", {}, el);
  const grad = svg("radialGradient", { id: id("glow"), cx: "50%", cy: "100%", r: "75%" }, defs);
  svg("stop", { offset: "0%", "stop-color": "#F08A4B", "stop-opacity": "0.8" }, grad);
  svg("stop", { offset: "100%", "stop-color": "#F08A4B", "stop-opacity": "0" }, grad);
  svg("path", { d: HOUSE }, svg("clipPath", { id: id("clip") }, defs));

  const r = {};
  r.sky = svg("rect", { x: 0, y: 0, width: 640, height: 311, fill: "#DCE6EA" }, el);
  r.halo = svg("circle", { r: 30, fill: "#F6C760", opacity: 0 }, el);
  r.sun = svg("circle", { r: 15, fill: "#F2B544", opacity: 0 }, el);
  svg("rect", { x: 0, y: 310, width: 640, height: 70, fill: "#D8CFBA" }, el);
  svg("line", { x1: 0, x2: 640, y1: 310, y2: 310, stroke: "#B9B0A0" }, el);
  r.air = svg("path", { d: HOUSE, fill: AIR[4][1] }, el);

  const inside = svg("g", { "clip-path": `url(#${id("clip")})` }, el);
  r.glow = svg("ellipse", { cx: 320, cy: 304, rx: 250, ry: 90, fill: `url(#${id("glow")})`, opacity: 0 }, inside);
  for (const [x, h] of PLANTS) {
    const g = svg("g", {}, inside);
    svg("path", { d: `M${x},284 q-2,-${h / 2} 0,-${h}`, stroke: "#58745A", "stroke-width": 2, fill: "none" }, g);
    for (let i = 0; i < 4; i++) {
      const y = 280 - (i + 1) * (h / 5), dir = i % 2 ? 1 : -1;
      svg("ellipse", { cx: x + dir * 9, cy: y, rx: 10, ry: 4.5, fill: i % 2 ? "#6E8B6F" : "#58745A",
        transform: `rotate(${dir * -28} ${x + dir * 9} ${y})` }, g);
    }
  }
  r.waves = svg("g", { opacity: 0 }, inside);
  for (const x of [168, 236, 404, 472]) {
    const g = svg("g", { class: "wave" }, r.waves);
    svg("path", { d: `M${x},280 q6,-9 0,-18 q-6,-9 0,-18`, fill: "none", stroke: "#D9602E", "stroke-width": 2,
      "stroke-linecap": "round" }, g);
  }
  r.pipes = [286, 296].map((y) => svg("rect", { x: 120, y, width: 400, height: 6, rx: 3, fill: "#8C8F8A" }, inside));
  svg("rect", { x: 296, y: 238, width: 48, height: 72, fill: "none", stroke: C.forest, "stroke-opacity": 0.3,
    "stroke-width": 1.5 }, el);
  svg("path", { d: HOUSE, fill: "none", stroke: C.forest, "stroke-width": 2.5, "stroke-linejoin": "round" }, el);

  r.flows = svg("g", { opacity: 0 }, el);
  for (const dx of [-24, 0, 24]) {
    const g = svg("g", { class: "flow" }, r.flows);
    svg("path", { d: `M${320 + dx},136 v-50 m-6,9 l6,-9 l6,9`, fill: "none", stroke: C.muted, "stroke-width": 2,
      "stroke-linecap": "round", "stroke-linejoin": "round" }, g);
  }
  r.flapL = svg("line", { x1: 320, y1: 100, x2: 266, y2: 102, stroke: C.forest, "stroke-width": 4,
    "stroke-linecap": "round" }, el);
  r.flapR = svg("line", { x1: 320, y1: 100, x2: 374, y2: 102, stroke: C.forest, "stroke-width": 4,
    "stroke-linecap": "round" }, el);

  r.temp = svg("text", { x: 320, y: 196, "text-anchor": "middle", fill: C.ink,
    style: "font: 700 46px Manrope, 'Segoe UI', sans-serif" }, el);
  svg("text", { x: 320, y: 220, "text-anchor": "middle", fill: C.muted,
    style: "font: 500 12px 'IBM Plex Mono', Consolas, monospace; letter-spacing: 0.15em" }, el).textContent = "AIR";
  r.heaterTag = svg("text", { x: 320, y: 340, "text-anchor": "middle", fill: C.ink,
    style: "font: 500 13px 'IBM Plex Mono', Consolas, monospace" }, el);
  r.ventTag = svg("text", { x: 452, y: 150, "text-anchor": "middle", fill: C.ink, style: "font: 500 13px 'IBM Plex Mono', Consolas, monospace" }, el);

  // thermometer with the goal's target or limits
  const ty = (t) => 292 - (clamp(t, T_MIN, T_MAX) - T_MIN) / (T_MAX - T_MIN) * 176;
  r.ty = ty;
  const th = svg("g", {}, el);
  svg("rect", { x: 566, y: 104, width: 66, height: 206, rx: 4, fill: C.card, opacity: 0.9 }, th);
  r.goalLayer = svg("g", {}, th);
  svg("rect", { x: 582, y: ty(T_MAX) - 4, width: 10, height: ty(T_MIN) - ty(T_MAX) + 8, rx: 5, fill: "#FFFFFF",
    stroke: "#9DA09B" }, th);
  r.mercury = svg("rect", { x: 585, width: 4, fill: C.ink }, th);
  svg("circle", { cx: 587, cy: ty(T_MIN) + 10, r: 7, fill: C.ink }, th);
  for (const t of [10, 20, 30, 40]) {
    svg("line", { x1: 594, x2: 599, y1: ty(t), y2: ty(t), stroke: "#9DA09B" }, th);
    svg("text", { x: 602, y: ty(t) + 4, fill: C.muted,
      style: "font: 10px 'IBM Plex Mono', Consolas, monospace" }, th).textContent = String(t);
  }
  r.marker = svg("path", { d: "M0,0 l-8,-5 v10 z", fill: C.ink }, th);
  return r;
}

function setHouseGoal(r, g) {
  r.goalLayer.textContent = "";
  const band = (lo, hi) => svg("rect", { x: 574, y: r.ty(hi), width: 26, height: r.ty(lo) - r.ty(hi),
    fill: C.limitFill, opacity: 0.25 }, r.goalLayer);
  const line = (t) => svg("line", { x1: 572, x2: 602, y1: r.ty(t), y2: r.ty(t), stroke: C.limit,
    "stroke-width": 1.5 }, r.goalLayer);
  if (g.band) band(...g.band);
  if (g.limits) { band(...g.limits); line(g.mean_target); }
  if (g.target != null) line(g.target);
}

function drawHouse(r, run, s, w) {
  const k = stepOf(s);
  const T = lerpAt(run.T, s), heat = lerpAt(run.heater, s) / 100, vent = lerpAt(run.vent, s) / 100;
  const sun = lerpAt(w.solar, s);
  r.sky.setAttribute("fill", mix("#2A3441", "#DCE6EA", Math.pow(clamp(sun / 300, 0, 1), 0.6)));
  if (sun > 0.5 && w.rise != null) {
    const f = clamp((s - w.rise + 1) / (w.set - w.rise + 2), 0, 1);
    const x = 40 + 560 * f, y = 286 - 236 * Math.sin(Math.PI * f), o = 0.35 + 0.65 * clamp(sun / 600, 0, 1);
    for (const c of [r.sun, r.halo]) { c.setAttribute("cx", x); c.setAttribute("cy", y); }
    r.sun.setAttribute("opacity", o);
    r.halo.setAttribute("opacity", o * 0.35);
  } else {
    r.sun.setAttribute("opacity", 0);
    r.halo.setAttribute("opacity", 0);
  }
  r.air.setAttribute("fill", airColor(T));
  r.glow.setAttribute("opacity", heat);
  r.waves.setAttribute("opacity", heat > 0.02 ? 0.25 + 0.75 * heat : 0);
  for (const p of r.pipes) p.setAttribute("fill", mix("#8C8F8A", "#D9602E", heat));
  const a = vent * 50 * Math.PI / 180;
  r.flapL.setAttribute("x2", 320 - 54 * Math.cos(a)); r.flapL.setAttribute("y2", 102 - 54 * Math.sin(a));
  r.flapR.setAttribute("x2", 320 + 54 * Math.cos(a)); r.flapR.setAttribute("y2", 102 - 54 * Math.sin(a));
  r.flows.setAttribute("opacity", vent > 0.005 ? 0.3 + 0.7 * clamp(vent * 3, 0, 1) : 0);
  r.temp.textContent = `${num(run.T[k], 1)} °C`;
  r.heaterTag.textContent = `heater ${num(run.heater[k], 0)} %`;
  r.ventTag.textContent = `vents ${num(run.vent[k], 0)} %`;
  const ty = r.ty(run.T[k]);
  r.mercury.setAttribute("y", ty);
  r.mercury.setAttribute("height", r.ty(T_MIN) + 6 - ty);
  r.marker.setAttribute("transform", `translate(581 ${ty})`);
}

// ---------- panels: readouts and texts ----------
function buildPanel(side) {
  const root = $(`#panel-${side}`);
  const p = { root, sub: root.querySelector('[data-ref="sub"]'), extra: root.querySelector('[data-ref="extra"]') };
  p.house = buildHouse(root.querySelector('[data-ref="svg"]'), side);
  const dl = root.querySelector('[data-ref="readouts"]');
  dl.textContent = "";
  p.cells = {};
  for (const [key, label] of [["air", "Air"], ["heater", "Heater"], ["vent", "Vents"], ["kwh", "Energy"]]) {
    const div = node("div", {}, dl);
    node("dt", {}, div, label);
    const dd = node("dd", {}, div);
    p.cells[key] = { value: node("span", {}, dd), sub: node("small", {}, dd) };
  }
  return p;
}

function panelTexts() {
  const g = goal(), h = g.horizon_h;
  const texts = {
    hold: () => [`Holds ${g.pid_setpoint} °C; vents above ${g.vent_above} °C`, `Tracks ${g.target} °C, plans ${h} h ahead`],
    band: () => [`Heats to ${g.pid_setpoint} °C; vents above ${g.vent_above} °C`,
      `Stays in ${g.band[0]}–${g.band[1]} °C with least energy, plans ${h} h ahead`],
    ti: () => [`Fixed day/night schedule ${g.pid_schedule[0]} / ${g.pid_schedule[1]} °C`,
      `Daily mean ≥ ${g.mean_target} °C within ${g.limits[0]}–${g.limits[1]} °C, plans ${h} h ahead`],
    heater300: () => [`Holds ${g.pid_setpoint} °C with a ${g.heater_w_m2} W/m² heater`,
      `Tracks ${g.target} °C with a ${g.heater_w_m2} W/m² heater`],
  };
  const sub = texts[S.goal]();
  panels.pid.sub.textContent = sub[0];
  panels.mpc.sub.textContent = sub[1];
  for (const p of [panels.pid, panels.mpc]) setHouseGoal(p.house, g);
  $("#panel-pid .house").setAttribute("aria-label", "PID greenhouse at the selected time");
  $("#panel-mpc .house").setAttribute("aria-label", "NN-MPC greenhouse at the selected time");
}

function updatePanel(p, run, other, s, isMpc) {
  const g = goal(), w = S.day.weather, k = stepOf(s);
  drawHouse(p.house, run, s, w);
  p.cells.air.value.textContent = `${num(run.T[k], 1)} °C`;
  if (g.limits) {
    let sum = 0;
    for (let i = 0; i <= k; i++) sum += run.T[i];
    p.cells.air.sub.textContent = `daily mean so far ${num(sum / (k + 1), 2)} °C`;
  } else {
    p.cells.air.sub.textContent = `RH ${num(run.RH[k], 0)} %`;
  }
  p.cells.heater.value.textContent = `${num(run.heater[k], 0)} %`;
  p.cells.heater.sub.textContent = `${num(run.heater[k] / 100 * g.heater_w_m2, 0)} W/m²`;
  p.cells.vent.value.textContent = `${num(run.vent[k], 0)} %`;
  p.cells.vent.sub.textContent = run.vent[k] > 0 ? "open" : "closed";
  p.cells.kwh.value.textContent = `${num(run.kwh[k], 1)} kWh`;
  const d = run.kwh[k] - other.kwh[k];
  p.cells.kwh.sub.textContent = `by ${clock(k + 1)}
${signed(d, 1)} vs ${isMpc ? "PID" : "NN-MPC"}`;
  if (isMpc) {
    const t = S.index.totals[S.dayId][goal().mpc];
    p.extra.textContent = t.mqtt ? `Solve time at this step: ${run.latency_ms[k]} ms (budget 500 ms)`
      : "Solve times are shown for the 4 standard days, which ran over MQTT on an idle machine";
  } else if (g.pid_schedule) {
    const day = w.solar[k] > g.light_threshold;
    p.extra.textContent = `Set-point now: ${g.pid_schedule[day ? 1 : 0]} °C (sun ${day ? "above" : "below"} `
      + `${g.light_threshold} W/m²); vents above ${g.vent_above} °C`;
  } else {
    p.extra.textContent = `Set-point ${g.pid_setpoint} °C; no venting while the heater is on`;
  }
}

// ---------- charts ----------
function niceTicks(lo, hi, n = 4) {
  const span = hi - lo || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw)), e = raw / mag;
  const step = (e >= 7.5 ? 10 : e >= 3.5 ? 5 : e >= 1.5 ? 2 : 1) * mag;
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, ticks = [];
  for (let v = a; v <= b + step / 1e6; v += step) ticks.push(+v.toFixed(6));
  return { lo: a, hi: b, ticks, step };
}

function chartSpecs() {
  const g = goal(), r = runs(), w = S.day.weather;
  const pair = (key) => [
    { name: "PID", color: C.pid, values: r.pid[key] },
    { name: "NN-MPC", color: C.mpc, values: r.mpc[key] },
  ];
  return [
    { id: "sun", title: "Sun outside, W/m²", h: 86, series: [{ name: "Sun", color: C.sunLine, fill: C.sunFill,
      values: w.solar }], min: 0, unit: "W/m²", dec: 0 },
    { id: "out", title: "Outdoor air, °C", h: 86, series: [{ name: "Outdoor", color: C.outLine, values: w.outdoor_temp }],
      unit: "°C", dec: 1 },
    { id: "air", title: "Greenhouse air, °C", h: 220, series: pair("T"), unit: "°C", dec: 2, goal: true,
      horizon: g.horizon_h * PER_HOUR },
    { id: "heater", title: `Heater, % of ${g.heater_w_m2} W/m²`, h: 100, series: pair("heater"), min: 0, max: 100,
      unit: "%", dec: 1 },
    { id: "vent", title: "Vents, %", h: 100, series: pair("vent"), min: 0, max: 100, unit: "%", dec: 1 },
    { id: "kwh", title: "Energy so far, kWh", h: 132, series: pair("kwh"), min: 0, unit: "kWh", dec: 1, shift: 1,
      axis: true },
  ];
}

function renderCharts() {
  const host = $("#charts");
  host.textContent = "";
  charts = [];
  const W = Math.max(320, host.clientWidth - 8);
  const padL = 46, padR = W < 600 ? 14 : 96, top = 24, bottom = 8, axisH = 22;
  const x = (k) => padL + (k / STEPS) * (W - padL - padR);
  const g = goal();
  for (const spec of chartSpecs()) {
    const H = spec.h + (spec.axis ? axisH : 0), plotB = spec.h - bottom;
    const el = svg("svg", { class: "chart", width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img",
      "aria-label": `${spec.title}, from 00:00 to 24:00` }, host);
    let lo = spec.min ?? Infinity, hi = spec.max ?? -Infinity;
    for (const s of spec.series) for (const v of s.values) {
      if (spec.min == null) lo = Math.min(lo, v);
      if (spec.max == null) hi = Math.max(hi, v);
    }
    if (spec.goal) {
      const lines = [g.target, g.pid_setpoint, ...(g.band || []), ...(g.limits || []), g.mean_target].filter((v) => v != null);
      lo = Math.min(lo, ...lines) - 0.3;
      hi = Math.max(hi, ...lines) + 0.3;
    }
    if (hi - lo < 1e-6) hi = lo + 1;
    const nt = niceTicks(lo, hi, spec.h > 150 ? 5 : spec.h > 110 ? 3 : 2);
    if (spec.h <= 110 && nt.ticks.length > 3) nt.ticks = nt.ticks.filter((_, i) => i % 2 === 0);
    const y0 = spec.min != null ? spec.min : nt.lo, y1 = spec.max != null ? spec.max : nt.hi;
    const y = (v) => top + (1 - (v - y0) / (y1 - y0)) * (plotB - top);
    svg("text", { x: padL, y: 14, class: "title" }, el).textContent = spec.title;
    for (const t of nt.ticks) {
      if (t < y0 - 1e-9 || t > y1 + 1e-9) continue;
      svg("line", { x1: padL, x2: W - padR, y1: y(t), y2: y(t), stroke: C.grid }, el);
      svg("text", { x: padL - 6, y: y(t) + 4, "text-anchor": "end" }, el).textContent = num(t, nt.step < 1 ? 1 : 0);
    }
    for (let hgrid = 3; hgrid < 24; hgrid += 3) {
      svg("line", { x1: x(hgrid * PER_HOUR), x2: x(hgrid * PER_HOUR), y1: top, y2: plotB, stroke: C.grid }, el);
    }
    if (spec.goal) {
      const label = (v, text) => svg("text", { x: W - padR + 6, y: y(v) + 4, class: "note" }, el).textContent = text;
      const band = (a, b) => svg("rect", { x: padL, width: W - padL - padR, y: y(b), height: y(a) - y(b),
        fill: C.limitFill, opacity: 0.16 }, el);
      const line = (v) => svg("line", { x1: padL, x2: W - padR, y1: y(v), y2: y(v), stroke: C.limit,
        "stroke-width": 1 }, el);
      if (g.band) { band(...g.band); line(g.band[0]); line(g.band[1]); if (padR > 40) label(g.band[1] + 0.3, "band"); }
      if (g.limits) {
        band(...g.limits); line(g.limits[0]); line(g.limits[1]); line(g.mean_target);
        if (padR > 40) { label(g.limits[0], `limit ${g.limits[0]}`); label(g.limits[1], `limit ${g.limits[1]}`);
          label(g.mean_target, `mean ≥ ${g.mean_target}`); }
      }
      if (g.target != null) { line(g.target); if (padR > 40) label(g.target, `target ${g.target}`); }
    }
    const horizon = spec.horizon ? svg("rect", { y: top, height: plotB - top, fill: C.mpc, opacity: 0.08 }, el) : null;
    const horizonText = spec.horizon ? svg("text", { y: top + 12, class: "note" }, el) : null;
    const shift = spec.shift || 0;
    for (const s of spec.series) {
      let d = shift ? `M${x(0)},${y(0)}` : "";
      s.values.forEach((v, i) => { d += `${d ? "L" : "M"}${x(i + shift).toFixed(1)},${y(v).toFixed(1)}`; });
      if (s.fill) {
        svg("path", { d: `${d}L${x(STEPS - 1)},${y(y0)}L${x(0)},${y(y0)}Z`, fill: s.fill, opacity: 0.8 }, el);
      }
      svg("path", { d, fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round",
        "stroke-linecap": "round" }, el);
    }
    svg("line", { x1: padL, x2: W - padR, y1: plotB, y2: plotB, stroke: "#C9C5BA" }, el);
    if (spec.axis) {
      for (let hh = 0; hh <= 24; hh += W < 600 ? 6 : 3) {
        svg("text", { x: x(hh * PER_HOUR), y: plotB + 16, "text-anchor": "middle" }, el).textContent =
          `${String(hh).padStart(2, "0")}:00`;
      }
    }
    const hoverLine = svg("line", { y1: top, y2: plotB, stroke: C.muted, "stroke-width": 1, opacity: 0 }, el);
    const cursor = svg("line", { y1: top - 4, y2: plotB, stroke: C.ink, "stroke-width": 1.5 }, el);
    const dots = spec.series.map((s) => svg("circle", { r: 4.5, fill: s.color, stroke: C.card, "stroke-width": 2 }, el));
    charts.push({ spec, el, x, y, hoverLine, cursor, dots, horizon, horizonText, padL, padR, W });
  }
}

function updateCharts(s) {
  const k = stepOf(s);
  for (const c of charts) {
    const cx = c.x(s);
    c.cursor.setAttribute("x1", cx); c.cursor.setAttribute("x2", cx);
    const shift = c.spec.shift || 0;
    c.spec.series.forEach((ser, i) => {
      c.dots[i].setAttribute("cx", c.x(k + shift));
      c.dots[i].setAttribute("cy", c.y(ser.values[k]));
    });
    if (c.horizon) {
      const end = Math.min(STEPS, k + c.spec.horizon);
      c.horizon.setAttribute("x", c.x(k));
      c.horizon.setAttribute("width", Math.max(0, c.x(end) - c.x(k)));
      const right = c.x(k) + 6 + 150 < c.W - c.padR;
      c.horizonText.setAttribute("x", right ? c.x(k) + 6 : c.x(k) - 6);
      c.horizonText.setAttribute("text-anchor", right ? "start" : "end");
      c.horizonText.textContent = `NN-MPC plans ${goal().horizon_h} h ahead`;
    }
    const hv = S.hover;
    c.hoverLine.setAttribute("opacity", hv == null ? 0 : 0.6);
    if (hv != null) { c.hoverLine.setAttribute("x1", c.x(hv)); c.hoverLine.setAttribute("x2", c.x(hv)); }
  }
}

function stepFromEvent(ev) {
  const c = charts[0];
  if (!c) return null;
  const rect = c.el.getBoundingClientRect();
  const px = (ev.clientX - rect.left) * (c.W / rect.width);
  return clamp(Math.round((px - c.padL) / (c.W - c.padL - c.padR) * STEPS), 0, STEPS - 1);
}

function showTooltip(ev, k) {
  const tip = $("#tooltip");
  const chart = charts.find((c) => c.el.contains(ev.target)) || charts[0];
  tip.textContent = "";
  const shift = chart.spec.shift || 0;
  node("div", { class: "tt-time" }, tip, `${chart.spec.title.split(",")[0]} · ${shift ? "by " + clock(k + 1) : clock(k)}`);
  for (const s of chart.spec.series) {
    const row = node("div", { class: "tt-row" }, tip);
    node("span", { class: "tt-key", style: `border-color:${s.color}` }, row);
    node("b", {}, row, `${num(s.values[k], chart.spec.dec)} ${chart.spec.unit}`);
    node("span", { class: "tt-name" }, row, s.name);
  }
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let left = ev.clientX + 14, topPx = ev.clientY - h - 10;
  if (left + w > window.innerWidth - 8) left = ev.clientX - w - 14;
  if (topPx < 8) topPx = ev.clientY + 16;
  tip.style.left = `${left}px`;
  tip.style.top = `${topPx}px`;
}

function wireCharts() {
  const host = $("#charts");
  host.addEventListener("pointermove", (ev) => {
    const k = stepFromEvent(ev);
    if (k == null) return;
    S.hover = k;
    if (S.dragging) setStep(k);
    showTooltip(ev, k);
    updateCharts(S.step);
  });
  host.addEventListener("pointerdown", (ev) => {
    const k = stepFromEvent(ev);
    if (k == null) return;
    S.dragging = true;
    host.setPointerCapture(ev.pointerId);
    setPlaying(false);
    setStep(k);
  });
  const stop = () => { S.dragging = false; };
  host.addEventListener("pointerup", stop);
  host.addEventListener("pointercancel", stop);
  host.addEventListener("pointerleave", () => {
    S.hover = null;
    $("#tooltip").hidden = true;
    updateCharts(S.step);
  });
  let width = 0;
  new ResizeObserver(() => {
    if (!S.day || host.clientWidth === width) return;
    width = host.clientWidth;
    renderCharts();
    updateCharts(S.step);
  }).observe(host);
}

// ---------- summary and hourly tables ----------
function renderSummary() {
  const g = goal(), tot = S.index.totals[S.dayId], P = tot[g.pid], M = tot[g.mpc];
  const table = $("#summary");
  table.textContent = "";
  const head = node("tr", {}, node("thead", {}, table));
  node("th", {}, head, "24 hours");
  for (const [name, color] of [["PID", C.pid], ["NN-MPC", C.mpc]]) {
    const th = node("th", {}, head);
    node("span", { class: "th-key", style: `border-color:${color}` }, th);
    th.append(name);
  }
  node("th", {}, head, "NN-MPC vs PID");
  const body = node("tbody", {}, table);
  const row = (label, key, dec, unit, rel) => {
    const p = P[key], m = M[key];
    if (p == null || m == null) return;
    const tr = node("tr", {}, body);
    node("td", {}, tr, label);
    node("td", {}, tr, `${num(p, dec)} ${unit}`);
    node("td", {}, tr, `${num(m, dec)} ${unit}`);
    const diff = rel ? (p ? `${signed((m - p) / p * 100, 1)} %` : "–") : `${signed(m - p, dec)} ${unit}`;
    node("td", {}, tr, diff);
  };
  row("Energy (heater + fans)", "total_kwh", 2, "kWh", true);
  row("Mean air temperature", "temp_mean_c", 2, "°C");
  row("Lowest air temperature", "temp_min_c", 2, "°C");
  row("Highest air temperature", "temp_max_c", 2, "°C");
  row("Hours in 21–23 °C", "hours_in_band", 1, "h");
  if (g.limits) {
    row(`Daily mean below ${g.mean_target} °C by`, "ti_mean_shortfall_c", 3, "°C");
    row(`Hours outside ${g.limits[0]}–${g.limits[1]} °C`, "ti_hours_outside_limits", 1, "h");
  } else {
    row(`Error below ${g.target ?? 22} °C (cold-side RMSE)`, "temp_rmse_cold_c", 3, "°C");
  }
  row("Heater at its limit", "heater_saturated_hours", 2, "h");
  row("Heater movement Σ|Δu|", "heater_travel_pct", 0, "%");
  const lat = node("tr", {}, body);
  node("td", {}, lat, "Compute time per step, mean / max");
  if (M.mqtt) {
    node("td", {}, lat, P.latency_mean_ms < 0.1 ? "< 0.1 ms" : `${num(P.latency_mean_ms, 1)} ms`);
    node("td", {}, lat, `${num(M.latency_mean_ms, 0)} / ${num(M.latency_max_ms, 0)} ms`);
    node("td", {}, lat, "budget 500 ms");
  } else {
    node("td", { colspan: 3 }, lat, "measured only on the 4 standard days (MQTT, idle machine)");
  }
  const meta = dayMeta(S.dayId);
  $("#summary-hint").textContent = `${meta.label} · ${g.label}. Totals as in the final report.`;
  const sat = Math.max(P.heater_saturated_hours || 0, M.heater_saturated_hours || 0);
  const note = $("#saturation");
  if (sat > S.index.saturation_rule_h) {
    note.hidden = false;
    note.textContent = `The heater is at its limit for more than ${S.index.saturation_rule_h} h on this day `
      + `(up to ${num(sat, 1)} h). The day is beyond the heater's capacity, so the report leaves it out of the `
      + "energy comparison: it says nothing about the controllers.";
  } else {
    note.hidden = true;
  }
}

function renderHourly() {
  const r = runs(), w = S.day.weather, table = $("#hourly");
  table.textContent = "";
  const head = node("tr", {}, node("thead", {}, table));
  for (const h of ["Time", "Outdoor °C", "Sun W/m²", "PID air °C", "NN-MPC air °C", "PID heater %",
    "NN-MPC heater %", "PID vents %", "NN-MPC vents %", "PID kWh by end of hour", "NN-MPC kWh by end of hour"]) {
    node("th", { scope: "col" }, head, h);
  }
  const body = node("tbody", {}, table);
  for (let k = 0; k < STEPS; k += PER_HOUR) {
    const tr = node("tr", {}, body);
    const cells = [clock(k), num(w.outdoor_temp[k], 1), num(w.solar[k], 0), num(r.pid.T[k], 2), num(r.mpc.T[k], 2),
      num(r.pid.heater[k], 0), num(r.mpc.heater[k], 0), num(r.pid.vent[k], 0), num(r.mpc.vent[k], 0),
      num(r.pid.kwh[k + PER_HOUR - 1], 1), num(r.mpc.kwh[k + PER_HOUR - 1], 1)];
    cells.forEach((v, i) => node(i ? "td" : "th", i ? {} : { scope: "row" }, tr, v));
  }
}

function renderLegend() {
  const g = goal(), ul = $("#legend");
  ul.textContent = "";
  for (const [name, color] of [["PID", C.pid], ["NN-MPC", C.mpc]]) {
    const li = node("li", {}, ul);
    node("span", { class: "swatch-line", style: `border-color:${color}` }, li);
    li.append(name);
  }
  const li = node("li", {}, ul);
  if (g.limits || g.band) node("span", { class: "swatch-band" }, li);
  else node("span", { class: "swatch-line", style: `border-color:${C.limit}; border-top-width: 1px` }, li);
  li.append(g.limits ? `limits ${g.limits[0]}–${g.limits[1]} °C` : g.band ? `band ${g.band[0]}–${g.band[1]} °C`
    : `target ${g.target} °C`);
  const hz = node("li", {}, ul);
  node("span", { class: "swatch-band", style: "background: rgba(8, 99, 61, 0.12); border-color: transparent" }, hz);
  hz.append(`NN-MPC planning window (${g.horizon_h} h)`);
}

// ---------- controls, state, URL ----------
function buildControls() {
  const stories = $("#stories");
  S.index.featured.forEach((f, i) => {
    const b = node("button", { type: "button", class: "story", "aria-pressed": "false", "data-id": f.id }, stories);
    node("span", { class: "story-num" }, b, String(i + 1).padStart(2, "0"));
    node("span", { class: "story-title" }, b, f.title);
    node("span", { class: "story-day" }, b, `${dayMeta(f.day).label} · ${S.index.goals[f.goal].label}`);
    b.addEventListener("click", () => applyStory(f));
  });
  const goals = $("#goals");
  for (const [id, g] of Object.entries(S.index.goals)) {
    const b = node("button", { type: "button", role: "radio", "aria-checked": "false", "data-goal": id }, goals, g.label);
    b.addEventListener("click", () => { S.story = null; select(id, S.dayId, S.step); });
  }
  const sel = $("#day");
  const groups = {};
  for (const d of S.index.days) {
    if (!groups[d.group]) groups[d.group] = node("optgroup", { label: d.group_label }, sel);
    node("option", { value: d.id }, groups[d.group], d.label);
  }
  sel.addEventListener("change", () => {
    S.story = null;
    const g = goalFits(S.goal, sel.value) ? S.goal : "hold";
    select(g, sel.value, S.step);
  });
  const speeds = $("#speeds");
  for (const v of SPEEDS) {
    const b = node("button", { type: "button", role: "radio", "aria-checked": String(v === S.speed),
      "aria-label": `${v} hours per second` }, speeds, `${v === 0.5 ? "½" : v}×`);
    b.addEventListener("click", () => {
      S.speed = v;
      for (const x of speeds.children) x.setAttribute("aria-checked", String(x === b));
    });
  }
  $("#play").addEventListener("click", () => setPlaying(!S.playing));
  $("#time").addEventListener("input", (ev) => { setPlaying(false); setStep(+ev.target.value); });
  document.addEventListener("keydown", (ev) => {
    const tag = (ev.target.tagName || "").toLowerCase();
    if (tag === "select" || tag === "input" || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (ev.key === " " && tag !== "button" && tag !== "summary") { ev.preventDefault(); setPlaying(!S.playing); }
    if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") {
      ev.preventDefault();
      setPlaying(false);
      setStep(stepOf(S.step) + (ev.key === "ArrowRight" ? 1 : -1) * (ev.shiftKey ? PER_HOUR : 1));
    }
  });
  window.addEventListener("hashchange", () => {
    const h = parseHash();
    if (h && (h.goal !== S.goal || h.day !== S.dayId || h.t !== stepOf(S.step))) select(h.goal, h.day, h.t);
  });
}

function applyStory(f) {
  S.story = f.id;
  select(f.goal, f.day, f.t);
}

function parseHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  const day = q.get("day"), g = q.get("goal"), t = +q.get("t");
  if (!day || !g || !S.index.goals[g] || !dayMeta(day) || !goalFits(g, day)) return null;
  return { goal: g, day, t: Number.isFinite(t) ? clamp(Math.round(t), 0, STEPS - 1) : 0 };
}

let hashTimer = null;
function writeHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    const h = `#goal=${S.goal}&day=${S.dayId}&t=${stepOf(S.step)}`;
    if (location.hash !== h) history.replaceState(null, "", h);
  }, 250);
}

async function select(goalId, dayId, t) {
  setPlaying(false);
  let day;
  try {
    day = await loadDay(dayId);
  } catch (err) {
    fail(err);
    return;
  }
  S.goal = goalId; S.dayId = dayId; S.day = day; S.step = clamp(t, 0, STEPS - 1);
  const meta = dayMeta(dayId);
  $("#day").value = dayId;
  for (const b of $("#goals").children) {
    const id = b.dataset.goal, ok = goalFits(id, dayId);
    b.disabled = !ok;
    b.title = ok ? "" : "Only for Naryn, 9 Jan 2024 (the coldest day)";
    b.setAttribute("aria-checked", String(id === goalId));
  }
  for (const b of $("#stories").children) b.setAttribute("aria-pressed", String(b.dataset.id === S.story));
  const note = $("#story-note"), story = S.index.featured.find((f) => f.id === S.story);
  note.hidden = !story;
  note.textContent = story ? story.text : "";
  $("#tag-weather").textContent = `Weather: ${meta.weather_source}`;
  $("#rule").textContent = goal().rule;
  panelTexts();
  renderLegend();
  renderCharts();
  renderSummary();
  renderHourly();
  renderStep();
}

function loadDay(id) {
  if (!cache.has(id)) {
    cache.set(id, fetch(dayMeta(id).file).then((r) => {
      if (!r.ok) throw new Error(`${r.status} for ${dayMeta(id).file}`);
      return r.json();
    }).then((d) => {
      const s = d.weather.solar;
      const rise = s.findIndex((v) => v > 0.5);
      d.weather.rise = rise < 0 ? null : rise;
      d.weather.set = rise < 0 ? null : s.length - 1 - [...s].reverse().findIndex((v) => v > 0.5);
      return d;
    }));
  }
  return cache.get(id).catch((err) => { cache.delete(id); throw err; });
}

function setStep(k) {
  S.step = clamp(k, 0, STEPS - 1);
  renderStep();
}

function renderStep() {
  if (!S.day) return;
  const s = S.step, k = stepOf(s), r = runs(), w = S.day.weather;
  updatePanel(panels.pid, r.pid, r.mpc, s, false);
  updatePanel(panels.mpc, r.mpc, r.pid, s, true);
  updateCharts(s);
  $("#time").value = k;
  $("#time").setAttribute("aria-valuetext", clock(k));
  $("#clock").textContent = clock(k);
  $("#weather-now").textContent = `${clock(k)} · outdoor ${num(w.outdoor_temp[k], 1)} °C · sun ${num(w.solar[k], 0)} W/m² · `
    + `wind ${num(w.wind[k], 1)} m/s · ${dayMeta(S.dayId).label}`;
  if (!S.playing) writeHash();
}

let lastTs = null;
function frame(ts) {
  if (!S.playing) { lastTs = null; return; }
  if (lastTs != null) S.step = Math.min(STEPS - 1, S.step + (ts - lastTs) / 1000 * S.speed * PER_HOUR);
  lastTs = ts;
  renderStep();
  if (S.step >= STEPS - 1) { setPlaying(false); return; }
  requestAnimationFrame(frame);
}

function setPlaying(on) {
  if (on && stepOf(S.step) >= STEPS - 1) S.step = 0;
  S.playing = on;
  $("#play").setAttribute("aria-label", on ? "Pause" : "Play");
  $("#play-icon").setAttribute("d", on ? "M5 4h3.5v12H5zM11.5 4H15v12h-3.5z" : "M6 4l10 6-10 6z");
  if (on) { lastTs = null; requestAnimationFrame(frame); } else if (S.day) { S.step = stepOf(S.step); writeHash(); }
}

function fail(err) {
  const note = $("#story-note");
  note.hidden = false;
  note.textContent = "The replay data could not be loaded. Open this page through a web server "
    + `(for example: python -m http.server -d web 8000), not as a local file. (${err.message})`;
  console.error(err);
}

// The header link opens the chart guide without touching the URL hash (it holds the replay state)
$("#open-guide").addEventListener("click", () => {
  const guide = $("#guide");
  guide.open = true;
  const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  guide.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
});

async function main() {
  try {
    const r = await fetch("data/index.json");
    if (!r.ok) throw new Error(`${r.status} for data/index.json`);
    S.index = await r.json();
  } catch (err) {
    fail(err);
    return;
  }
  panels.pid = buildPanel("pid");
  panels.mpc = buildPanel("mpc");
  buildControls();
  wireCharts();
  const h = parseHash();
  if (h) {
    await select(h.goal, h.day, h.t);
  } else {
    applyStory(S.index.featured[1]);
  }
}

window.addEventListener("unhandledrejection", (ev) => fail(ev.reason || new Error("unknown error")));
main();
