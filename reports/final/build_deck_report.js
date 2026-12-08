// Report deck: reports/final/greenhouse_report.pptx — the final report (report.md) section by section.
//
//   npm install pptxgenjs sharp          (in any folder; set NODE_PATH to its node_modules)
//   node reports/final/build_deck_report.js
//
// Every slide carries the report section it summarises (REPORT § x.y). Every number comes from
// reports/final/report.md; the four figures are the report's key figures in reports/final/report_figures/.
// Visual language of greenhouse_editorial.pptx: paper / forest / terracotta, Georgia / Segoe UI / Consolas.

const path = require("path");
const pptxgen = require("pptxgenjs");
const sharp = require("sharp");

const OUT = path.join(__dirname, "greenhouse_report.pptx");
const FIG = (f) => path.join(__dirname, "report_figures", f);
const APPLY_THEME = process.env.PPTX_SKILL ? path.join(process.env.PPTX_SKILL, "scripts", "apply_theme.js") : null;

const HEAD = "Georgia", BODY = "Segoe UI", MONO = "Consolas";
const P = { paper: "F3F1E8", forest: "233B32", sage: "78917A", terra: "D77A45", ink: "343A38",
  sand: "E2DCC8", stone: "B9B5A9", haze: "E9E5D8", terraLight: "E9B796", sageLight: "B7C6B5" };
const THEME = {
  name: "Greenhouse Report", headFontFace: HEAD, bodyFontFace: BODY,
  colors: { dk1: P.ink, lt1: P.paper, dk2: P.forest, lt2: P.haze, accent1: P.forest, accent2: P.terra,
    accent3: P.sage, accent4: P.terraLight, accent5: P.stone, accent6: P.ink, hlink: P.forest, folHlink: P.sage },
};

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE";   // 13.333 x 7.5 in
pres.title = "Edge-AI Greenhouse Microclimate Control Using NN-MPC — final report";
pres.author = "Minbaev Sanzhar";
pres.theme = { headFontFace: HEAD, bodyFontFace: BODY };
const C = pres.SchemeColor;
const L = 0.75, R = 12.583, CW = R - L;

// ---------- layouts ----------
const footer = (color) => ({ text: { text: "Edge-AI greenhouse  ·  final report in slides",
  options: { x: L, y: 7.0, w: 6, h: 0.25, fontSize: 9, fontFace: MONO, color, margin: 0 } } });
const number = (color) => ({ x: 11.9, y: 7.0, w: 0.68, h: 0.25, fontSize: 9, fontFace: MONO, color, align: "right" });
pres.defineSlideMaster({ title: "COVER", background: { color: P.forest }, objects: [] });
pres.defineSlideMaster({
  title: "REPORT", background: { color: P.paper },
  objects: [footer(P.sage), { placeholder: { options: { name: "title", type: "title", x: L, y: 0.72, w: CW, h: 0.7,
    fontSize: 27, color: C.text2, align: "left", valign: "top", margin: 0 }, text: "" } }],
  slideNumber: number(P.sage),
});
pres.defineSlideMaster({
  title: "FOREST", background: { color: P.forest },
  objects: [footer(P.sage), { placeholder: { options: { name: "title", type: "title", x: L, y: 1.0, w: 11.2, h: 1.9,
    fontSize: 36, color: C.background1, align: "left", valign: "top", margin: 0 }, text: "" } }],
  slideNumber: number(P.sage),
});

// ---------- helpers ----------
const NB = " ";
const nb = (t) => t.replace(/(\d) (%|°C|ms|kWh|h\b|min\b|W\/|K\b|kW)/g, "$1" + NB + "$2").replace(/([<>≤≥≈±−×]) (?=\d)/g, "$1" + NB);
const nbRuns = (t) => (typeof t === "string" ? nb(t) : t.map((r) => ({ ...r, text: nb(r.text) })));
function text(s, t, o) {
  s.addText(nbRuns(t), { isTextBox: true, margin: 0, fontSize: 15, color: C.text1, valign: "top", ...o });
}
const mono = (s, t, o) => text(s, t, { fontFace: MONO, fontSize: 11, ...o });
const label = (s, t, x, y, w, color = C.accent3) =>
  mono(s, t.toUpperCase(), { x, y, w, h: 0.25, fontSize: 10, color, charSpacing: 1.5 });
const chip = (s, t) => label(s, "Report § " + t, L, 0.38, 9);   // the section of report.md the slide summarises
function seg(s, x1, y1, x2, y2, line, name = "line") {
  s.addShape(pres.shapes.LINE, { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1),
    flipH: x2 < x1, flipV: y2 < y1, line: { color: P.ink, width: 1, ...line }, objectName: name });
}
function rect(s, x, y, w, h, fill, name = "panel", line) {
  s.addShape(pres.shapes.RECTANGLE, { x, y, w, h, fill: fill ? { color: fill } : { type: "none" },
    line: line || { color: fill || P.ink, width: line ? undefined : 0 }, objectName: name });
}
function poly(s, pts, line, name = "curve") {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  s.addShape(pres.shapes.CUSTOM_GEOMETRY, { x: x0, y: y0, w: Math.max(...xs) - x0 || 0.01, h: Math.max(...ys) - y0 || 0.01,
    points: pts.map(([x, y]) => ({ x: x - x0, y: y - y0 })), fill: { type: "none" },
    line: { color: P.ink, width: 1.5, ...line }, objectName: name });
}
async function figure(s, file, x, y, maxW, maxH, alt, align = "left") {
  const m = await sharp(file).metadata();
  const k = Math.min(maxW / m.width, maxH / m.height);
  const w = m.width * k, h = m.height * k;
  const fx = align === "center" ? x + (maxW - w) / 2 : align === "right" ? x + maxW - w : x;
  s.addImage({ path: file, x: fx, y, w, h, altText: alt, objectName: alt });
  return { x: fx, w, h };
}
const big = (s, value, x, y, w, size, color, o = {}) =>
  text(s, value, { x, y, w, h: size / 60, fontFace: MONO, fontSize: size, color, valign: "bottom", ...o });
const caption = (s, t, x, y, w, h = 0.4) => mono(s, t, { x, y, w, h, fontSize: 9, color: C.text1 });
// a table: first row is the header; a cell is a string or { text, options }
const W = (t) => ({ text: t, options: { bold: true, color: P.forest } });          // the better value
const T = (t) => ({ text: t, options: { bold: true, color: P.terra } });           // a limit or a miss
function table(s, rows, o) {
  const fs = o.fontSize || 12;
  const data = rows.map((r, i) => r.map((c) => {
    const cell = typeof c === "string" ? { text: nb(c), options: {} } : { text: nb(c.text), options: { ...c.options } };
    if (i === 0) Object.assign(cell.options, { bold: true, fontFace: MONO, fontSize: fs - 2, color: P.forest, fill: { color: P.haze } });
    return cell;
  }));
  s.addTable(data, { fontFace: BODY, fontSize: fs, color: P.ink, border: { type: "solid", pt: 0.5, color: P.stone },
    fill: { color: P.paper }, valign: "middle", margin: [2, 5, 2, 5], ...o });
}
// a panel of code or equations
function code(s, lines, x, y, w, h, size = 10, name = "code", spacing = 1.12) {
  rect(s, x, y, w, h, P.haze, name + " panel");
  mono(s, lines.join("\n"), { x: x + 0.18, y: y + 0.14, w: w - 0.3, h: h - 0.25, fontSize: size, color: C.text1,
    lineSpacingMultiple: spacing, objectName: name });
}
// a stat: big value, bold head line, detail line
function stat(s, x, y, w, value, head, detail, color, size = 30) {
  big(s, value, x, y, w, size, color);
  text(s, head, { x, y: y + size / 60 + 0.05, w, h: 0.3, fontSize: 13, bold: true });
  text(s, detail, { x, y: y + size / 60 + 0.37, w, h: 0.5, fontSize: 11 });
}

let sectionTitle = "";
const section = (t) => { sectionTitle = t; pres.addSection({ title: t }); };
const slide = (master) => pres.addSlide({ masterName: master, sectionTitle });

async function build() {
  // ======================= COVER AND SUMMARY =======================
  section("Summary");

  // 1 · Cover
  let s = slide("COVER");
  label(s, "Final report  ·  in slides", L, 0.75, 6, C.accent5);
  text(s, "Edge-AI Greenhouse Microclimate Control Using NN-MPC", { x: L, y: 1.25, w: 8.1, h: 2.5, fontFace: HEAD,
    fontSize: 44, color: C.background1, lineSpacingMultiple: 1.0 });
  seg(s, L, 3.95, L + 0.9, 3.95, { color: P.terra, width: 2 }, "rule");
  mono(s, "PID vs neural-network model predictive control on a calibrated greenhouse emulator, a real-time MQTT loop and real Kyrgyz weather · 27 simulated days",
    { x: L, y: 4.15, w: 7.6, h: 0.75, fontSize: 12, color: C.accent5 });
  // a tunnel greenhouse in outline
  const arch = [];
  for (let i = 0; i <= 40; i++) { const a = Math.PI * i / 40; arch.push([10.75 - 1.75 * Math.cos(a), 4.3 - 2.3 * Math.sin(a)]); }
  poly(s, arch, { color: P.sage, width: 2 }, "greenhouse outline");
  seg(s, 8.55, 4.3, 12.95, 4.3, { color: P.sage, width: 1.25 }, "ground");
  [9.55, 10.75, 11.95].forEach((x, i) => seg(s, x, 4.3, x, 4.3 - 2.3 * Math.sqrt(1 - ((x - 10.75) / 1.75) ** 2),
    { color: P.sage, width: 0.75, dashType: "dash" }, "rib " + (i + 1)));
  for (let i = 0; i < 6; i++) {
    s.addShape(pres.shapes.ISOSCELES_TRIANGLE, { x: 9.38 + i * 0.47, y: 3.88, w: 0.24, h: 0.38, fill: { color: P.sage },
      line: { color: P.sage, width: 0 }, objectName: "plant " + (i + 1) });
  }
  const keys = [["+0.5 %", "energy at a fixed 22 °C vs PID: nothing to save"],
    ["−10.1 %", "energy with temperature integration vs the best day/night PID"],
    ["20 ms", "mean NN-MPC step (103 ms for temperature integration); budget 500 ms"]];
  keys.forEach(([v, d], i) => {
    const x = L + i * 3.95;
    seg(s, x, 5.2, x + 3.6, 5.2, { color: P.sage, width: 0.75 }, "rule");
    big(s, v, x, 5.3, 3.6, 34, i === 1 ? C.accent4 : C.background1);
    mono(s, d, { x, y: 5.95, w: 3.5, h: 0.5, fontSize: 10, color: C.accent5 });
  });
  text(s, "Minbaev Sanzhar  ·  COMSE-23  ·  December 2026", { x: L, y: 6.75, w: 6, h: 0.3, fontSize: 12, color: C.background1 });
  s.addNotes("This deck follows the final report section by section; the small label at the top of each slide names the report section it summarises. The project compares a PID controller with a neural-network model predictive controller on a greenhouse emulator calibrated against a real greenhouse, connected over MQTT and run on real Kyrgyz weather. Three numbers frame the result: no saving at a fixed set-point, about ten percent with temperature integration, and a step time far inside the real-time budget.");

  // 2 · Summary
  s = slide("REPORT");
  chip(s, "Summary");
  s.addText("Summary: where looking ahead saves energy, and where it cannot", { placeholder: "title" });
  const findings = [
    ["+0.5 %", "At a fixed set-point no controller can save energy", "Holding 22 °C the NN-MPC uses +0.5 % energy; at most 0.1 % could be saved. It holds the climate better: −26 % cold-side error, −24 % heater movement.", C.text1],
    ["−10.1 %", "With temperature integration the NN-MPC saves energy", "Daily mean ≥ 22 °C within 18–27 °C: −10.1 % vs the best day/night PID (25 of 26 days, 95 % CI −33…−18 kWh/day) and −13.5 % vs the 22 °C PID.", C.accent1],
    ["2.32 °C", "The emulator is a sound test bed", "Error on held-out days (2.16 °C on fitted days); plausible parameters; the saving stays at −13.0…−13.5 % under ±30 % parameter changes.", C.text1],
    ["20 ms", "Real time", "Mean step 20 ms (95 ms at most); temperature integration 103 ms (372 ms at most). Budget 500 ms, 0 MQTT timeouts.", C.accent1],
    ["≥ 15 %", "The plan's saving target is reached on some day groups only", "Against the 22 °C PID: −17 % on the standard days and −48 % on the real Texcoco days; on average −10 % to −13.5 %.", C.accent2],
  ];
  findings.forEach(([v, h, d, col], i) => {
    const y = 1.6 + i * 1.04;
    seg(s, L, y, R, y, { color: P.stone, width: 0.5 }, "rule");
    big(s, v, L, y + 0.1, 3.0, 32, col);
    text(s, h, { x: 4.0, y: y + 0.12, w: 8.58, h: 0.32, fontSize: 15, bold: true });
    text(s, d, { x: 4.0, y: y + 0.47, w: 8.58, h: 0.5, fontSize: 12 });
  });
  s.addNotes("The summary of the report in five findings. First, at a fixed set-point the energy is set by physics: the NN-MPC uses half a percent more, and no controller could save more than 0.1 percent, but it controls the climate more smoothly and closely. Second, with temperature integration, where only the daily mean is fixed, the forecast pays: about ten percent less energy than the best day/night PID. Third, the emulator was validated. Fourth, the controller is fast enough for real time. Fifth, the plan's 15 percent target is met only on some day groups, and the deck says so.");

  // ======================= 1 INTRODUCTION =======================
  section("1 Introduction");

  // 3 · Problem and research question
  s = slide("REPORT");
  chip(s, "1.1 · Problem description");
  s.addText("Without control, the climate follows the weather", { placeholder: "title" });
  big(s, "55 %", L, 1.65, 3.6, 60, C.accent1);
  mono(s, "of the time below 20 °C", { x: L, y: 2.7, w: 3.6, h: 0.3, fontSize: 12 });
  big(s, "32 %", L, 3.2, 3.6, 60, C.accent2);
  mono(s, "of the time above 24 °C", { x: L, y: 4.25, w: 3.6, h: 0.3, fontSize: 12 });
  mono(s, "The real greenhouse: Texcoco, Mexico, one week of September 2025, measured, no climate control",
    { x: L, y: 4.85, w: 3.5, h: 0.8, fontSize: 10, color: C.accent3 });
  seg(s, 4.75, 1.7, 4.75, 6.6, { color: P.stone, width: 0.75 }, "divider");
  const two = [["PID", "reacts to an error that already exists and cannot see the coming sun.", C.accent2],
    ["MPC", "plans heating and ventilation over the next hours with a model and applies only the first step. Here the model is a neural network: NN-MPC.", C.accent1]];
  two.forEach(([n, d, col], i) => {
    const y = 1.7 + i * 1.1;
    text(s, n, { x: 5.2, y, w: 1.6, h: 0.6, fontFace: HEAD, fontSize: 30, color: col });
    text(s, d, { x: 6.85, y: y + 0.08, w: 5.73, h: 0.9, fontSize: 15 });
  });
  text(s, "Heating is a greenhouse's largest running cost, and the climate decides the crop.",
    { x: 5.2, y: 3.95, w: 7.38, h: 0.35, fontSize: 13, italic: true, color: C.accent3 });
  seg(s, 5.2, 4.55, 6.1, 4.55, { color: P.terra, width: 2 }, "rule");
  label(s, "Research question", 5.2, 4.75, 4);
  text(s, "How does NN-MPC compare to PID control in energy efficiency and climate stability?",
    { x: 5.2, y: 5.1, w: 7.38, h: 1.4, fontFace: HEAD, fontSize: 26, color: C.text2 });
  s.addNotes("The problem. In the real greenhouse used here, which had no climate control, the air was below 20 degrees more than half of the time and above 24 a third of the time. A greenhouse needs heat at night and air by day, and heating is its largest running cost. A PID reacts to the error it sees; model predictive control plans ahead with a model, here a neural network. The research question is how the two compare in energy efficiency and climate stability.");

  // 4 · Objectives, scope, since the midterm
  s = slide("REPORT");
  chip(s, "1.2–1.4 · Objectives, scope, changes");
  s.addText("Seven objectives, a software-only scope", { placeholder: "title" });
  label(s, "1.2 Objectives", L, 1.6, 4);
  const objectives = ["Build an emulator calibrated on the real data and validate it",
    "Train a network that predicts 5 min ahead with < 0.5 °C error", "Tune a PID baseline",
    "Build an NN-MPC with a step < 500 ms (the edge budget)",
    "Compare energy and stability: ≥ 15 % saving, RMSE ≤ 1 °C (plan)", "Connect the parts over MQTT",
    "Evaluate on Kyrgyz weather"];
  objectives.forEach((t, i) => {
    const y = 1.98 + i * 0.6;
    seg(s, L, y - 0.07, 6.95, y - 0.07, { color: P.stone, width: 0.5 }, "rule");
    mono(s, String(i + 1).padStart(2, "0"), { x: L, y, w: 0.5, h: 0.3, fontSize: 12, bold: true, color: C.accent1 });
    text(s, t, { x: L + 0.6, y: y - 0.02, w: 5.6, h: 0.5, fontSize: 13.5 });
  });
  const sx0 = 7.5;
  label(s, "1.3 In scope", sx0, 1.6, 3);
  text(s, "air temperature control with a heater and vents (0–100 % each) · monitoring of humidity, VPD, light and soil · software on a PC",
    { x: sx0, y: 1.92, w: 5.08, h: 0.8, fontSize: 13 });
  label(s, "Out of scope", sx0, 2.85, 3, C.accent2);
  text(s, "CO₂, cooling, shading and humidity control · real hardware · sensor noise and actuator delays",
    { x: sx0, y: 3.17, w: 5.08, h: 0.6, fontSize: 13 });
  label(s, "1.4 Since the midterm", sx0, 4.05, 4);
  text(s, "Kyrgyz weather · 27 days instead of 4, with paired statistics · a warm start per controller · band and temperature-integration goals · a day/night PID · a network retrained on heated greenhouses · emulator validation",
    { x: sx0, y: 4.37, w: 5.08, h: 1.3, fontSize: 13 });
  rect(s, sx0, 5.85, 5.08, 0.72, null, "superseded note", { color: P.terra, width: 1.25 });
  text(s, "Heater raised from 300 to 500 W/m² and everything re-tuned: the midterm's numbers are superseded.",
    { x: sx0 + 0.15, y: 5.93, w: 4.8, h: 0.6, fontSize: 12, color: C.accent2, valign: "middle" });
  s.addNotes("Seven objectives, from the emulator to the Kyrgyz weather; the plan's targets were at least 15 percent saving and an RMSE of at most one degree. The scope is temperature control with a heater and vents in software; CO2, cooling, real hardware, noise and delays are out of scope. Since the midterm the study grew from 4 to 27 days, gained two new goals, a day/night PID and validation, and the heater was raised to 500 W per square metre, so the midterm's numbers no longer apply.");

  // ======================= 2 METHODOLOGY =======================
  section("2 Methodology");

  // 5 · System model and data
  s = slide("REPORT");
  chip(s, "2.1–2.2 · System model, data handling");
  s.addText("System model: emulator and controller talk only over MQTT", { placeholder: "title" });
  const bx = (i) => L + i * 2.47, bw = 1.95, y1 = 1.7, bh = 0.92;
  const box = (x, y, w, h, t, sub, color, name) => {
    rect(s, x, y, w, h, null, name, { color, width: 1.5 });
    text(s, t, { x, y: y + 0.12, w, h: 0.35, fontSize: 14, bold: true, align: "center" });
    mono(s, sub, { x, y: y + 0.5, w, h: 0.3, fontSize: 9.5, align: "center" });
  };
  [["Texcoco dataset", "1 real week, 33 signals", P.stone], ["Calibration", "bounded least squares", P.stone],
    ["Emulator", "5 states, RK4, 5 min", P.forest], ["Mosquitto broker", "MQTT, lockstep", P.ink],
    ["Controller", "PID or NN-MPC", P.terra]].forEach(([t, sub, col], i) => box(bx(i), y1, bw, bh, t, sub, col, t + " box"));
  const ym = y1 + bh / 2;
  seg(s, bx(0) + bw, ym, bx(1), ym, { endArrowType: "triangle" }, "arrow dataset");
  seg(s, bx(1) + bw, ym, bx(2), ym, { endArrowType: "triangle" }, "arrow calibration");
  seg(s, bx(2) + bw, ym, bx(3), ym, { endArrowType: "triangle", beginArrowType: "triangle" }, "arrow emulator broker");
  seg(s, bx(3) + bw, ym, bx(4), ym, { endArrowType: "triangle", beginArrowType: "triangle" }, "arrow broker controller");
  const y2 = 3.2;
  box(bx(2), y2, bw, 0.85, "Training data", "450 emulator days + real", P.stone, "training data box");
  box(bx(3), y2, bw, 0.85, "Surrogate network", "12 → 64 → 32 → 6", P.forest, "network box");
  seg(s, bx(2) + bw / 2, y1 + bh, bx(2) + bw / 2, y2, { endArrowType: "triangle" }, "arrow to training data");
  seg(s, bx(2) + bw, y2 + 0.425, bx(3), y2 + 0.425, { endArrowType: "triangle" }, "arrow to network");
  seg(s, bx(3) + bw, y2 + 0.425, bx(4) + bw / 2, y2 + 0.425, { color: P.forest }, "network to controller");
  seg(s, bx(4) + bw / 2, y2 + 0.425, bx(4) + bw / 2, y1 + bh, { color: P.forest, endArrowType: "triangle" }, "arrow into controller");
  mono(s, "inside the NN-MPC", { x: bx(4) - 0.1, y: y2 + 0.5, w: 2.2, h: 0.25, fontSize: 9.5, color: C.accent1, align: "center" });
  mono(s, "Topics: greenhouse/sensors/data (sensors, plus the forecast for the NN-MPC) · greenhouse/actuators/control (the reply) · greenhouse/emulator/status (start, end). Lockstep: the emulator waits for every reply, so results do not depend on the controller's speed.",
    { x: L, y: 4.3, w: CW, h: 0.5, fontSize: 10, color: C.text1 });
  seg(s, L, 5.0, R, 5.0, { color: P.stone, width: 0.5 }, "rule");
  label(s, "Texcoco dataset [1]", L, 5.15, 5);
  text(s, "1926 records × 33 signals, 5-min step. Clean week: 1789 records, 6 days; indoor 13.6–40.4 °C, RH 32–93 %, PPFD 0–342 µmol/m²/s; nights 4.0 °C above outdoors. Removed: 137 records before the sensors were placed; soil-moisture faults flagged.",
    { x: L, y: 5.45, w: 5.65, h: 1.3, fontSize: 12 });
  label(s, "Kyrgyz weather, Open-Meteo / ERA5 [2], [15]", 6.93, 5.15, 6);
  text(s, "Bishkek, Osh, Naryn (2040 m), Cholpon-Ata · January, April, July · 2023 for training and tuning, 2024 for evaluation. 12 evaluation days, the median day of each city and month: daily means −4.2 °C (Naryn, 9 Jan) to 25.4 °C (Osh, 20 Jul).",
    { x: 6.93, y: 5.45, w: 5.65, h: 1.3, fontSize: 12 });
  s.addNotes("The system. The measured Texcoco week calibrates the emulator, which plays the greenhouse. The emulator and the controller are separate programs connected through the Mosquitto broker: every five simulated minutes the sensors go out, the commands come back. In lockstep mode the emulator waits for each reply, so the result does not depend on how fast the controller is. Emulator days also become the training data of the neural network that sits inside the NN-MPC. The data: one clean measured week, and real 2024 weather of four Kyrgyz cities, with 2023 kept for training and tuning.");

  // 6 · Emulator
  s = slide("REPORT");
  chip(s, "2.3 · Greenhouse emulator");
  s.addText("Emulator: a lumped energy and water balance per m²", { placeholder: "title" });
  code(s, [
    "air      Cap·dT/dt     = η·I + P·u_h − (U + ρc·g)·(T − T_out) − h_f·(T − T_f) − λ·E",
    "floor    Cap_f·dT_f/dt = h_f·(T − T_f) + h_fg·(T_ground − T_f)",
    "soil     Cap_s·dT_s/dt = h_s·(T − T_s) + h_sg·(T_ground − T_s)",
    "vapour   H·dC/dt       = E − g·(C − C_out)        (condensation above 100 % RH)",
    "water    dSM/dt        = −drainage − uptake       (+ automatic irrigation)",
    "",
    "g = H·ACH/3600,   ACH = leak + wind·w + stack·√(T − T_out) + vent_max·u_v",
    "E = (a_rad·I + a_vpd·VPD)·f(SM)",
  ], L, 1.6, 7.55, 2.1, 10.5, "emulator equations");
  text(s, "Five states: air T, vapour C, floor heat store T_f (not measured), soil T_s, soil moisture SM. Runge–Kutta 4 in 60-s sub-steps; energy counted for 100 m².",
    { x: L, y: 3.9, w: 7.55, h: 0.6, fontSize: 13 });
  label(s, "Validation → results 4.1", L, 4.8, 5);
  text(s, "leave-one-day-out cross-validation · plausibility against references [16]–[18] · ±30 % heater, ventilation, floor capacity and cover loss in the emulator only, which also tests model mismatch",
    { x: L, y: 5.1, w: 7.55, h: 0.9, fontSize: 13 });
  const rx = 8.75, rw = R - rx;
  label(s, "Calibration", rx, 1.6, 3);
  text(s, "Real weather, heater and vents off. Bounded least squares fits 15 thermal and humidity parameters, then 4 soil-water parameters.",
    { x: rx, y: 1.9, w: rw, h: 0.95, fontSize: 12 });
  label(s, "Actuators are assumed", rx, 2.95, 4);
  text(s, "The house was never heated: heater 500 W/m², vents 30 air changes/h, fans 10 W/m². The cover needs (9.22 + 0.46) × (22 + 26.6) ≈ 470 W/m² at the coldest training hour.",
    { x: rx, y: 3.25, w: rw, h: 1.15, fontSize: 12 });
  label(s, "Why not 300 W/m²", rx, 4.55, 4, C.accent2);
  big(s, "13.6 °C", rx, 4.8, rw, 34, C.accent2);
  text(s, "On Naryn, 9 Jan, both controllers would run a 300 W/m² heater at 100 % for 18.5 h and the air would fall to 13.6 °C.",
    { x: rx, y: 5.42, w: rw, h: 1.0, fontSize: 12 });
  s.addNotes("The emulator is a lumped model per square metre with five states, including a floor heat store that is not measured and that matters later. It was calibrated on the measured week with the heater and vents off, fitting 15 thermal and humidity parameters and 4 soil-water ones. The actuators are assumptions, because the real house was never heated: the 500 W per square metre heater matches the cover's heat loss at the coldest training hour. The midterm's 300 W could not hold 22 degrees on any Kyrgyz January night; on the coldest day both controllers would fall to 13.6 degrees.");

  // 7 · Surrogate network
  s = slide("REPORT");
  chip(s, "2.4 · Surrogate neural network");
  s.addText("Surrogate network: a 3110-parameter MLP predicts 5 min ahead", { placeholder: "title" });
  const layers = [[12, "12 inputs", "6 states · 2 actuators · 4 weather", P.sage], [64, "64", "ReLU", P.forest],
    [32, "32", "ReLU", P.forest], [6, "6 outputs", "Δ state, 5 min ahead", P.terra]];
  const lx = (i) => L + 0.35 + i * 1.55, lw = 0.42, cy = 3.55, unit = 0.05;
  layers.forEach(([n, , , col], i) => {
    if (i > 0) {
      const [m] = layers[i - 1];
      seg(s, lx(i - 1) + lw, cy - m * unit / 2, lx(i), cy - n * unit / 2, { color: P.stone, width: 0.75 }, "fan top");
      seg(s, lx(i - 1) + lw, cy + m * unit / 2, lx(i), cy + n * unit / 2, { color: P.stone, width: 0.75 }, "fan bottom");
    }
    rect(s, lx(i), cy - n * unit / 2, lw, Math.max(n * unit, 0.06), col, "layer " + (i + 1));
  });
  layers.forEach(([, t, sub], i) => {
    mono(s, t, { x: lx(i) - 0.55, y: 5.35, w: 1.5, h: 0.25, fontSize: 11, bold: true, align: "center" });
    mono(s, sub, { x: lx(i) - 0.55, y: 5.62, w: 1.5, h: 0.5, fontSize: 9, align: "center" });
  });
  mono(s, "Standardised output kept within physical limits; chained over the horizon; rebuilt in CasADi for exact gradients.",
    { x: L, y: 6.3, w: 6.2, h: 0.45, fontSize: 10, color: C.accent3 });
  const nx = 7.35, nw = R - nx;
  const rows7 = [["Data", "450 emulator days plus the real days: 210 synthetic, 60 with Texcoco weather, 180 Kyrgyz 2023. Control: random levels, a noisy thermostat, blocks, off. The real data never show a heater."],
    ["Warm start", "70 % of the days start from a house heated for 5 days at 18–24 °C, because the floor store is not a network input."],
    ["Split", "313 / 67 / 70 whole emulator days for training, validation, test; real days: validation 16 Sep, test 14 and 17 Sep. Evaluation weather is never used."],
    ["Training", "MSE, Adam (lr 0.001, batch 64), early stopping, PyTorch. The 12 inputs beat the plan's 9: 1-h error 0.51 vs 0.57 °C."]];
  rows7.forEach(([k, v], i) => {
    const y = 1.6 + i * 1.25;
    seg(s, nx, y, R, y, { color: P.stone, width: 0.5 }, "rule");
    mono(s, k.toUpperCase(), { x: nx, y: y + 0.1, w: 1.5, h: 0.3, fontSize: 10, bold: true, color: C.accent3 });
    text(s, v, { x: nx + 1.55, y: y + 0.08, w: nw - 1.55, h: 1.1, fontSize: 12 });
  });
  s.addNotes("The model inside the NN-MPC is a small multilayer perceptron: 12 inputs, two hidden layers of 64 and 32, and 6 outputs, the change of the state five minutes ahead; 3110 parameters. Chained step by step, it predicts the whole horizon. It was trained on 450 emulator days with varied control, 70 percent of them starting from a heated house, because the hidden floor store otherwise fools the network. Whole days are split for training, validation and test, and no evaluation weather is used. The bar heights show the layer widths.");

  // 8 · PID
  s = slide("REPORT");
  chip(s, "2.5 · PID controller");
  s.addText("PID: feedback on the error, tuned by grid search", { placeholder: "title" });
  rect(s, L, 1.6, CW, 0.62, P.haze, "formula band");
  mono(s, "e = T_set − T,     u = Kp·e + Ki·Σe·Δt + Kd·Δe/Δt,     0–100 %, every 5 min",
    { x: L + 0.2, y: 1.6, w: CW - 0.4, h: 0.62, fontSize: 15, valign: "middle", align: "center" });
  const cols8 = [["Mechanics", ["Anti-windup: the integral is limited to ±100 % and frozen while the output is saturated.",
    "Vents: a second loop opens the vents above the vent set-point.", "Interlock: the vents stay closed while the heater is on."]],
  ["Variants", ["Hold 22 °C, vents above 23 °C.", "Band: heat to 21 (21.5) °C, vents above 23 °C.",
    "Day/night schedule for temperature integration: S_night, or S_day when the sun is above 20 W/m²; vents above 26.5 °C."]],
  ["Tuning", ["Grid search on 12 tuning days that are not evaluation days.", "Gains: the lowest RMSE with actuator movement ≤ 1 %/step.",
    "Schedule: the least energy with a daily mean ≥ 22 °C and a minimum ≥ 18 °C on every tuning day."]]];
  cols8.forEach(([h, items], i) => {
    const x = L + i * 4.0;
    seg(s, x, 2.55, x + 3.7, 2.55, { color: P.terra, width: 2 }, "rule");
    text(s, h, { x, y: 2.68, w: 3.7, h: 0.45, fontFace: HEAD, fontSize: 20, color: C.text2 });
    text(s, items.map((t, j) => ({ text: t, options: { bullet: true, breakLine: j < items.length - 1, paraSpaceAfter: 6 } })),
      { x, y: 3.2, w: 3.7, h: 2.3, fontSize: 12 });
  });
  // the day/night schedule
  const sx = (h) => L + 0.9 + (CW - 1.1) * h / 24, sy = (t) => 6.6 - (t - 20) * 0.22;
  seg(s, sx(0), sy(20), sx(24), sy(20), { color: P.stone, width: 0.75 }, "schedule axis");
  poly(s, [[sx(0), sy(20.5)], [sx(6.5), sy(20.5)], [sx(6.5), sy(24.5)], [sx(18.5), sy(24.5)], [sx(18.5), sy(20.5)], [sx(24), sy(20.5)]],
    { color: P.terra, width: 2 }, "day night schedule");
  mono(s, "20.5 °C", { x: L, y: sy(20.5) - 0.15, w: 0.85, h: 0.25, fontSize: 9, color: C.accent2 });
  mono(s, "24.5 °C", { x: L, y: sy(24.5) - 0.15, w: 0.85, h: 0.25, fontSize: 9, color: C.accent2 });
  mono(s, "tuned schedule: night 20.5 °C, day 24.5 °C, switched when the sun rises above 20 W/m² (times illustrative)",
    { x: sx(7.0), y: sy(24.5) + 0.12, w: sx(18.2) - sx(7.0), h: 0.45, fontSize: 9, color: C.text1 });
  s.addNotes("The PID baseline. It computes the heater from the temperature error, with anti-windup; a second loop opens the vents, and an interlock keeps them closed while heating. There are three variants for the three goals, including a day/night schedule for temperature integration, which the sun switches. All gains and the schedule were tuned by grid search on separate tuning days: the gains for the lowest error at a limited actuator movement, the schedule for the least energy that still meets the daily-mean requirement. The sketch at the bottom shows the tuned schedule; the switching times depend on the day.");

  // 9 · NN-MPC
  s = slide("REPORT");
  chip(s, "2.6 · NN-MPC controller");
  s.addText("NN-MPC: minimise a cost over the plan, apply the first step", { placeholder: "title" });
  rect(s, L, 1.6, CW, 0.62, P.haze, "cost band");
  mono(s, "J = Σ_k [ α·E(u_k) + β·D(T_k) ] + γ·Σ_blocks |u_b − u_{b−1}|²    (+ TI term)",
    { x: L + 0.2, y: 1.6, w: CW - 0.4, h: 0.62, fontSize: 15, valign: "middle", align: "center" });
  table(s, [["Objective", "D(T)", "Horizon", "Use"],
    [{ text: "track", options: { fontFace: MONO } }, "(T − 22)²", "1 h, 12 steps", "hold 22 °C"],
    [{ text: "band", options: { fontFace: MONO } }, "(outside 21–23 °C)²", "1 h", "comfort band"],
    [{ text: "ti", options: { fontFace: MONO } }, "(outside 18–27 °C)², β = 100", "6 h, 12 blocks of 30 min", "daily mean ≥ 22 °C"]],
  { x: L, y: 2.55, w: 6.6, colW: [1.1, 2.3, 1.9, 1.3], fontSize: 12, rowH: 0.42 });
  text(s, [{ text: "Temperature integration (TI) [19]: ", options: { bold: true } },
    { text: "plants respond to the daily mean. TI term λ·max(0, 22 − T̄_day)², λ = 2000; T̄_day averages the temperatures measured since midnight and those predicted for the rest of today; beyond the horizon counts as 22 °C." }],
  { x: L, y: 4.5, w: 6.6, h: 1.3, fontSize: 12 });
  mono(s, "The PID schedule meets the same daily-mean requirement.", { x: L, y: 5.85, w: 6.6, h: 0.3, fontSize: 10, color: C.accent3 });
  const mx = 7.85, mw = R - mx;
  const rows9 = [["Weights", "α = 1/kWh, β = 10/°C² as in the plan; γ by the PID's 1 % rule. 30-min blocks keep TI at 24 variables."],
    ["Optimiser", "SLSQP, bounds 0–100 %; exact gradient from the network rebuilt in CasADi."],
    ["Forecast", "ideal: the future weather travels in the MQTT message."],
    ["Offset-free", "30 % of each one-step error is added to a bias (≤ ±0.5 °C per step), which is added to the prediction."],
    ["Interlock", "as in the PID: no venting while heating."]];
  rows9.forEach(([k, v], i) => {
    const y = 2.55 + i * 0.82;
    seg(s, mx, y, R, y, { color: P.stone, width: 0.5 }, "rule");
    mono(s, k.toUpperCase(), { x: mx, y: y + 0.08, w: 1.45, h: 0.3, fontSize: 10, bold: true, color: C.accent1 });
    text(s, v, { x: mx + 1.5, y: y + 0.06, w: mw - 1.5, h: 0.75, fontSize: 12 });
  });
  s.addNotes("Every five minutes the NN-MPC minimises a cost over a plan of heater and vent levels: energy, a discomfort term that depends on the goal, and a smoothness term weighted by gamma. Only the first step is applied, and the problem is solved again five minutes later. The three objectives differ only in the discomfort term and the horizon: one hour to hold 22 degrees or a band, six hours with 30-minute blocks for temperature integration, where the daily mean must reach 22 degrees. SLSQP gets exact gradients from a CasADi copy of the network; the forecast is ideal, and a bias term corrects the network's offset.");

  // 10 · Experiment design
  s = slide("REPORT");
  chip(s, "2.7 · Experiment design and metrics");
  s.addText("Experiment: 27 days, controllers paired by goal", { placeholder: "title" });
  const groups = [[4, "4 standard", "Texcoco 14 Sep + 3 synthetic, seed 0 (the midterm days)", P.forest],
    [9, "9 synthetic", "summer, winter, spring profiles, seeds 1–3", P.sage],
    [2, "2 Texcoco", "16 and 17 Sep 2025", P.terra],
    [12, "12 Kyrgyz 2024", "4 cities × January, April, July", P.ink]];
  let gx = L;
  const per = CW / 27;
  groups.forEach(([n, t, d, col]) => {
    const w = n * per;
    rect(s, gx, 1.65, w - 0.03, 0.55, col, t + " segment");
    mono(s, t, { x: gx + 0.08, y: 1.65, w: w - 0.12, h: 0.55, fontSize: n < 3 ? 9.5 : 12, bold: true, color: C.background1, valign: "middle" });
    mono(s, d, { x: gx, y: 2.3, w: w - 0.06, h: 0.5, fontSize: 9, color: C.text1 });
    gx += w;
  });
  const cols10 = [["Warm start", ["7 days of the same weather with a thermostat at the controller's own set-point; otherwise one controller would get the floor's stored heat for free.", "TI controllers start at 22 °C."]],
  ["Pairs with the same goal", ["Hold 22 °C: pid_heat_vent / nn_mpc", "Band 21–23 °C: pid_band / nn_mpc_band; band 21.5–23 °C", "TI: pid_ti / nn_mpc_ti",
    "Reference only: PID 22 °C vs NN-MPC band (unequal comfort); TI vs PID 22 °C"]],
  ["Metrics and statistics", ["Energy; RMSE from 22 °C split into cold and warm side; hours in 21–23 °C; degree-hours; Σ|Δu|; TI shortfall and limits; heater saturation; compute time",
    "Bootstrap 95 % CI of the mean daily difference (5000 resamples) [20]; days won", "Heater ≥ 99 % for over 1 h: the day is left out of energy totals"]]];
  cols10.forEach(([h, items], i) => {
    const x = L + i * 4.0;
    seg(s, x, 3.05, x + 3.75, 3.05, { color: P.forest, width: 1.5 }, "rule");
    text(s, h, { x, y: 3.17, w: 3.75, h: 0.4, fontFace: HEAD, fontSize: 18, color: C.text2 });
    text(s, items.map((t, j) => ({ text: t, options: { bullet: true, breakLine: j < items.length - 1, paraSpaceAfter: 5 } })),
      { x, y: 3.65, w: 3.75, h: 2.75, fontSize: 11.5 });
  });
  mono(s, "Real time: the 4 standard days of the six main controllers ran over MQTT, one at a time, on an idle PC. All other runs were parallel direct calls.",
    { x: L, y: 6.5, w: CW, h: 0.35, fontSize: 10, color: C.accent3 });
  s.addNotes("The experiment. 27 days in four groups, from synthetic profiles to real Kyrgyz weather; none were used for training or tuning. Before each run every controller is warm-started for seven days at its own set-point, so neither inherits stored heat from the other. Controllers are compared in pairs with the same goal; pairs with unequal comfort are shown for reference only. Differences are paired per day with a bootstrap confidence interval, and a day on which the heater saturates is left out of the energy totals, because it shows the heater's limit, not the controller's. Compute times come only from the sequential MQTT runs.");

  // ======================= 3 IMPLEMENTATION =======================
  section("3 Implementation");

  // 11 · Environment, stages, run, verification
  s = slide("REPORT");
  chip(s, "3.1–3.3, 3.5–3.6 · Environment, stages, verification");
  s.addText("Implementation: Python, eight stages, 61 tests", { placeholder: "title" });
  label(s, "3.1 Environment", L, 1.6, 4);
  table(s, [["Package", "Use"], ["Python 3.14 (venv)", "everything"], ["NumPy, pandas, SciPy", "data, SLSQP"],
    ["PyTorch", "the network"], ["CasADi", "gradients"], ["Mosquitto, paho-mqtt", "MQTT"], ["Open-Meteo", "weather"],
    ["Matplotlib · pytest", "figures · tests"]], { x: L, y: 1.92, w: 3.8, colW: [2.15, 1.65], fontSize: 11, rowH: 0.3 });
  label(s, "3.3 Stages", 4.95, 1.6, 4);
  const stages = [["Data, emulator", "analysis, emulator, calibration, profiles, MQTT node"], ["Network", "training data, two variants, training, actuator check"],
    ["PID, setup", "variants, grid tuning, warm start, metrics"], ["NN-MPC", "CasADi network, γ tuning, MQTT runs, compute time"],
    ["Real weather", "Open-Meteo, Kyrgyz profiles, retraining"], ["Comparison", "27 days, band and TI, schedule, statistics, horizons"],
    ["Validation", "cross-validation, ±30 % sensitivity, rollouts"], ["Results", "tables, report, presentations"]];
  stages.forEach(([h, d], i) => {
    const y = 1.92 + i * 0.37;
    mono(s, String(i + 1), { x: 4.95, y, w: 0.3, h: 0.3, fontSize: 11, bold: true, color: C.accent1 });
    text(s, [{ text: h + "  ", options: { bold: true } }, { text: d }], { x: 5.25, y: y - 0.01, w: 3.95, h: 0.34, fontSize: 10.5 });
  });
  label(s, "3.6 Verification", 9.45, 1.6, 4);
  big(s, "61", 9.45, 1.85, 1.2, 40, C.accent1);
  text(s, "automated tests", { x: 10.6, y: 2.2, w: 2.0, h: 0.3, fontSize: 13, bold: true });
  text(s, "data flags · emulator physics and energy · Open-Meteo parsing · network shapes, gradients, limits · PID anti-windup and schedule · metrics on a hand-made log · CasADi = PyTorch · every NN-MPC gradient = finite differences · TI across midnight · warm start · evaluation days ≠ tuning days",
    { x: 9.45, y: 2.6, w: 3.13, h: 2.0, fontSize: 10.5 });
  text(s, "A lockstep MQTT run gives exactly the commands of a direct run; all 24 MQTT runs received 288 of 288 commands.",
    { x: 9.45, y: 4.6, w: 3.13, h: 0.8, fontSize: 10.5, bold: true, color: C.accent1 });
  label(s, "3.5 How to run", L, 5.0, 4);
  code(s, [
    "pip install -r requirements.txt; python scripts/check_env.py; python -m pytest tests   # 61 tests",
    "python scripts/calibrate_emulator.py --cv   # then prepare_training_data.py, train_surrogate.py",
    "python scripts/tune_pid.py                  # then tune_pid_ti.py, tune_mpc.py",
    "python scripts/run_comparison.py            # 27 days x all controllers, MQTT, statistics (~20 min)",
    "python scripts/run_controller.py --controller nn_mpc                # live demo, terminal 1",
    "python scripts/run_emulator.py --warm --forecast 12 --interval 0.2  # terminal 2",
  ], L, 5.3, 8.45, 1.45, 9, "run commands");
  s.addNotes("The implementation is plain Python: PyTorch for the network, CasADi for exact gradients, SciPy for the optimiser and Mosquitto for MQTT. It was built in eight stages, from the data and the emulator to the results. Sixty-one automated tests check the physics, the network, the PID, the metrics and that every gradient of the NN-MPC equals finite differences; a lockstep MQTT run gives exactly the same commands as a direct run. The box shows the commands to install, test, reproduce the comparison and start the live two-terminal demo.");

  // 12 · Code
  s = slide("REPORT");
  chip(s, "3.4 · Code snippets");
  s.addText("Code: the NN-MPC cost in CasADi and one optimisation step", { placeholder: "title" });
  label(s, "Cost over the horizon, with control blocks and the TI term", L, 1.58, 7);
  code(s, [
    "for k in range(N):",
    "    b = k // self.block                   # level of block b, held for `block` steps",
    "    uk = x[2 * b:2 * b + 2]",
    "    s = self._step(ca.vertcat(s, uk * self.u_max, w[k * n_w:(k + 1) * n_w]))",
    "    if k < self.bias_steps:",
    "        s = ca.vertcat(s[0] + d, s[1:])   # offset-free correction",
    "    if k % self.block == 0:               # a new actuator level starts here",
    "        J += self.gamma * ca.sumsqr(uk - last) * (first if k == 0 else 1)",
    "        last = uk",
    "    J += self.alpha * ca.dot(uk, self.kwh) + self.beta * self._deviation(s[0])",
    "    t_sum += mask[k] * s[0]               # predicted temperatures still today",
    "if self.objective == \"ti\":",
    "    mean = (past_sum + t_sum) / n_req     # measured since midnight + predicted",
    "    J += self.ti_weight * ca.fmax(self.ti_mean - mean, 0) ** 2",
  ], L, 1.9, 7.05, 3.5, 10.5, "cost code", 1.3);
  caption(s, "src/controllers/controller_nn_mpc.py (abridged: set-up and return lines omitted, comments shortened)", L, 5.48, 7);
  const cx = 8.1, cw = R - cx;
  label(s, "One step: optimise, interlock, apply", cx, 1.58, 5);
  code(s, [
    "res = minimize(self.cost, self.plan, args=...,",
    "               jac=True, method=\"SLSQP\",",
    "               bounds=[(0.0, 1.0)] * (2 * self.n_blocks))",
    "plan = np.clip(res.x, 0.0, 1.0).reshape(self.n_blocks, 2)",
    "if self.interlock:   # no ventilation while heating",
    "    plan[plan[:, 0] > INTERLOCK_LEVEL, 1] = 0.0",
    "heater, vent = plan[0] * self.u_max",
  ], cx, 1.9, cw, 1.65, 9.5, "step code");
  caption(s, "same file (arguments and options abridged)", cx, 3.65, cw);
  const notes12 = [["jac=True", "the cost returns its exact CasADi gradient"], ["plan[0]", "only the first block is applied"],
    ["bounds", "heater and vents stay within 0–100 %"]];
  notes12.forEach(([k, v], i) => {
    const y = 4.2 + i * 0.55;
    mono(s, k, { x: cx, y, w: 1.35, h: 0.3, fontSize: 11, bold: true, color: C.accent1 });
    text(s, v, { x: cx + 1.4, y: y - 0.02, w: cw - 1.4, h: 0.4, fontSize: 12 });
  });
  s.addNotes("Two pieces of the NN-MPC code. On the left, the cost: the network is chained over the horizon; each actuator level is held for a block of steps; the first steps get the offset-free bias; every new block pays the smoothness term; each step pays energy and discomfort; and for temperature integration the predicted temperatures that still belong to today enter the daily mean. On the right, one control step: SLSQP with the exact gradient, the interlock, and only the first block is applied.");

  // ======================= 4 RESULTS =======================
  section("4 Results and Discussion");

  // 13 · Emulator valid (Figure 1)
  s = slide("REPORT");
  chip(s, "4.1 · Is the emulator valid?");
  s.addText("The emulator: 2.14 °C on the week, 2.32 °C on held-out days", { placeholder: "title" });
  const top = await sharp(FIG("fig03_calibration.png")).extract({ left: 0, top: 0, width: 1820, height: 715 }).png().toBuffer();
  const f1w = 7.25, f1h = f1w * 715 / 1820;
  s.addImage({ data: "image/png;base64," + top.toString("base64"), x: L, y: 1.55, w: f1w, h: f1h,
    altText: "Figure 1, top two panels: measured and emulated air temperature and humidity over the real week", objectName: "Figure 1 top panels" });
  caption(s, "Figure 1, top two of its six panels (air temperature, humidity). Measured (grey) and emulated (red) climate over the real week, heater and vents off; outdoor air dashed.",
    L, 1.55 + f1h + 0.08, f1w, 0.45);
  const ex = 8.35, ew = R - ex;
  label(s, "Calibration on the week · 1789 points", ex, 1.58, 6);
  table(s, [["Variable", "RMSE", "R²"], ["Air temperature", "2.14 °C", "0.90"], ["Humidity", "4.97 %RH", "0.90"], ["VPD", "0.42 kPa", "0.84"],
    ["Soil temperature", "0.36 °C", "0.94"], ["Soil moisture", "2.74 %", "0.70"], ["PPFD", "46 µmol/m²/s", "0.67"]],
  { x: ex, y: 1.9, w: ew, colW: [1.85, 1.5, ew - 3.35], fontSize: 11.5, rowH: 0.3 });
  big(s, "2.16 → 2.32 °C", ex, 4.25, ew, 24, C.accent1);
  text(s, "mean per-day RMSE: days in the fit → days left out", { x: ex, y: 4.7, w: ew, h: 0.5, fontSize: 12 });
  label(s, "Cross-validation", L, 5.0, 4);
  text(s, [{ text: "Per-day RMSE 1.8–2.5 °C in the fit, 2.0–2.6 °C left out: 2.16 vs 2.32 °C on average, no over-fit.", options: { bullet: true, breakLine: true } },
    { text: "Parameters move ≤ ±20 % between folds, except the leakage (0.91–1.39×) and the floor capacity (0.41–1.21×).", options: { bullet: true, breakLine: true } },
    { text: "The ≈ 2 °C error is sunny-afternoon peaks a one-zone model with hourly weather cannot follow — the same for both controllers.", options: { bullet: true } }],
  { x: L, y: 5.3, w: f1w, h: 1.5, fontSize: 11.5, paraSpaceAfter: 4 });
  s.addNotes("Is the emulator valid? Figure 1 is the open-loop calibration over the measured week, with heater and vents off: the simulated temperature, humidity, VPD, light and soil follow the measurements, with a temperature error of 2.14 degrees and R squared 0.90. Leaving each day out of the fit raises the error only from 2.16 to 2.32 degrees, so the model does not over-fit. The remaining error is the sunny-afternoon peaks, and it affects both controllers equally.");

  // 14 · Plausible and robust
  s = slide("REPORT");
  chip(s, "4.1 · Plausibility and sensitivity");
  s.addText("Plausible parameters, robust conclusions", { placeholder: "title" });
  label(s, "Plausibility", L, 1.58, 4);
  table(s, [["Parameter", "Value", "Reference", "Verdict"],
    ["Cover loss (fit)", "9.22 W/(m²·K) of floor", "single film 7.4–9.3 per floor m² [16], [17]", "plausible"],
    ["Leakage (fit)", "0.46 1/h", "0.5–4 1/h [21]", "plausible"],
    ["Air-node capacity (fit)", "128 kJ/(m²·K)", "air alone 3.6", "includes plants, structure"],
    ["Floor store (fit)", "2.48 MJ/(m²·K)", "≈ 1 m of moist soil", T("high → sensitivity")],
    ["Solar gain (fit)", "44 %", "transmission 60–80 %", "plausible"],
    ["Ventilation (assumed)", "30 air changes/h", "design ≈ 60/h [18]", "conservative"],
    ["Heater (assumed)", "500 W/m²", "U·ΔT ≈ 470 at −26.6 °C", "consistent"]],
  { x: L, y: 1.9, w: 6.75, colW: [1.75, 1.6, 2.1, 1.3], fontSize: 10.5, rowH: 0.42 });
  label(s, "Sensitivity · ±30 % in the emulator only · 4 days", 7.85, 1.58, 5);
  table(s, [["Emulator change", "Hold 22 °C: NN-MPC vs PID", "TI: NN-MPC vs schedule"],
    ["nominal", "+0.39 %", "−13.2 %"], ["heater ×0.7 / ×1.3", "+0.38 / +0.42 %", "−13.3 %* / −13.0 %"],
    ["ventilation ×0.7 / ×1.3", "+0.37 / +0.46 %", "−13.2 / −13.5 %"], ["floor capacity ×0.7 / ×1.3", "+0.38 / +0.39 %", "−13.2 / −13.4 %"],
    ["cover loss ×0.7 / ×1.3", "+0.57 / +0.24 %", "−13.1 / −13.2 %"]],
  { x: 7.85, y: 1.9, w: R - 7.85, colW: [1.75, 1.5, R - 7.85 - 3.25], fontSize: 10.5, rowH: 0.42 });
  caption(s, "* The weaker heater saturates the PID schedule's morning jump for 1.1–1.25 h on 2 days; with the saturation rule the saving is −26 %.",
    7.85, 4.6, R - 7.85, 0.45);
  seg(s, L, 5.55, R, 5.55, { color: P.stone, width: 0.5 }, "rule");
  text(s, "Neither conclusion changes sign. With a 30 % model mismatch the NN-MPC keeps the daily mean within 0.02 °C of 22 °C. The cover loss changes the absolute energy by ±21 %, but not the comparison.",
    { x: L, y: 5.7, w: CW, h: 0.8, fontSize: 15, fontFace: HEAD, color: C.text2 });
  s.addNotes("The fitted parameters are in the ranges of the references, apart from the floor store, which is high, so it was part of the sensitivity test. Changing the heater, ventilation, floor capacity or cover loss by 30 percent in the emulator only, while the NN-MPC keeps its original network, leaves both conclusions unchanged: about plus 0.4 percent at a fixed set-point and minus 13 percent with temperature integration on these four days. The absolute energy moves, the comparison does not.");

  // 15 · Surrogate
  s = slide("REPORT");
  chip(s, "4.2 · Surrogate network");
  s.addText("Network: 0.049 °C at 5 min; retraining halved the 1-h error", { placeholder: "title" });
  table(s, [["Temperature RMSE", "5 min", "1 h (chained)", "\"No change\", 1 h"],
    ["Emulator test days", W("0.049 °C"), "0.51 °C", "2.19 °C"], ["Kyrgyz emulator days", "", "0.60 °C", ""],
    ["Real days (14, 17 Sep)", "0.42 °C", "2.13 °C", "3.05 °C"]],
  { x: L, y: 1.6, w: 6.3, colW: [2.1, 1.2, 1.4, 1.6], fontSize: 11.5, rowH: 0.36 });
  const b15 = [["Target met:", " 0.049 °C at 5 min against < 0.5 °C."],
    ["1 h is higher than at the midterm", " (0.27 °C): the test set now includes heated houses and Kyrgyz winters."],
    ["Actuator check:", " each of 4 actions held 1 h in 4 situations moves the temperature the same way as the emulator in all 12 cases with an actuator on; largest error 0.70 °C."],
    ["Speed:", " a 1-h rollout takes ≈ 2 ms."]];
  text(s, b15.map(([h, d], i) => [{ text: h, options: { bold: true, bullet: true } }, { text: d, options: { breakLine: i < b15.length - 1 } }]).flat(),
    { x: L, y: 3.25, w: 6.3, h: 3.2, fontSize: 12, paraSpaceAfter: 6 });
  s.addChart(pres.charts.BAR, [
    { name: "Cold-start training (earlier)", labels: ["1 h", "3 h", "6 h", "12 h"], values: [0.97, 1.48, 1.41, 1.60] },
    { name: "Warm-start training (current)", labels: ["1 h", "3 h", "6 h", "12 h"], values: [0.42, 0.73, 0.96, 2.25] },
  ], { x: 7.35, y: 1.5, w: 5.23, h: 4.4, barDir: "col", barGrouping: "clustered", barGapWidthPct: 70, chartColors: [P.stone, P.forest],
    showValue: true, dataLabelPosition: "outEnd", dataLabelFormatCode: "0.00", dataLabelFontFace: MONO, dataLabelFontSize: 10, dataLabelColor: P.ink,
    catAxisLabelFontFace: "+mn-lt", catAxisLabelFontSize: 12, catAxisLabelColor: P.ink, catAxisLineColor: P.stone,
    valAxisHidden: true, valAxisMinVal: 0, valAxisMaxVal: 2.6, valGridLine: { style: "none" }, catGridLine: { style: "none" },
    showLegend: true, legendPos: "b", legendFontFace: "+mn-lt", legendFontSize: 11, legendColor: P.ink,
    showTitle: true, title: "Closed loop, 324 starts: temperature RMSE at the horizon's end, °C", titleFontFace: "+mn-lt", titleFontSize: 12, titleColor: P.ink,
    objectName: "Closed-loop RMSE by horizon chart" });
  mono(s, "The first network missed the hidden warm floor (bias −0.84 °C at 1 h); retraining on warm-start days cut it to −0.24 °C. Beyond 6 h the error grows fast, so a 12-h TI horizon was rejected.",
    { x: 7.35, y: 6.0, w: 5.23, h: 0.75, fontSize: 9.5, color: C.text1 });
  s.addNotes("The network predicts five minutes ahead with 0.049 degrees error, ten times inside the target. Chained over an hour the error is about half a degree on emulator days and two degrees on the real days, which still beats the naive no-change forecast. The chart is the closed-loop check on 324 starts from the PID runs: the first network, trained on cold starts, missed the warm floor; retraining on warm-start days roughly halved the error up to six hours. Beyond six hours the error grows quickly, which is why the temperature-integration horizon stays at six hours.");

  // 16 · Tuning
  s = slide("REPORT");
  chip(s, "4.3 · Controller tuning");
  s.addText("Tuning: a PI for the PID, γ = 30 for the NN-MPC", { placeholder: "title" });
  label(s, "PID · heater / vents", L, 1.58, 4);
  big(s, "Kp 120 · Ki 4 · Kd 0", L, 1.85, 6.0, 26, C.accent2);
  mono(s, "heater Kp 120 %/°C, Ki 4 %/(°C·min); vents Kp 100, Ki 4", { x: L, y: 2.35, w: 6, h: 0.3, fontSize: 10, color: C.accent3 });
  const b16 = ["Grid: 96 heater combinations (Kp 10–400, Ki 0.1–4, Kd 0 or 100) and 16 for the vents.",
    "The optimum is flat: 20 of 54 admissible combinations are within 0.05 °C of the best.",
    "Kd does not help (its best is 0.003 °C worse), so the controller is a PI.",
    "The plan's gains 2 / 0.1 / 0.5 are too weak: 1 °C of error asks for 2 % heat while a winter night needs 50–80 %, so the air fell below 17.5 °C. The tuned loop holds 22 °C with 0.06 °C RMSE."];
  text(s, b16.map((t, i) => ({ text: t, options: { bullet: true, breakLine: i < b16.length - 1 } })),
    { x: L, y: 2.8, w: 5.9, h: 3.4, fontSize: 12.5, paraSpaceAfter: 6 });
  const gx0 = 7.25, gw = R - gx0;
  label(s, "NN-MPC smoothing weight γ", gx0, 1.58, 5);
  const g = (v) => W(v);
  table(s, [["γ", "0", "1", "3", "10", g("30"), "100", "300"],
    [{ text: "movement, %/step", options: { fontSize: 9.5 } }, "2.85", "1.67", "1.35", "1.20", g("0.85"), "0.75", "0.70"],
    [{ text: "energy, kWh/day", options: { fontSize: 9.5 } }, "308.5", "308.7", "310.2", "310.6", g("311.0"), "313.0", "316.2"]],
  { x: gx0, y: 1.9, w: gw, colW: [1.25, ...Array(7).fill((gw - 1.25) / 7)], fontSize: 10.5, rowH: 0.38, align: "center" });
  text(s, "γ = 30 is the smallest value within the 1 %/step rule; smoothing costs 0.8 % energy.",
    { x: gx0, y: 3.2, w: gw, h: 0.6, fontSize: 12.5 });
  seg(s, gx0, 4.1, R, 4.1, { color: P.stone, width: 0.5 }, "rule");
  label(s, "PID schedule for temperature integration", gx0, 4.25, 6);
  big(s, "20.5 / 24.5 °C", gx0, 4.55, gw, 26, C.accent2);
  text(s, "night / day: the cheapest valid point of 72, at 298.1 kWh/day against 302.7 for a constant 22 °C (−1.5 %).",
    { x: gx0, y: 5.12, w: gw, h: 0.8, fontSize: 12.5 });
  s.addNotes("Tuning. The PID gains came from a grid of 96 combinations; the optimum is flat, and the derivative term did not help, so the tuned controller is a PI. The gains from the original plan were far too weak for a winter night. For the NN-MPC the smoothing weight gamma was set by the same rule as the PID, at most one percent actuator movement per step, which gives gamma 30 at a cost of 0.8 percent energy. The best fixed day/night schedule for temperature integration is 20.5 degrees at night and 24.5 by day, already 1.5 percent cheaper than a constant 22.");

  // 17 · Hold 22 °C (Figure 2)
  s = slide("REPORT");
  chip(s, "4.4 · Holding a fixed set-point");
  s.addText("Hold 22 °C: the same energy, a steadier climate", { placeholder: "title" });
  const f2 = await figure(s, FIG("fig09_energy_overview.png"), L, 1.55, 7.2, 4.45, "Figure 2: total energy of each pair of controllers");
  caption(s, "Figure 2. Total energy of each pair with the same goal over the same 26 days (the heater-saturated day left out). Only temperature integration separates the controllers.",
    L, 1.55 + f2.h + 0.12, 7.2, 0.45);
  const hx = 8.45, hw = R - hx;
  label(s, "27 days · NN-MPC vs PID, both at 22 °C", hx, 1.58, 5);
  const hold = [["+0.47 %", "energy", "7761 vs 7725 kWh; lower on 6 of 27 days; CI +0.9…+1.9 kWh/day", C.text1],
    ["−26 %", "cold-side RMSE", "0.029 vs 0.040 °C", C.accent1],
    ["+5.1 %", "hours in 21–23 °C", "493.9 vs 470.0 of 648 h", C.accent1],
    ["−24 %", "heater movement", "3337 vs 4372 %; vents +60 % (5937 vs 3720 %)", C.accent1]];
  hold.forEach(([v, h, d, col], i) => stat(s, hx, 1.85 + i * 1.25, hw, v, h, d, col, 28));
  s.addNotes("The first result: holding 22 degrees. Figure 2 shows the total energy of each pair of controllers with the same goal. With a fixed set-point or a fixed band the bars are equal; only temperature integration separates them. At 22 degrees the NN-MPC uses 0.47 percent more energy and is lower on only 6 of 27 days. Its advantage is the quality of control: a quarter smaller error on the cold side, five percent more hours in the comfort band and a quarter less heater movement, paid for with more vent movement.");

  // 18 · Why nothing to save
  s = slide("REPORT");
  chip(s, "4.4 · Why there is nothing to save");
  s.addText("Why a fixed set-point leaves nothing to save", { placeholder: "title" });
  text(s, "At 22 °C the heater replaces UA·(22 − T_out) minus the sun, whatever the controller. The PID is below 22 °C by only 7.5 °C·h over 27 days:",
    { x: L, y: 1.6, w: 6.3, h: 0.95, fontSize: 14 });
  rect(s, L, 2.7, 6.3, 0.95, P.haze, "bound band");
  mono(s, "7.5 °C·h × 0.97 kW/K ≈ 7 kWh ≈ 0.1 %", { x: L + 0.2, y: 2.7, w: 5.9, h: 0.95, fontSize: 19, bold: true, color: C.accent1, valign: "middle" });
  mono(s, "the most any controller could save", { x: L, y: 3.72, w: 6.3, h: 0.3, fontSize: 10, color: C.accent3 });
  const b18 = ["The NN-MPC holds tighter and vents earlier, because it sees the sun coming. Its extra ≈ 36 kWh are ≈ 19 kWh of heat and ≈ 16 kWh of fans; in summer it uses 6–8 % more, mostly fans.",
    "Per day the difference runs from −0.04 % (winter) to +8 % (synthetic summer); on one winter day 503.7 vs 503.4 kWh.",
    "Other bands: 21–23 °C +0.49 % energy (−29 % degree-hours below 21 °C, −23 % heater movement); 21.5–23 °C +0.37 %."];
  text(s, b18.map((t, i) => ({ text: t, options: { bullet: true, breakLine: i < b18.length - 1 } })),
    { x: L, y: 4.2, w: 6.3, h: 2.6, fontSize: 12, paraSpaceAfter: 6 });
  const qx = 7.55, qw = R - qx;
  label(s, "Energy against comfort · 27 days", qx, 1.58, 5);
  table(s, [["Set-point", "22 °C", "21.5 °C", "21 °C"], ["PID", "7725 kWh (7.5)", "7330 kWh (207)", "6950 kWh (406)"],
    ["NN-MPC tracking", "7761 kWh (6.7)", "7392 kWh (236)", "7031 kWh (465)"], ["NN-MPC band to 23 °C", "", "7357 kWh (208)", "6984 kWh (413)"]],
  { x: qx, y: 1.9, w: qw, colW: [1.55, 1.15, 1.17, qw - 3.87], fontSize: 10.5, rowH: 0.45 });
  caption(s, "In brackets: degree-hours below 22 °C.", qx, 3.78, qw, 0.3);
  text(s, "Each 0.5 °C lower set-point saves ≈ 5 %, and at equal comfort the PID is at or below the NN-MPC.",
    { x: qx, y: 4.15, w: qw, h: 0.65, fontSize: 13, bold: true });
  rect(s, qx, 5.0, qw, 1.1, null, "unequal pair note", { color: P.terra, width: 1.25 });
  text(s, [{ text: "The plan-style pair is unequal. ", options: { bold: true, color: P.terra } },
    { text: "NN-MPC in the band vs PID at 22 °C gives −9.6 %, but its mean is 22.9 instead of 23.6 °C, with 413 instead of 7.5 °C·h below 22 °C. Shown for reference only." }],
  { x: qx + 0.15, y: 5.08, w: qw - 0.3, h: 0.95, fontSize: 12 });
  s.addNotes("Why is there nothing to save? At a fixed set-point the heater has to replace the heat lost through the cover, which depends on the temperature held, not on the controller. The tuned PID is below 22 degrees by only 7.5 degree-hours over all 27 days, which is worth about 7 kilowatt-hours, 0.1 percent. The NN-MPC's extra energy is heat for tighter control plus fans for earlier venting. Lowering the set-point does save energy, about 5 percent per half degree, but then the PID is at or below the NN-MPC at equal comfort. Comparing the NN-MPC in a band against the PID at 22 degrees would show almost 10 percent, but only by holding a cooler greenhouse.");

  // 19 · Temperature integration (Figure 3)
  s = slide("REPORT");
  chip(s, "4.5 · Temperature integration");
  s.addText("Temperature integration: the NN-MPC saves 10–13.5 %", { placeholder: "title" });
  label(s, "26 days · same requirement for both", L, 1.58, 5);
  big(s, "−10.1 %", L, 1.85, 4.3, 54, C.accent1);
  text(s, "vs the best day/night PID: lower on 25 of 26 days, 95 % CI −33.2…−18.4 kWh/day", { x: L, y: 2.85, w: 4.1, h: 0.75, fontSize: 13 });
  big(s, "−13.5 %", L, 3.75, 4.3, 38, C.text1);
  text(s, "vs the PID at 22 °C: lower on 26 of 26 days, CI −46.7…−25.1 kWh/day", { x: L, y: 4.45, w: 4.1, h: 0.75, fontSize: 13 });
  mono(s, "Requirement: daily mean ≥ 22 °C within 18–27 °C. Naryn, 9 Jan, left out of the energy totals: both TI controllers had the heater saturated (1.5 and 4 h).",
    { x: L, y: 5.45, w: 4.1, h: 1.05, fontSize: 9.5, color: C.accent3 });
  const f3 = await figure(s, FIG("fig14_savings_per_day.png"), 5.0, 1.45, R - 5.0, 5.0, "Figure 3: energy of NN-MPC relative to PID per day", "right");
  caption(s, "Figure 3. Energy of the NN-MPC relative to the PID on each day: holding 22 °C (left) and TI against the PID schedule (right). Negative = the NN-MPC uses less.",
    f3.x, 1.45 + f3.h + 0.06, R - f3.x, 0.42);
  s.addNotes("The second result: temperature integration. Here only the daily mean must be at least 22 degrees, with the air allowed between 18 and 27. Against the best fixed day/night PID the NN-MPC saves 10.1 percent, on 25 of 26 days, with a confidence interval far from zero; against the PID at a constant 22 degrees it saves 13.5 percent, on every day. Figure 3 shows each day: on the left, holding 22 degrees, the NN-MPC is slightly above the PID on most days; on the right, with temperature integration, it is below on all days but one, the hot Bishkek day in July with almost no heating.");

  // 20 · TI in numbers
  s = slide("REPORT");
  chip(s, "4.5 · Temperature integration in numbers");
  s.addText("Less energy, and the daily mean met every day", { placeholder: "title" });
  table(s, [["26 days (27 for comfort)", "PID schedule", "NN-MPC TI", "PID 22 °C"],
    ["Energy", "6627 kWh", W("5959 kWh"), "6892 kWh"],
    ["NN-MPC TI against it", W("−10.1 %, 25 of 26"), "", W("−13.5 %, 26 of 26")],
    ["Largest daily-mean shortfall", "0.126 °C", W("0.018 °C"), "0.017 °C"],
    ["Minimum temperature", "19.76 °C", T("17.85 °C"), "21.23 °C"],
    ["Degree-hours above 23 °C", "1265", W("1096"), "843"],
    ["Heater movement", "11 425 %", W("4362 % (−62 %)"), "4372 %"]],
  { x: L, y: 1.6, w: 6.95, colW: [2.35, 1.55, 1.6, 1.45], fontSize: 11, rowH: 0.37 });
  const b20 = ["The NN-MPC keeps the daily mean within 0.02 °C every day; the schedule misses it by up to 0.13 °C on 3 days, which favours the PID.",
    "The 18 °C limit is a steep penalty, not a hard constraint: touched on 13 of 27 days, by ≤ 0.15 °C (0.44 °C·h in total).",
    "Hours outside 18–27 °C are equal (84.1 vs 83.3 h): summer afternoons that no controller fixes without cooling."];
  text(s, b20.map((t, i) => ({ text: t, options: { bullet: true, breakLine: i < b20.length - 1 } })),
    { x: L, y: 4.4, w: 6.95, h: 2.3, fontSize: 12, paraSpaceAfter: 5 });
  const tx = 8.1, tw = R - tx;
  label(s, "By day group", tx, 1.58, 4);
  table(s, [["Group", "Days", "vs schedule", "vs 22 °C"], ["Standard", "4", "−11.5 %", W("−17.1 %")], ["Synthetic", "9", "−9.0 %", "−11.8 %"],
    ["Real Texcoco", "2", W("−35.8 %"), W("−47.7 %")], ["Kyrgyzstan 2024", "11", "−8.4 % (10 of 11)", "−10.6 % (11 of 11)"]],
  { x: tx, y: 1.9, w: tw, colW: [1.35, 0.6, 1.3, tw - 3.25], fontSize: 10.5, rowH: 0.4 });
  label(s, "Kyrgyz season", tx, 4.25, 4);
  table(s, [["Month", "Demand, kWh/day", "TI saving vs schedule"], ["January", "530–830", "1–3 %"],
    ["April", "180–420", "12–20 %"], ["July", "20–150", "12 % (Naryn), 36 % (Cholpon-Ata)"]],
  { x: tx, y: 4.57, w: tw, colW: [1.0, 1.35, tw - 2.35], fontSize: 10.5, rowH: 0.4 });
  s.addNotes("The numbers behind temperature integration. The NN-MPC uses 5959 kilowatt-hours against 6627 for the schedule, meets the daily mean more precisely, overheats less and moves the heater 62 percent less. Its weak point is the minimum: the 18-degree limit is a soft penalty and is undershot by up to 0.15 degrees. The saving depends on the sun: largest on the real Texcoco days and in spring and summer, only 1 to 3 percent in a cloudy Kyrgyz January. In April the saving is 19 percent in Bishkek, 20 in Cholpon-Ata, 18 in Osh and 12 in Naryn.");

  // 21 · Where the saving comes from (Figure 4)
  s = slide("REPORT");
  chip(s, "4.5 · Where the saving comes from");
  s.addText("The sun is free heat, and the NN-MPC knows when it comes", { placeholder: "title" });
  const f4 = await figure(s, FIG("fig13_ti_day_bishkek.png"), L, 1.5, 5.3, 4.75, "Figure 4: temperature integration, Bishkek 8 April 2024");
  caption(s, "Figure 4. Bishkek, 8 Apr 2024: the NN-MPC lets the night cool to 18 °C before the sun comes; the PID schedule heats to 24.5 °C at first light.",
    L, 1.5 + f4.h + 0.08, f4.w + 0.3, 0.45);
  const wx = L + f4.w + 0.5, ww = R - wx;
  const why = [["01", "Foresight", "It lets the night cool to 18 °C before a sunny day. The schedule jumps to 24.5 °C at first sun, runs the heater at 100 % at ≈ 06:30 and vents the surplus at noon."],
    ["02", "The schedule over-delivers", "It must be safe without knowing the weather: on sunny days its daily mean is 23.2–23.5 °C, against 22.4–22.6 °C for the NN-MPC."],
    ["03", "A cooler night loses less heat", ""]];
  why.forEach(([n, h, d], i) => {
    const y = 1.6 + i * 1.12;
    text(s, n, { x: wx, y, w: 0.7, h: 0.5, fontFace: HEAD, fontSize: 26, color: C.accent1 });
    text(s, h, { x: wx + 0.75, y: y + 0.03, w: ww - 0.75, h: 0.32, fontSize: 14, bold: true });
    if (d) text(s, d, { x: wx + 0.75, y: y + 0.36, w: ww - 0.75, h: 0.75, fontSize: 11.5 });
  });
  seg(s, wx, 4.55, R, 4.55, { color: P.stone, width: 0.5 }, "rule");
  label(s, "Example days · NN-MPC / schedule / PID 22 °C", wx, 4.65, 6);
  mono(s, "Texcoco, 14 Sep   85 / 123 / 153 kWh\nBishkek, 8 Apr   218 / 269 / 289 kWh", { x: wx, y: 4.95, w: ww, h: 0.55, fontSize: 12, bold: true });
  rect(s, wx, 5.65, ww, 0.8, null, "weakness note", { color: P.terra, width: 1.25 });
  text(s, [{ text: "Weakness: pre-heating at midnight. ", options: { bold: true, color: P.terra } },
    { text: "The NN-MPC heats to 24–25 °C, then cools to 18 °C before dawn: its 6-h horizon does not yet see the sun, and the rest of the day counts as 22 °C." }],
  { x: wx + 0.15, y: 5.71, w: ww - 0.3, h: 0.7, fontSize: 11 });
  s.addNotes("Where does the saving come from? Figure 4 is a real April day in Bishkek. Knowing the sun is coming, the NN-MPC lets the night cool to the 18-degree limit and lets the sun lift the mean; the fixed schedule heats to 24.5 degrees at dawn and vents the surplus at noon, so it over-delivers: a daily mean of over 23 degrees instead of 22.5. A cooler night also loses less heat. The figure also shows the weakness: at midnight the six-hour horizon does not yet see the sun, so the NN-MPC pre-heats and then cools again. A longer horizon would need a network that is accurate beyond six hours.");

  // 22 · Real time
  s = slide("REPORT");
  chip(s, "4.6 · Real-time operation");
  s.addText("Real time: every step far inside the 500 ms budget", { placeholder: "title" });
  table(s, [["Over MQTT (4 standard days)", "Mean", "95 % under", "Slowest", "Over 500 ms"],
    ["PID", "< 0.1 ms", "< 0.1 ms", "0.5 ms", "0"], ["NN-MPC, hold 22 °C (1 h)", "20.1 ms", "40.6 ms", "95 ms", "0"],
    ["NN-MPC, band (1 h)", "19.1 ms", "38.0 ms", "91 ms", "0"], ["NN-MPC, TI (6 h)", "102.6 ms", "223 ms", "372 ms", "0"]],
  { x: L, y: 1.6, w: 7.3, colW: [2.7, 1.1, 1.2, 1.1, 1.2], fontSize: 11, rowH: 0.37 });
  // latency scale
  const lsx = (ms) => L + 0.05 + 7.1 * ms / 500, ly = 5.35;
  seg(s, lsx(0), ly, lsx(500), ly, { color: P.ink, width: 2 }, "latency scale");
  [0, 100, 200, 300, 400].forEach((v) => {
    seg(s, lsx(v), ly - 0.07, lsx(v), ly + 0.07, { color: P.ink, width: 1 }, "tick");
    mono(s, String(v), { x: lsx(v) - 0.3, y: ly + 0.12, w: 0.6, h: 0.22, fontSize: 9, align: "center", color: C.accent3 });
  });
  seg(s, lsx(500), ly - 1.2, lsx(500), ly + 0.2, { color: P.terra, width: 2.5 }, "budget line");
  mono(s, "500 ms\nbudget", { x: lsx(500) - 1.2, y: ly - 1.2, w: 1.1, h: 0.5, fontSize: 11, bold: true, color: C.accent2, align: "right" });
  [[20.1, "20 ms", "mean, 1 h"], [102.6, "103 ms", "mean, TI 6 h"], [372, "372 ms", "slowest TI step"]].forEach(([v, a, b2]) => {
    s.addShape(pres.shapes.OVAL, { x: lsx(v) - 0.08, y: ly - 0.08, w: 0.16, h: 0.16, fill: { color: P.forest }, line: { color: P.forest, width: 0 }, objectName: "mark " + a });
    seg(s, lsx(v), ly - 0.1, lsx(v), ly - 0.55, { color: P.forest, width: 1 }, "mark stem");
    mono(s, a, { x: lsx(v) - 0.03, y: ly - 1.15, w: 1.3, h: 0.3, fontSize: 14, bold: true, color: C.accent1 });
    mono(s, b2, { x: lsx(v) - 0.03, y: ly - 0.85, w: 1.4, h: 0.25, fontSize: 9, color: C.text1 });
  });
  mono(s, "NN-MPC time per step over MQTT, ms (PC)", { x: L, y: ly + 0.42, w: 5, h: 0.25, fontSize: 10, color: C.accent3 });
  const rtx = 8.5, rtw = R - rtx;
  label(s, "Horizon · 4 standard days", rtx, 1.58, 5);
  table(s, [["Horizon", "0.5 h", "1 h", "2 h"], ["Energy, kWh", "891.1", "889.8", "890.3"], ["Time mean / max, ms", "7 / 24", "22 / 62", "81 / 291"]],
  { x: rtx, y: 1.9, w: rtw, colW: [1.6, ...Array(3).fill((rtw - 1.6) / 3)], fontSize: 10.5, rowH: 0.36 });
  const b22 = ["All runs received 288 of 288 commands.", "TI is 5× slower: the same 24 variables, but 72 chained network steps instead of 12.",
    "SLSQP did not converge in 100 iterations on 34 of 7776 TI steps (0.4 %); the best plan found was applied.",
    "A longer horizon does not change the energy at a fixed set-point, so 1 h is kept.",
    "Raspberry Pi 4: not available. The 1-h NN-MPC should fit; TI may need CasADi-generated C code."];
  text(s, b22.map((t, i) => ({ text: t, options: { bullet: true, breakLine: i < b22.length - 1 } })),
    { x: rtx, y: 3.15, w: rtw, h: 3.6, fontSize: 11, paraSpaceAfter: 5 });
  s.addNotes("Real time. Over MQTT the NN-MPC needs about 20 milliseconds per step with a one-hour horizon and about 100 with the six-hour horizon of temperature integration; the slowest step took 372 milliseconds, still under the 500 millisecond budget, and no command was missed. Temperature integration is five times slower because the network is chained 72 times instead of 12. A longer horizon does not help at a fixed set-point, so one hour is kept. All times are on a PC; a Raspberry Pi was not available, and that is a limitation.");

  // 23 · Plan criteria
  s = slide("REPORT");
  chip(s, "4.7 · Status against the plan's criteria");
  s.addText("Plan criteria: four met, two met in part", { placeholder: "title" });
  const met = (t) => ({ text: t, options: { bold: true, color: P.forest } });
  const part = (t) => ({ text: t, options: { bold: true, color: P.terra } });
  table(s, [["Criterion", "Target", "Result", "Status"],
    ["Network accuracy (5 min)", "< 0.5 °C", "0.049 °C", met("met")],
    ["Energy saving", "≥ 15 %", "fixed set-point +0.5 %; TI −10.1 % (schedule), −13.5 % (22 °C); standard −17.1 %, Texcoco −47.7 %", part("some day groups only")],
    ["Temperature RMSE", "≤ 1.0 °C", "cold side 0.03 °C; total 3.7 °C from summer without cooling", part("heating side")],
    ["Step time", "< 500 ms", "20 / 95 ms; TI 103 / 372 ms (PC)", met("met on PC")],
    ["Monitoring", "T, RH, VPD, light, soil", "logged every step", met("met")],
    ["Kyrgyz weather", "4 cities", "12 evaluation days 2024, 180 training days 2023", met("met")]],
  { x: L, y: 1.65, w: CW, colW: [2.6, 2.1, 5.0, CW - 9.7], fontSize: 12.5, rowH: 0.6 });
  mono(s, "Green: met. Terracotta: met in part. Values as in report section 4.7.",
    { x: L, y: 6.45, w: CW, h: 0.3, fontSize: 10, color: C.accent3 });
  s.addNotes("Against the plan's criteria: the network accuracy, the step time, the monitoring and the Kyrgyz weather are met, the step time on a PC. Two are met only in part. The 15 percent energy saving is reached on some day groups only: on the standard and the real Texcoco days, not on average. The one-degree RMSE holds on the heating side; the total error from 22 degrees is 3.7 degrees because of summer afternoons, which no controller can fix without cooling.");

  // 24 · Limitations
  s = slide("REPORT");
  chip(s, "4.8 · Limitations");
  s.addText("Limitations", { placeholder: "title" });
  const lim = [["One unheated week is the only real data", "One-zone emulator, assumed actuators. The validation supports the conclusions, but no field test was done."],
    ["The forecast is ideal", "A real forecast error would reduce the TI saving."],
    ["No noise or delays", "This favours the high PID gain."],
    ["The network learns the emulator", "2.1 °C error on real days at 1 h; weak beyond 6 h."],
    ["16 Sep is used twice", "It is both the network's validation day and an evaluation day."],
    ["TI limits are soft", "Up to 0.15 °C under 18 °C; the horizon causes the midnight pre-heating."],
    ["The TI baseline is a fixed schedule", "Not a rule-based controller with a forecast."],
    ["Compute times on a PC only", "No measurement on edge hardware."]];
  lim.forEach(([h, d], i) => {
    const x = L + (i % 2) * 6.05, y = 1.65 + Math.floor(i / 2) * 1.25;
    seg(s, x, y, x + 5.75, y, { color: P.stone, width: 0.5 }, "rule");
    mono(s, String(i + 1).padStart(2, "0"), { x, y: y + 0.12, w: 0.5, h: 0.3, fontSize: 12, bold: true, color: C.accent2 });
    text(s, h, { x: x + 0.6, y: y + 0.1, w: 5.15, h: 0.35, fontSize: 15, bold: true });
    text(s, d, { x: x + 0.6, y: y + 0.47, w: 5.15, h: 0.65, fontSize: 12 });
  });
  s.addNotes("The limitations, stated plainly. The only real data is one unheated week, so the actuators are assumed and there is no field test. The forecast is perfect, which flatters the NN-MPC; there is no sensor noise or delay, which flatters the high-gain PID. The network learns the emulator, not the real greenhouse. One real day is used both for validation and evaluation. The temperature-integration limits are soft, the TI baseline is a fixed schedule rather than a forecast-aware rule, and compute times were measured only on a PC.");

  // ======================= 5 CONCLUSION =======================
  section("5 Conclusion");

  // 25 · Conclusion
  s = slide("FOREST");
  label(s, "Report § 5.1 · Summary of findings", L, 0.55, 8, C.accent4);
  s.addText([{ text: "The NN-MPC's value lies in deciding", options: { breakLine: true } }, { text: "when to heat where the goal allows it,", options: { breakLine: true } },
    { text: "not in tracking a fixed set-point." }], { placeholder: "title" });
  const fin = [["Fixed set-point", "+0.5 % energy; ≤ 0.1 % possible for any controller. Better control: −26 % cold-side error, −24 % heater movement, +5 % hours in band."],
    ["Temperature integration", "−10.1 % vs the best day/night PID, −13.5 % vs the 22 °C PID; up to 36–48 % on sunny days, 1–3 % in cloudy winters."],
    ["Real time", "20 ms per step (103 ms for TI), within the 500 ms budget."]];
  fin.forEach(([h, d], i) => {
    const x = L + i * 3.95;
    seg(s, x, 3.65, x + 3.6, 3.65, { color: P.sage, width: 1 }, "rule");
    text(s, h, { x, y: 3.8, w: 3.6, h: 0.45, fontFace: HEAD, fontSize: 20, color: i === 1 ? C.accent4 : C.background1 });
    text(s, d, { x, y: 4.3, w: 3.6, h: 1.4, fontSize: 13, color: C.background2 });
  });
  mono(s, "All plan stages implemented, tested (61 tests) and connected over MQTT: emulator (2.1 °C, 2.3 °C held out, robust to ±30 %), Kyrgyz weather, network (0.049 °C at 5 min), PID baselines, NN-MPC with three objectives — compared on 27 days.",
    { x: L, y: 6.0, w: CW, h: 0.6, fontSize: 10.5, color: C.accent5 });
  s.addNotes("The conclusion of the report in one sentence: the NN-MPC's value lies in deciding when to heat, where the goal allows it, not in tracking a fixed set-point. At a fixed set-point the energy is set by physics, and the NN-MPC only controls more smoothly. With temperature integration its forecast saves about 10 percent against the best schedule, much more on sunny days and very little in cloudy winters. And it runs comfortably in real time. All stages of the plan were implemented, tested and connected over MQTT.");

  // 26 · Improvements
  s = slide("REPORT");
  chip(s, "5.2 · Potential improvements");
  s.addText("Next steps", { placeholder: "title" });
  const next = [["A network that estimates the hidden floor temperature", "LSTM or a state observer, for 12–24-h horizons"],
    ["A day/night tariff or a heat pump", "with a temperature-dependent COP: timing saves money even at a fixed set-point"],
    ["Forecast errors, sensor noise, actuator delays", "test the saving under realistic uncertainty"],
    ["Humidity and VPD in the cost", "plus cooling or shading"],
    ["A second model", "GreenLight [13], based on Vanthoor [12]"],
    ["A rule-based TI baseline with a forecast", "a stronger reference than a fixed schedule"],
    ["A measurement on a Raspberry Pi 4", "the edge budget on edge hardware"]];
  next.forEach(([h, d], i) => {
    const y = 1.6 + i * 0.73;
    seg(s, L, y, R, y, { color: P.stone, width: 0.5 }, "rule");
    text(s, String(i + 1), { x: L, y: y + 0.06, w: 0.6, h: 0.6, fontFace: HEAD, fontSize: 26, color: C.accent2 });
    text(s, h, { x: L + 0.75, y: y + 0.17, w: 6.2, h: 0.4, fontSize: 14, bold: true });
    text(s, d, { x: 7.85, y: y + 0.18, w: R - 7.85, h: 0.55, fontSize: 12.5 });
  });
  s.addNotes("Seven next steps, each answering a limitation: a network that tracks the hidden floor temperature to allow longer horizons; a tariff or heat pump, where the timing of heat saves money even at a fixed set-point; realistic forecast errors, noise and delays; humidity in the cost and cooling; a second greenhouse model; a forecast-aware rule-based baseline; and a measurement on a Raspberry Pi.");

  // ======================= 6 REFERENCES =======================
  section("6 References");

  // 27 · References
  s = slide("REPORT");
  chip(s, "6 · References");
  s.addText("References", { placeholder: "title" });
  const refs = ["devdope. Smart Greenhouse Climate Dataset. Kaggle.", "Open-Meteo. Historical Weather API.",
    "Rawlings, Mayne, Diehl. Model Predictive Control, 2nd ed. Nob Hill, 2017.", "Åström, Hägglund. Advanced PID Control. ISA, 2006.",
    "Pannocchia, Rawlings. Disturbance models for offset-free MPC. AIChE J. 49(2), 2003.", "Andersson et al. CasADi. Math. Prog. Comp. 11, 2019.",
    "Kraft. A software package for SQP. DFVLR-FB 88-28, 1988.", "Virtanen et al. SciPy 1.0. Nature Methods 17, 2020.",
    "Paszke et al. PyTorch. NeurIPS, 2019.", "Kingma, Ba. Adam. ICLR, 2015.", "Light. Mosquitto. JOSS 2(13), 2017.",
    "Vanthoor et al. A greenhouse climate model, Part 1. Biosyst. Eng. 110(4), 2011.", "Katzin et al. GreenLight. Biosyst. Eng. 194, 2020.",
    "Tetens. Über einige meteorologische Begriffe. Z. Geophys. 6, 1930.", "Hersbach et al. The ERA5 global reanalysis. QJRMS 146(730), 2020.",
    "ASAE EP406. Heating, Ventilating and Cooling Greenhouses.", "Both. Greenhouse Glazing. MSU / Rutgers extension.",
    "UF IFAS Extension. Fan Ventilation for Greenhouses, AE030.", "Körner, Challa. Improved temperature integration. Comp. Electron. Agric. 39(1), 2003.",
    "Efron, Tibshirani. An Introduction to the Bootstrap. Chapman & Hall, 1993.", "UGA Extension. Greenhouses: Heating, Ventilation and Cooling, B792."];
  refs.forEach((t, i) => {
    const col = i < 11 ? 0 : 1, row = i < 11 ? i : i - 11;
    const x = L + col * 6.0, y = 1.6 + row * 0.46;
    mono(s, String(i + 1).padStart(2, "0"), { x, y, w: 0.45, h: 0.3, fontSize: 10, color: C.accent3 });
    text(s, t, { x: x + 0.5, y: y - 0.02, w: 5.35, h: 0.42, fontSize: 11 });
  });
  mono(s, "Full entries with links: final report, section 6 (reports/final/report.pdf).", { x: 6.75, y: 6.35, w: 5.83, h: 0.3, fontSize: 10, color: C.accent3 });
  s.addNotes("The references of the report, abbreviated; the full entries with links are in section 6 of the report.");

  // 28 · Questions
  s = slide("FOREST");
  s.addText("Questions", { placeholder: "title" });
  mono(s, "github.com/Snj203/Edge-AI-Greenhouse-Microclimate-Control-Project", { x: L, y: 3.2, w: CW, h: 0.4, fontSize: 16, color: C.background1 });
  mono(s, "Report: reports/final/report.pdf  ·  interactive day replay: web/  ·  every number reproducible from results/",
    { x: L, y: 3.8, w: CW, h: 0.4, fontSize: 12, color: C.accent5 });
  s.addNotes("Thank you. The code, the report, the results and an interactive replay of single days are in the repository; every number in this deck can be traced to the results folder.");

  await pres.writeFile({ fileName: OUT });
  if (APPLY_THEME) await require(APPLY_THEME).applyTheme(OUT, THEME);
  console.log("saved " + OUT);
}

build().catch((e) => { console.error(e); process.exit(1); });
