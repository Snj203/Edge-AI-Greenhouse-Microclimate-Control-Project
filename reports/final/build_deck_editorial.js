// Editorial presentation: reports/final/greenhouse_editorial.pptx
//
//   python scripts/winter_capacity.py && python scripts/plot_editorial.py      (figures)
//   npm install pptxgenjs sharp          (in any folder; set NODE_PATH to its node_modules)
//   node reports/final/build_deck_editorial.js
//
// Style brief: presentation.md (palette, rhythm). Fonts: the brief's DM Serif Display / Manrope / IBM Plex Mono
// are not installed here, so Georgia / Segoe UI / Consolas stand in (change HEAD, BODY, MONO to swap them).
// Every number comes from reports/final/report.md, results/comparison, results/sensitivity,
// results/calibration and results/winter_capacity.

const path = require("path");
const pptxgen = require("pptxgenjs");
const sharp = require("sharp");

const ROOT = path.resolve(__dirname, "..", "..");
const OUT = path.join(__dirname, "greenhouse_editorial.pptx");
const FIG = (f) => path.join(ROOT, "results", "final", "editorial", f);
const PHOTO = path.join(__dirname, "assets", "greenhouse_tunnel_cc0.jpg");
const APPLY_THEME = process.env.PPTX_SKILL ? path.join(process.env.PPTX_SKILL, "scripts", "apply_theme.js") : null;

const HEAD = "Georgia", BODY = "Segoe UI", MONO = "Consolas";
const P = { paper: "F3F1E8", forest: "233B32", sage: "78917A", terra: "D77A45", ink: "343A38",
  sand: "E2DCC8", stone: "B9B5A9", haze: "E9E5D8", terraLight: "E9B796", sageLight: "B7C6B5" };
const THEME = {
  name: "Industrial Research Editorial", headFontFace: HEAD, bodyFontFace: BODY,
  colors: { dk1: P.ink, lt1: P.paper, dk2: P.forest, lt2: P.haze, accent1: P.forest, accent2: P.terra,
    accent3: P.sage, accent4: P.terraLight, accent5: P.stone, accent6: P.ink, hlink: P.forest, folHlink: P.sage },
};

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE";   // 13.333 x 7.5 in
pres.title = "PID vs NN-MPC: Intelligent Climate Control for Greenhouses";
pres.author = "Minbaev Sanzhar";
pres.theme = { headFontFace: HEAD, bodyFontFace: BODY };
const C = pres.SchemeColor;
const L = 0.75, R = 12.583, CW = R - L;   // margins and content width

// ---------- layouts ----------
const footer = (color) => ({ text: { text: "PID vs NN-MPC  ·  greenhouse climate control",
  options: { x: L, y: 7.0, w: 6, h: 0.25, fontSize: 9, fontFace: MONO, color, margin: 0 } } });
const number = (color) => ({ x: 11.9, y: 7.0, w: 0.68, h: 0.25, fontSize: 9, fontFace: MONO, color, align: "right" });
pres.defineSlideMaster({ title: "COVER", background: { color: P.forest }, objects: [] });
pres.defineSlideMaster({
  title: "PAPER_TITLE", background: { color: P.paper },
  objects: [footer(P.sage), { placeholder: { options: { name: "title", type: "title", x: L, y: 0.5, w: CW, h: 0.85,
    fontSize: 28, color: C.text2, align: "left", valign: "top", margin: 0 }, text: "" } }],
  slideNumber: number(P.sage),
});
pres.defineSlideMaster({
  title: "PAPER_SIDE", background: { color: P.paper },
  objects: [footer(P.sage), { placeholder: { options: { name: "title", type: "title", x: L, y: 0.9, w: 3.9, h: 2.6,
    fontSize: 32, color: C.text2, align: "left", valign: "top", margin: 0 }, text: "" } }],
  slideNumber: number(P.sage),
});
pres.defineSlideMaster({ title: "PAPER_BLANK", background: { color: P.paper }, objects: [footer(P.sage)],
  slideNumber: number(P.sage) });
pres.defineSlideMaster({
  title: "FOREST", background: { color: P.forest },
  objects: [footer(P.sage), { placeholder: { options: { name: "title", type: "title", x: L, y: 3.35, w: 10.5, h: 1.6,
    fontSize: 46, color: C.background1, align: "left", valign: "top", margin: 0 }, text: "" } },
  { placeholder: { options: { name: "body", type: "body", x: L, y: 5.05, w: 9.5, h: 1.0, fontSize: 17,
    color: C.accent5, align: "left", valign: "top", margin: 0 }, text: "" } }],
  slideNumber: number(P.sage),
});

// ---------- helpers ----------
const NB = " ";
const nb = (t) => t.replace(/(\d) (%|°C|ms|kWh|h\b|min\b|W\/|K\b)/g, "$1" + NB + "$2").replace(/([<>≤≥≈±−]) (?=\d)/g, "$1" + NB);
const nbRuns = (t) => (typeof t === "string" ? nb(t) : t.map((r) => ({ ...r, text: nb(r.text) })));
function text(s, t, o) {
  s.addText(nbRuns(t), { isTextBox: true, margin: 0, fontSize: 15, color: C.text1, valign: "top", ...o });
}
const mono = (s, t, o) => text(s, t, { fontFace: MONO, fontSize: 11, ...o });
const label = (s, t, x, y, w, color = C.accent3) =>
  mono(s, t.toUpperCase(), { x, y, w, h: 0.25, fontSize: 10, color, charSpacing: 1.5 });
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
  s.addShape(pres.shapes.CUSTOM_GEOMETRY, { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 || 0.01,
    points: pts.map(([x, y]) => ({ x: x - x0, y: y - y0 })), fill: { type: "none" },
    line: { color: P.ink, width: 1.5, ...line }, objectName: name });
}
async function figure(s, file, x, y, maxW, maxH, alt, align = "left") {
  const m = await sharp(file).metadata();
  const k = Math.min(maxW / m.width, maxH / m.height);
  const w = m.width * k, h = m.height * k;
  s.addImage({ path: file, x: align === "center" ? x + (maxW - w) / 2 : x, y, w, h, altText: alt, objectName: alt });
  return { w, h };
}
const big = (s, value, x, y, w, size, color, o = {}) =>
  text(s, value, { x, y, w, h: size / 60, fontFace: MONO, fontSize: size, color, valign: "bottom", ...o });

let sectionTitle = "";
const section = (t) => { sectionTitle = t; pres.addSection({ title: t }); };
const slide = (master) => pres.addSlide({ masterName: master, sectionTitle });

async function build() {
  // =============== ACT I — THE QUESTION ===============
  section("I · The question");

  // 1 · Cover: photograph on the right, title on forest green
  let s = slide("COVER");
  s.addImage({ path: PHOTO, x: 5.35, y: 0, w: 7.983, h: 7.5, sizing: { type: "cover", w: 7.983, h: 7.5 },
    altText: "Interior of a single-film tunnel greenhouse with young tomato plants", objectName: "cover photograph" });
  label(s, "Final project  ·  Edge-AI greenhouse microclimate control", L, 0.75, 4.4, C.accent5);
  text(s, [{ text: "PID vs", options: { breakLine: true } }, { text: "NN-MPC" }], { x: L, y: 1.45, w: 4.4, h: 1.75, fontFace: HEAD, fontSize: 54, color: C.background1, lineSpacingMultiple: 0.95 });
  text(s, "Intelligent climate control for greenhouses", { x: L, y: 3.35, w: 4.3, h: 1.2, fontFace: HEAD,
    fontSize: 28, color: C.background1 });
  seg(s, L, 4.85, L + 0.9, 4.85, { color: P.terra, width: 2 }, "rule");
  mono(s, "A simulation study: calibrated greenhouse emulator, neural-network model predictive control, real-time MQTT loop, real Kyrgyz weather",
    { x: L, y: 5.1, w: 4.2, h: 1.0, fontSize: 11, color: C.accent5 });
  text(s, "Minbaev Sanzhar  ·  COMSE-23  ·  December 2026", { x: L, y: 6.6, w: 4.4, h: 0.3, fontSize: 12, color: C.background1 });
  mono(s, "Photo: Choi Kwang-mo, CC0, Wikimedia Commons · tunnel greenhouse, South Korea · illustrative only",
    { x: 5.55, y: 7.05, w: 7.5, h: 0.3, fontSize: 8, color: "FFFFFF" });
  s.addNotes("This project compares two ways to control the climate of a greenhouse: the classic PID controller and a model predictive controller that uses a neural network as its model. Everything is done in simulation, on an emulator calibrated against a real greenhouse, with real weather of Kyrgyzstan and a real-time MQTT loop. The photo is only an illustration of the kind of greenhouse modelled: a single-film tunnel.");

  // 2 · The question, typography only
  s = slide("PAPER_BLANK");
  label(s, "The question", L, 1.2, 4);
  text(s, "Can a controller that looks ahead heat a greenhouse with less energy than one that only reacts?",
    { x: L, y: 1.75, w: 10.6, h: 3.4, fontFace: HEAD, fontSize: 46, color: C.text2, lineSpacingMultiple: 1.05 });
  seg(s, L, 5.65, L + 0.9, 5.65, { color: P.terra, width: 2 }, "rule");
  text(s, "And if not always — when does looking ahead pay, and when is the greenhouse itself the limit?",
    { x: L, y: 5.9, w: 9.5, h: 0.8, fontSize: 18, color: C.text1 });
  s.addNotes("The research question of the project: how does NN-MPC compare with PID in energy efficiency and climate stability? The honest answer turned out to depend on the goal and on the hardware, so the deck asks a second question: when does looking ahead pay, and when is the greenhouse itself the limit?");

  // 3 · Context: the measured week
  s = slide("PAPER_SIDE");
  s.addText("Without control, the climate follows the weather", { placeholder: "title" });
  big(s, "55 %", L, 3.55, 3.9, 54, C.accent1);
  mono(s, "of the time below 20 °C", { x: L, y: 4.5, w: 3.9, h: 0.3, fontSize: 12 });
  big(s, "32 %", L, 4.95, 3.9, 54, C.accent2);
  mono(s, "of the time above 24 °C", { x: L, y: 5.9, w: 3.9, h: 0.3, fontSize: 12 });
  await figure(s, FIG("real_week.png"), 5.0, 1.0, 7.6, 5.0, "Measured indoor and outdoor temperature, Texcoco, 11–17 Sep 2025");
  rect(s, 5.0, 6.25, 1.05, 0.28, P.forest, "measured tag");
  mono(s, "MEASURED", { x: 5.0, y: 6.25, w: 1.05, h: 0.28, fontSize: 9, color: C.background1, align: "center", valign: "middle" });
  mono(s, "Texcoco, Mexico, 11–17 Sep 2025 · public Kaggle dataset · no heating, no ventilation · 1789 samples",
    { x: 6.2, y: 6.27, w: 6.4, h: 0.3, fontSize: 10, color: C.text1 });
  s.addNotes("The only real measurements of the project: one week in a greenhouse in Texcoco, Mexico, without any climate control. Indoors it is below 20 °C more than half of the time, and above 24 °C a third of the time, up to 40 °C at noon. A greenhouse needs heat at night and ventilation by day; this week is also what the emulator was calibrated on.");

  // 4 · The physical system, annotated
  s = slide("PAPER_TITLE");
  s.addText("The plant: a 100 m² single-film greenhouse, simulated", { placeholder: "title" });
  // ground, floor store, walls, roof with an open vent
  rect(s, 4.3, 5.62, 4.9, 0.42, P.sand, "floor heat store");
  seg(s, 3.6, 5.62, 9.9, 5.62, { color: P.ink, width: 1.25 }, "ground");
  seg(s, 4.3, 3.9, 4.3, 5.62, { color: P.forest, width: 2 }, "wall left");
  seg(s, 9.2, 3.9, 9.2, 5.62, { color: P.forest, width: 2 }, "wall right");
  seg(s, 4.3, 3.9, 6.75, 2.45, { color: P.forest, width: 2 }, "roof left");
  seg(s, 6.75, 2.45, 7.1, 2.66, { color: P.forest, width: 2 }, "roof right top");
  seg(s, 7.7, 3.01, 9.2, 3.9, { color: P.forest, width: 2 }, "roof right");
  seg(s, 7.1, 2.66, 7.62, 2.38, { color: P.forest, width: 2 }, "vent flap");
  // sun and rays
  s.addShape(pres.shapes.OVAL, { x: 2.55, y: 1.55, w: 0.55, h: 0.55, fill: { type: "none" }, line: { color: P.sage, width: 1.5 }, objectName: "sun" });
  seg(s, 3.2, 2.05, 4.68, 3.66, { color: P.sage, width: 1, endArrowType: "triangle" }, "ray 1");
  seg(s, 3.25, 1.85, 5.5, 3.16, { color: P.sage, width: 1, endArrowType: "triangle" }, "ray 2");
  // heater, plants, sensor
  rect(s, 4.55, 5.18, 0.85, 0.3, null, "heater", { color: P.terra, width: 1.5 });
  for (let i = 0; i < 5; i++) {
    s.addShape(pres.shapes.ISOSCELES_TRIANGLE, { x: 5.85 + i * 0.62, y: 5.12, w: 0.3, h: 0.45, fill: { color: P.sage },
      line: { color: P.sage, width: 0 }, objectName: "plant " + (i + 1) });
  }
  seg(s, 6.75, 2.45, 6.75, 4.22, { color: P.stone, width: 0.75 }, "sensor cable");
  s.addShape(pres.shapes.OVAL, { x: 6.67, y: 4.2, w: 0.16, h: 0.16, fill: { color: P.ink }, line: { color: P.ink, width: 0 }, objectName: "sensor" });
  // airflow out of the vent
  seg(s, 7.4, 2.95, 7.85, 2.0, { color: P.stone, width: 1, endArrowType: "triangle", dashType: "dash" }, "vent airflow");
  // annotations: left
  const note = (t, sub, x, y, w, align = "left") => {
    mono(s, t, { x, y, w, h: 0.26, fontSize: 11, bold: true, color: C.text1, align });
    mono(s, sub, { x, y: y + 0.27, w, h: 0.5, fontSize: 10, color: C.text1, align });
  };
  note("SUN", "44 % of outdoor radiation heats the air (fitted)", L, 2.35, 2.6);
  note("HEATER  u₁", "0–100 % of 500 W/m²", L, 4.75, 2.6);
  seg(s, 3.2, 4.95, 4.5, 5.3, { color: P.stone, width: 0.75 }, "leader heater");
  note("FLOOR HEAT STORE", "slow, not measured, hidden from the network", L, 5.95, 3.3);
  seg(s, 3.95, 6.1, 4.35, 5.9, { color: P.stone, width: 0.75 }, "leader floor");
  // annotations: right
  note("VENTS  u₂", "0–100 % of 30 air changes per hour", 9.75, 1.85, 2.85);
  seg(s, 9.7, 2.05, 7.7, 2.45, { color: P.stone, width: 0.75 }, "leader vents");
  note("COVER", "heat loss U = 9.2 W/(m²·K), typical of single film", 9.75, 3.05, 2.85);
  seg(s, 9.7, 3.25, 8.55, 3.5, { color: P.stone, width: 0.75 }, "leader cover");
  note("SENSORS  y", "air T, RH, VPD, light, soil, every 5 min", 9.75, 4.2, 2.85);
  seg(s, 9.7, 4.35, 6.9, 4.3, { color: P.stone, width: 0.75 }, "leader sensors");
  note("WEATHER  d", "outdoor T, RH, sun, wind, deep-soil T", 9.75, 5.85, 2.85);
  mono(s, "Emulator: lumped energy and water balance, 5 states, Runge–Kutta 4, 5-min step. Calibrated on the measured week: RMSE 2.14 °C, R² 0.90.",
    { x: L, y: 6.62, w: CW, h: 0.3, fontSize: 10, color: C.accent3 });
  s.addNotes("This is the plant both controllers have to control: a simulated 100 square-metre greenhouse with a single plastic film. The controllers set two inputs, the heater and the vents. They see the sensors every 5 minutes and a weather forecast. The heat-loss coefficient and the solar gain were fitted to the measured week; the actuator sizes are assumed, because the real greenhouse was never heated. The floor stores heat slowly and is not visible to the controllers, which matters later for the neural network.");

  // =============== ACT II — THE TWO APPROACHES ===============
  section("II · Two approaches");

  // 5 · Divider
  s = slide("FOREST");
  text(s, "II", { x: L, y: 0.7, w: 4, h: 2.2, fontFace: HEAD, fontSize: 150, color: C.accent3 });
  s.addText("Two approaches", { placeholder: "title" });
  s.addText("One reacts to the error it sees. The other plans the next hours with a learned model of the greenhouse.", { placeholder: "body" });
  s.addNotes("Part two: the two controllers and the experiment.");

  // 6 · Split screen
  s = slide("PAPER_BLANK");
  rect(s, 6.667, 0, 6.667, 7.5, P.forest, "NN-MPC half");
  const half = (x, name, verb, formula, lines, color, ink, sub) => {
    text(s, name, { x, y: 0.95, w: 5.4, h: 1.3, fontFace: HEAD, fontSize: 72, color });
    text(s, verb, { x, y: 2.3, w: 5.4, h: 0.6, fontFace: HEAD, fontSize: 26, italic: true, color: ink });
    mono(s, formula, { x, y: 3.25, w: 5.3, h: 0.75, fontSize: 13, color: ink });
    lines.forEach((l, i) => {
      seg(s, x, 4.35 + i * 0.68, x + 5.2, 4.35 + i * 0.68, { color: sub, width: 0.5 }, "rule");
      text(s, l, { x, y: 4.45 + i * 0.68, w: 5.2, h: 0.5, fontSize: 15, color: ink });
    });
  };
  half(L, "PID", "reacts to the error now", "u = Kp·e + Ki·Σe·Δt\ne = set-point − measured T",
    ["no model, no forecast", "< 0.1 ms per step", "tuned by grid search on separate days"], C.accent2, C.text1, P.stone);
  half(7.35, "NN-MPC", "plans the next hours", "min  Σ α·energy + β·discomfort + γ·Δu²\nover a 1–6 h horizon",
    ["a neural network predicts the greenhouse", "uses the weather forecast", "20–103 ms per step (mean)"], C.background1, C.background1, P.sage);
  s.addNotes("The PID computes its command from the error that already exists. It needs no model and no forecast and costs nothing to compute. The NN-MPC solves an optimisation every 5 minutes: it predicts the greenhouse over the next one to six hours with a neural network and the weather forecast, and picks the heater and vent plan with the best trade-off between energy, comfort and smooth actuation.");

  // 7 · PID loop diagram
  s = slide("PAPER_TITLE");
  s.addText("PID: a feedback loop around the error", { placeholder: "title" });
  const box = (x, y, w, h, t, sub, color, name) => {
    rect(s, x, y, w, h, null, name, { color, width: 1.5 });
    text(s, t, { x, y: y + 0.12, w, h: 0.4, fontSize: 16, bold: true, color: C.text1, align: "center" });
    mono(s, sub, { x, y: y + 0.5, w, h: 0.4, fontSize: 10, color: C.text1, align: "center" });
  };
  const yC = 3.05;
  mono(s, "set-point r", { x: L, y: yC - 0.45, w: 1.5, h: 0.3, fontSize: 11 });
  seg(s, L, yC, 2.35, yC, { endArrowType: "triangle" }, "r arrow");
  s.addShape(pres.shapes.OVAL, { x: 2.35, y: yC - 0.25, w: 0.5, h: 0.5, fill: { type: "none" }, line: { color: P.ink, width: 1.5 }, objectName: "summing junction" });
  mono(s, "Σ", { x: 2.35, y: yC - 0.25, w: 0.5, h: 0.5, fontSize: 14, align: "center", valign: "middle" });
  mono(s, "−", { x: 2.62, y: yC + 0.25, w: 0.3, h: 0.3, fontSize: 14 });
  seg(s, 2.85, yC, 3.6, yC, { endArrowType: "triangle" }, "e arrow");
  mono(s, "e", { x: 3.1, y: yC - 0.38, w: 0.3, h: 0.3, fontSize: 12 });
  box(3.6, yC - 0.55, 2.3, 1.1, "PI controller", "P + I terms", P.terra, "controller block");
  seg(s, 5.9, yC, 6.6, yC, { endArrowType: "triangle" }, "u arrow");
  mono(s, "u", { x: 6.15, y: yC - 0.38, w: 0.3, h: 0.3, fontSize: 12 });
  box(6.6, yC - 0.55, 2.2, 1.1, "Actuators", "heater · vents", P.ink, "actuator block");
  seg(s, 8.8, yC, 9.5, yC, { endArrowType: "triangle" }, "actuation arrow");
  box(9.5, yC - 0.55, 2.3, 1.1, "Greenhouse", "emulator", P.forest, "plant block");
  seg(s, 11.8, yC, R, yC, { endArrowType: "triangle" }, "output arrow");
  mono(s, "air T", { x: 11.95, y: yC - 0.38, w: 0.7, h: 0.3, fontSize: 11 });
  seg(s, 10.65, 1.55, 10.65, yC - 0.55, { color: P.sage, width: 1.25, endArrowType: "triangle" }, "disturbance arrow");
  mono(s, "weather d", { x: 10.8, y: 1.5, w: 1.6, h: 0.3, fontSize: 11, color: C.accent3 });
  seg(s, 12.2, yC, 12.2, 4.35, { color: P.ink, width: 1 }, "feedback down");
  seg(s, 12.2, 4.35, 2.6, 4.35, { color: P.ink, width: 1 }, "feedback back");
  seg(s, 2.6, 4.35, 2.6, yC + 0.25, { color: P.ink, width: 1, endArrowType: "triangle" }, "feedback up");
  mono(s, "measured T, every 5 min", { x: 6.0, y: 4.42, w: 3, h: 0.3, fontSize: 10, color: C.accent3, align: "center" });
  const terms = [["P", "Kp · e", "reacts to the present error", "heater 120, vents 100 %/°C"],
    ["I", "Ki · Σe·Δt", "removes the steady offset", "4 %/(°C·min), anti-windup"],
    ["D", "Kd · Δe/Δt", "tuned, did not help: Kd = 0", "so the controller is a PI"]];
  terms.forEach(([k, f, d1, d2], i) => {
    const x = L + i * 4.0;
    text(s, k, { x, y: 5.0, w: 0.7, h: 0.9, fontFace: HEAD, fontSize: 48, color: i === 2 ? C.accent5 : C.accent2 });
    mono(s, f, { x: x + 0.85, y: 5.08, w: 2.9, h: 0.3, fontSize: 12, bold: true });
    text(s, d1, { x: x + 0.85, y: 5.42, w: 3.0, h: 0.3, fontSize: 13 });
    mono(s, d2, { x: x + 0.85, y: 5.76, w: 3.0, h: 0.3, fontSize: 10, color: C.accent3 });
  });
  mono(s, "Set-point variants: hold 22 °C  ·  band 21–23 °C  ·  day/night 20.5 / 24.5 °C, switched by the sun (for temperature integration)",
    { x: L, y: 6.55, w: CW, h: 0.3, fontSize: 10, color: C.text1 });
  s.addNotes("The PID loop: the set-point minus the measured temperature gives the error; the controller turns it into heater and vent commands; the weather disturbs the greenhouse. The derivative term was part of the tuning grid but did not help, so the tuned controller is a PI with anti-windup. It was tuned by grid search on separate tuning days. For the temperature-integration experiment, the PID gets the best fixed day/night schedule, 20.5 °C at night and 24.5 °C in daylight.");

  // 8 · NN-MPC diagram: receding horizon
  s = slide("PAPER_TITLE");
  s.addText("NN-MPC: predict, optimise, apply the first move, repeat", { placeholder: "title" });
  const x0 = L, xNow = 3.55, xEnd = 8.05, yTop = 1.75, yBase = 4.65;
  rect(s, xNow, yTop, xEnd - xNow, 3.6, P.haze, "prediction horizon");
  label(s, "past", x0, yTop + 0.05, 1.5);
  label(s, "prediction horizon N", xNow + 0.15, yTop + 0.05, 3.5);
  seg(s, xNow, yTop - 0.15, xNow, 5.45, { color: P.ink, width: 1.25, dashType: "dash" }, "now line");
  mono(s, "now", { x: xNow - 0.35, y: yTop - 0.42, w: 0.7, h: 0.25, fontSize: 10, bold: true, align: "center" });
  seg(s, x0, 2.95, xEnd, 2.95, { color: P.sage, width: 1, dashType: "dash" }, "target line");
  mono(s, "target / limits", { x: xEnd - 1.6, y: 2.62, w: 1.55, h: 0.25, fontSize: 9, color: C.accent3, align: "right" });
  const past = [], pred = [];
  for (let i = 0; i <= 24; i++) { const x = x0 + (xNow - x0) * i / 24; past.push([x, 3.6 - 0.35 * Math.sin(i / 4) - 0.012 * i]); }
  for (let i = 0; i <= 30; i++) { const x = xNow + (xEnd - xNow) * i / 30; pred.push([x, 2.95 + (past[24][1] - 2.95) * Math.exp(-i / 7)]); }
  poly(s, past, { color: P.ink, width: 2 }, "measured temperature");
  poly(s, pred, { color: P.forest, width: 2.25, dashType: "dash" }, "predicted temperature");
  mono(s, "measured T", { x: x0, y: 3.95, w: 1.6, h: 0.25, fontSize: 9 });
  mono(s, "predicted by the network", { x: xNow + 1.4, y: 3.35, w: 2.4, h: 0.25, fontSize: 9, color: C.accent1 });
  seg(s, x0, yBase, xEnd + 0.2, yBase, { color: P.ink, width: 1, endArrowType: "triangle" }, "time axis");
  mono(s, "time", { x: xEnd + 0.25, y: yBase - 0.13, w: 0.6, h: 0.25, fontSize: 9 });
  const moves = [0.55, 0.42, 0.3, 0.24, 0.2, 0.18];
  moves.forEach((h, i) => {
    const bw = (xEnd - xNow) / moves.length;
    rect(s, xNow + i * bw + 0.03, yBase + 0.72 - h, bw - 0.06, h, i === 0 ? P.forest : null, "planned move " + (i + 1),
      i === 0 ? undefined : { color: P.forest, width: 1 });
  });
  mono(s, "planned heater / vent moves: only the first is applied", { x: xNow, y: 5.45, w: 4.5, h: 0.25, fontSize: 9, color: C.accent1 });
  const steps = [["01", "Read the state and the weather forecast (MQTT)"],
    ["02", "Network 12 → 64 → 32 → 6 predicts 5 min ahead; chained over the horizon"],
    ["03", "Cost: energy + discomfort + smoothness; exact gradient from CasADi"],
    ["04", "SLSQP finds the moves; apply the first, repeat in 5 min"]];
  steps.forEach(([n, t], i) => {
    const y = 1.75 + i * 0.92;
    mono(s, n, { x: 8.95, y, w: 0.5, h: 0.3, fontSize: 12, bold: true, color: C.accent1 });
    text(s, t, { x: 9.5, y: y - 0.02, w: 3.1, h: 0.8, fontSize: 13 });
  });
  seg(s, 8.8, 1.8, 8.8, 4.95, { color: P.forest, width: 1 }, "loop rail");
  mono(s, "↺ receding horizon", { x: 8.95, y: 5.45, w: 3.0, h: 0.25, fontSize: 10, color: C.accent1 });
  mono(s, "Horizon: 1 h (12 × 5 min) to hold 22 °C or a band · 6 h (72 steps, 30-min blocks) for temperature integration",
    { x: L, y: 6.4, w: CW, h: 0.3, fontSize: 10, color: C.text1 });
  s.addNotes("Every 5 minutes the NN-MPC reads the sensors and the forecast, predicts the greenhouse with a small neural network chained step by step over the horizon, and optimises the heater and vent plan. The network is rebuilt in CasADi so the optimiser gets an exact gradient, and SLSQP solves the problem. Only the first move is applied; 5 minutes later everything is repeated with new measurements. The horizon is one hour for the fixed goals and six hours for temperature integration.");

  // 9 · Protocol
  s = slide("PAPER_SIDE");
  s.addText("Experimental protocol", { placeholder: "title" });
  text(s, "Same plant, same weather, same forecast, same goal — only the controller changes.",
    { x: L, y: 2.35, w: 3.7, h: 1.2, fontSize: 15 });
  rect(s, L, 5.55, 3.7, 0.95, null, "simulated stamp", { color: P.terra, width: 1.5 });
  mono(s, "SIMULATED\nevery result from here on", { x: L, y: 5.6, w: 3.7, h: 0.85, fontSize: 12, bold: true,
    color: C.accent2, align: "center", valign: "middle" });
  const proto = [["Plant", "emulator calibrated on the measured week · 100 m² · heater 500 W/m² · vents 30 air changes/h"],
    ["Inputs u", "heater 0–100 %, vents 0–100 %, every 5 min"],
    ["Outputs y", "air T (controlled); RH, VPD, light, soil (logged)"],
    ["Disturbances d", "outdoor T, RH, sun, wind, deep-soil T; the same forecast for both controllers"],
    ["Goals", "hold 22 °C  ·  band 21–23 °C  ·  temperature integration: 18–27 °C, daily mean ≥ 22 °C"],
    ["Days", "27: 4 standard, 9 synthetic, 2 real Texcoco, 12 Kyrgyz 2024 (training and tuning on other days, 2023)"],
    ["Start", "each controller warm-started at its own set-point (7 days)"],
    ["Statistics", "paired per day; bootstrap 95 % CI; days with the heater at 100 % > 1 h left out of energy totals"],
    ["Loop", "MQTT (Mosquitto), lockstep, 288 steps per day"]];
  proto.forEach(([k, v], i) => {
    const y = 0.9 + i * 0.64;
    seg(s, 5.0, y - 0.08, R, y - 0.08, { color: P.stone, width: 0.5 }, "rule");
    mono(s, k.toUpperCase(), { x: 5.0, y, w: 1.9, h: 0.5, fontSize: 10, bold: true, color: C.accent3 });
    text(s, v, { x: 7.0, y: y - 0.02, w: 5.58, h: 0.55, fontSize: 13 });
  });
  s.addNotes("The protocol. The plant, the weather, the forecast and the goal are identical for both controllers. 27 evaluation days: the four days of the midterm, nine synthetic days, two real Texcoco days and twelve days of real 2024 weather from four Kyrgyz cities. Nothing was tuned or trained on these days. Each controller starts warm at its own set-point, otherwise the floor's stored heat would be free energy for one of them. From here on every result is simulated.");

  // 10 · Real time
  s = slide("PAPER_TITLE");
  s.addText("Real time: one MQTT round trip every 5 minutes", { placeholder: "title" });
  const flow = [["Emulator", "publishes sensors and forecast"], ["Broker", "Mosquitto routes the message"],
    ["Controller", "computes heater and vents"], ["Emulator", "applies them for 5 min"]];
  seg(s, L + 0.1, 1.95, R - 0.2, 1.95, { color: P.stone, width: 1 }, "flow line");
  flow.forEach(([h, d], i) => {
    const x = L + i * 3.0;
    s.addShape(pres.shapes.OVAL, { x: x, y: 1.83, w: 0.24, h: 0.24, fill: { color: i === 2 ? P.forest : P.paper },
      line: { color: P.forest, width: 1.5 }, objectName: "step " + (i + 1) });
    mono(s, String(i + 1).padStart(2, "0"), { x, y: 2.25, w: 0.5, h: 0.3, fontSize: 11, bold: true, color: C.accent1 });
    text(s, h, { x: x + 0.5, y: 2.22, w: 2.3, h: 0.35, fontSize: 15, bold: true });
    text(s, d, { x: x + 0.5, y: 2.6, w: 2.3, h: 0.6, fontSize: 13 });
  });
  // latency scale 0–500 ms
  const sx = (ms) => L + 0.1 + (CW - 0.3) * ms / 500, yS = 5.0;
  seg(s, sx(0), yS, sx(500), yS, { color: P.ink, width: 2 }, "latency scale");
  [0, 100, 200, 300, 400].forEach((v) => {
    seg(s, sx(v), yS - 0.08, sx(v), yS + 0.08, { color: P.ink, width: 1 }, "tick");
    mono(s, String(v), { x: sx(v) - 0.3, y: yS + 0.15, w: 0.6, h: 0.25, fontSize: 9, align: "center", color: C.accent3 });
  });
  seg(s, sx(500), yS - 1.45, sx(500), yS + 0.25, { color: P.terra, width: 2.5 }, "budget line");
  mono(s, "500 ms\nbudget", { x: sx(500) - 1.4, y: yS - 1.45, w: 1.32, h: 0.6, fontSize: 12, bold: true, color: C.accent2, align: "right" });
  const marks = [[20, "≈ 20 ms", "mean, 1 h horizon"], [103, "103 ms", "mean, 6 h horizon (TI)"], [372, "372 ms", "slowest TI step"]];
  marks.forEach(([v, a, b2]) => {
    s.addShape(pres.shapes.OVAL, { x: sx(v) - 0.09, y: yS - 0.09, w: 0.18, h: 0.18, fill: { color: P.forest }, line: { color: P.forest, width: 0 }, objectName: "mark " + a });
    seg(s, sx(v), yS - 0.1, sx(v), yS - 0.75, { color: P.forest, width: 1 }, "mark stem");
    mono(s, a, { x: sx(v) - 0.05, y: yS - 1.4, w: 2.4, h: 0.35, fontSize: 18, bold: true, color: C.accent1 });
    mono(s, b2, { x: sx(v) - 0.05, y: yS - 1.03, w: 2.6, h: 0.25, fontSize: 9, color: C.text1 });
  });
  mono(s, "NN-MPC time per step over MQTT, ms", { x: L, y: yS + 0.45, w: 5, h: 0.25, fontSize: 10, color: C.accent3 });
  mono(s, "PID < 0.1 ms  ·  288 / 288 commands  ·  0 timeouts  ·  measured on a PC; a Raspberry Pi 4 was not available",
    { x: L, y: 6.4, w: CW, h: 0.3, fontSize: 11, color: C.text1 });
  s.addNotes("The real-time part. The emulator and the controller are separate programs that only talk through the Mosquitto broker, as real sensors and actuators would. Every simulated 5 minutes there is one round trip. The NN-MPC needs about 20 ms for a one-hour horizon and about 100 ms for the six-hour horizon, with a worst case of 372 ms, all below a 500 ms budget for an edge device. These times are on a PC; a Raspberry Pi would be several times slower and was not measured.");

  // =============== ACT III — THE EVIDENCE ===============
  section("III · The evidence");

  // 11 · Divider
  s = slide("FOREST");
  text(s, "III", { x: L, y: 0.7, w: 5, h: 2.2, fontFace: HEAD, fontSize: 150, color: C.accent3 });
  s.addText("The evidence", { placeholder: "title" });
  s.addText("27 simulated days, three goals, paired comparisons — and one winter night that no controller can win.", { placeholder: "body" });
  s.addNotes("Part three: the results.");

  // 12 · Hold 22 °C, full-width plot
  s = slide("PAPER_TITLE");
  s.addText("At a fixed 22 °C, both controllers draw the same heat", { placeholder: "title" });
  await figure(s, FIG("hold_day.png"), L, 1.45, CW, 4.75, "Bishkek 1 January 2024, PID and NN-MPC holding 22 °C", "center");
  mono(s, "Bishkek, 1 Jan 2024, real ERA5 weather, simulated greenhouse. The heater curves lie on top of each other: the losses U·A·(22 − T_out) set the demand, not the controller.",
    { x: L, y: 6.4, w: CW, h: 0.45, fontSize: 10, color: C.text1 });
  s.addNotes("A real January day in Bishkek. Both controllers hold 22 °C within a few hundredths of a degree, and their heater curves overlap. The energy is the same to within 0.07 kWh out of 666. At a fixed set-point the heater must replace the heat lost through the cover, and that depends on the temperature held, not on who controls it.");

  // 13 · Numerical highlight
  s = slide("PAPER_BLANK");
  label(s, "Hold 22 °C · 27 days · NN-MPC vs PID", L, 0.9, 8);
  big(s, "+0.47 %", L, 1.3, 8, 120, C.text1);
  text(s, "energy: 7761 vs 7725 kWh. NN-MPC lower on 6 of 27 days.", { x: L, y: 3.5, w: 8, h: 0.45, fontSize: 18 });
  seg(s, L, 4.45, R, 4.45, { color: P.stone, width: 0.75 }, "rule");
  const fx = [["≤ 0.1 %", "the most any controller could save: the PID is only 0.04 °C below 22 °C", C.text1],
    ["−24 %", "heater movement: a smoother heater", C.accent1], ["−26 %", "error on the cold side of 22 °C", C.accent1]];
  fx.forEach(([v, d, col], i) => {
    const x = L + i * 4.0;
    big(s, v, x, 4.65, 3.8, 40, col);
    text(s, d, { x, y: 5.45, w: 3.5, h: 0.9, fontSize: 13 });
  });
  s.addNotes("Over 27 days the NN-MPC uses half a percent more energy than the PID at a fixed 22 °C, and is lower on only 6 days. This is not a failure of the NN-MPC: the tuned PID is only 0.04 °C off on average, which is worth about 0.1 % of the energy. No controller could save more. Where the NN-MPC does win is quality: a quarter less heater movement and a quarter smaller error on the cold side.");

  // 14 · TI day, full-width plot
  s = slide("PAPER_TITLE");
  s.addText("When only the daily mean must be 22 °C, foresight pays", { placeholder: "title" });
  await figure(s, FIG("ti_day.png"), L, 1.4, CW, 4.9, "Temperature integration, Bishkek 8 April 2024", "center");
  mono(s, "Bishkek, 8 Apr 2024. Knowing the sun is coming, NN-MPC lets the night cool to the 18 °C limit; the PID schedule heats to 24.5 °C at dawn and ends at a 23.2 °C mean.",
    { x: L, y: 6.45, w: CW, h: 0.45, fontSize: 10, color: C.text1 });
  s.addNotes("Temperature integration: plants respond to the daily mean temperature, so the mean must be at least 22 °C while the air may float between 18 and 27 °C. The same requirement holds for both controllers. On this April day the NN-MPC sees in the forecast that the sun will warm the greenhouse, so it lets the night cool down to 18 °C and lets the sun bring the mean back. The best fixed PID schedule cannot know this. One weakness is visible at midnight: the six-hour horizon does not yet see the sun, so the NN-MPC pre-heats.");

  // 15 · TI numbers + Kyrgyz seasons
  s = slide("PAPER_BLANK");
  label(s, "Temperature integration · 26 days", L, 0.9, 6);
  big(s, "−10.1 %", L, 1.3, 6.4, 96, C.accent1);
  text(s, "energy vs the best day/night PID: lower on 25 of 26 days, 95 % CI −33 … −18 kWh per day",
    { x: L, y: 3.05, w: 5.6, h: 0.8, fontSize: 16 });
  big(s, "−13.5 %", L, 4.1, 6, 54, C.text1);
  text(s, "vs PID at a constant 22 °C, lower on 26 of 26 days", { x: L, y: 5.1, w: 5.6, h: 0.5, fontSize: 15 });
  mono(s, "Naryn, 9 Jan left out: heater at 100 % for > 1 h", { x: L, y: 6.3, w: 5.6, h: 0.3, fontSize: 10, color: C.accent3 });
  s.addChart(pres.charts.BAR, [{ name: "Energy saved vs PID schedule, %", labels: ["January", "April", "July"], values: [1.3, 16.6, 19.6] }], {
    x: 7.1, y: 1.2, w: 5.5, h: 5.0, barDir: "col", barGapWidthPct: 70, chartColors: [P.forest],
    showValue: true, dataLabelPosition: "outEnd", dataLabelFormatCode: "0.0\" %\"", dataLabelFontFace: MONO, dataLabelFontSize: 14,
    dataLabelColor: P.ink, catAxisLabelFontFace: "+mn-lt", catAxisLabelFontSize: 13, catAxisLabelColor: P.ink,
    valAxisHidden: true, valGridLine: { style: "none" }, catGridLine: { style: "none" }, valAxisMinVal: 0, valAxisMaxVal: 24,
    catAxisLineShow: true, catAxisLineColor: P.stone, showLegend: false,
    showTitle: true, title: "Kyrgyzstan 2024: NN-MPC saving vs PID schedule", titleFontFace: "+mn-lt", titleFontSize: 13, titleColor: P.ink,
    objectName: "Kyrgyz seasonal savings chart" });
  mono(s, "Cold, cloudy January: the heater runs all day, there is little sun to use. Spring and summer: cold nights, sunny days.",
    { x: 7.1, y: 6.3, w: 5.5, h: 0.5, fontSize: 10, color: C.text1 });
  s.addNotes("Over 26 days the NN-MPC saves 10.1 % against the best fixed day/night PID, on 25 of 26 days, with a confidence interval well away from zero, and 13.5 % against the plan's PID at 22 °C. The saving depends on the season: in a Kyrgyz January it is about 1 %, because there is little sun to integrate, while in April and July it is 17 to 20 %. The coldest day, Naryn in January, is left out of the totals because the heater was at its limit.");

  // 16 · Energy overview, full width native chart
  s = slide("PAPER_TITLE");
  s.addText("Energy is saved only where the goal leaves freedom", { placeholder: "title" });
  const goals = ["Hold 22 °C", "Band 21–23 °C", "Temperature integration"];
  s.addChart(pres.charts.BAR, [
    { name: "PID", labels: goals, values: [6892, 6160, 6627] },
    { name: "NN-MPC", labels: goals, values: [6928, 6194, 5959] },
  ], { x: L, y: 1.45, w: CW, h: 4.85, barDir: "col", barGrouping: "clustered", barGapWidthPct: 90, chartColors: [P.terra, P.forest],
    showValue: true, dataLabelPosition: "outEnd", dataLabelFormatCode: "#,##0", dataLabelFontFace: MONO, dataLabelFontSize: 12, dataLabelColor: P.ink,
    catAxisLabelFontFace: "+mn-lt", catAxisLabelFontSize: 14, catAxisLabelColor: P.ink, catAxisLineColor: P.stone,
    valAxisLabelFontFace: "+mn-lt", valAxisLabelFontSize: 11, valAxisLabelColor: P.ink, valAxisMinVal: 0, valAxisMaxVal: 8000, valAxisMajorUnit: 2000,
    valGridLine: { color: "DEDAD0", size: 0.75 }, catGridLine: { style: "none" }, valAxisLineShow: false,
    showLegend: true, legendPos: "t", legendFontFace: "+mn-lt", legendFontSize: 13, legendColor: P.ink,
    showValAxisTitle: true, valAxisTitle: "kWh over 26 days", valAxisTitleFontFace: "+mn-lt", valAxisTitleFontSize: 12, valAxisTitleColor: P.ink,
    objectName: "Energy by goal chart" });
  mono(s, "+0.5 %  ·  +0.5 %  ·  −10.1 %   (NN-MPC vs PID with the same goal). The plan-style pair — NN-MPC in the band vs PID at 22 °C — shows −9.6 %, but only by holding a cooler greenhouse.",
    { x: L, y: 6.4, w: CW, h: 0.45, fontSize: 10, color: C.text1 });
  s.addNotes("The three goals side by side, each pair with the same goal. With a fixed set-point or a fixed band, both controllers use the same energy. Only temperature integration, where the controller decides when to heat, lets the NN-MPC's forecast pay off. Comparing the NN-MPC in the band with the PID at 22 °C would also show almost 10 %, but that saving comes from a cooler greenhouse, not from better control, so it is shown only for reference.");

  // 17 · Turning point
  s = slide("FOREST");
  label(s, "The turning point", L, 1.0, 5, C.accent4);
  s.addText("A controller cannot deliver heat the heater does not have.", { placeholder: "title" });
  s.addText("Naryn, 9 January 2024 — the coldest evaluation day, 2040 m, outdoor minimum −10.3 °C.", { placeholder: "body" });
  s.addNotes("Now the winter. The plan says energy and comfort, but in a Kyrgyz winter the first question is whether the heater is big enough at all. Naryn, at 2040 metres, on 9 January is the coldest evaluation day.");

  // 18 · Required vs available heat
  s = slide("PAPER_BLANK");
  label(s, "Required vs available heat · Naryn, 9 Jan 2024", L, 0.55, 8);
  await figure(s, FIG("winter_gap.png"), L, 0.95, 7.9, 5.6, "Heat needed to hold 22 °C vs heater size, and the temperature reached with 300 W/m²");
  const wx = 9.05;
  big(s, "16.7 h", wx, 0.95, 3.5, 44, C.accent2);
  text(s, "the night needs more than the 300 W/m² heater of the midterm", { x: wx, y: 1.75, w: 3.5, h: 0.7, fontSize: 13 });
  big(s, "13.6 °C", wx, 2.65, 3.5, 44, C.text1);
  text(s, "lowest air temperature with 300 W/m², instead of 22 °C", { x: wx, y: 3.45, w: 3.5, h: 0.7, fontSize: 13 });
  big(s, "PID = NN-MPC", wx, 4.35, 3.6, 26, C.accent1);
  text(s, "both at 100 % for 18.5 h, both 101 °C·h below 22 °C: the limit is the hardware, not the algorithm",
    { x: wx, y: 4.95, w: 3.5, h: 1.0, fontSize: 13 });
  mono(s, "Sensitivity run: only the emulator's heater changed (scripts/winter_capacity.py). Final heater: 500 W/m² ≈ U·ΔT at −26.6 °C, the coldest training hour.",
    { x: L, y: 6.6, w: CW, h: 0.35, fontSize: 9.5, color: C.accent3 });
  s.addNotes("The top panel is the heat needed to hold 22 °C on this night, from the run with the final 500 W per square metre heater. For almost 17 hours it is above the 300 W/m² heater used at the midterm. The bottom panel is a separate run with that 300 W/m² heater: the greenhouse falls to 13.6 °C, and the PID and the NN-MPC give identical results, because both simply run the heater at 100 % for 18.5 hours. This is why the heater was resized to 500 W/m², which matches the cover's heat loss at the coldest training hour. Hardware limits must be separated from controller performance; that is also why heater-saturated days are left out of the energy comparison.");

  // 19 · Algorithm vs physics
  s = slide("PAPER_BLANK");
  rect(s, 0, 0, 6.667, 6.85, P.haze, "physics half");
  const col = (x, head, kicker, items, color) => {
    label(s, kicker, x, 0.85, 5, color === C.accent2 ? C.accent2 : C.accent3);
    text(s, head, { x, y: 1.2, w: 5.4, h: 1.0, fontFace: HEAD, fontSize: 34, color: C.text2 });
    items.forEach(([h, d], i) => {
      const y = 2.75 + i * 1.3;
      seg(s, x, y - 0.12, x + 5.3, y - 0.12, { color: P.stone, width: 0.5 }, "rule");
      text(s, h, { x, y, w: 5.3, h: 0.4, fontSize: 16, bold: true });
      mono(s, d, { x, y: y + 0.42, w: 5.3, h: 0.6, fontSize: 11 });
    });
  };
  col(L, "Decided by physics", "Hardware and weather", [
    ["How much heat a fixed set-point needs", "U·A·(T − T_out): both controllers +0.5 % apart"],
    ["Whether the heater is big enough", "300 W/m²: 13.6 °C on a Naryn night, for both"],
    ["Summer overheating", "no cooling in the model: RMSE > 1 °C in summer for both"]], C.accent2);
  col(7.25, "Decided by the algorithm", "Control", [
    ["When to heat", "temperature integration: −10.1 % with the forecast"],
    ["How smoothly", "heater movement −24 % (hold) and −62 % (TI)"],
    ["How close to the goal", "cold-side error −26 %; daily-mean shortfall ≤ 0.02 °C vs ≤ 0.13 °C"]], C.accent1);
  s.addNotes("This slide separates the two kinds of limit. Physics decides how much heat a fixed set-point needs, whether the heater is big enough, and whether summer overheating can be removed without cooling. No controller can change those. The algorithm decides when to heat, how smoothly, and how closely the goal is met, and that is where the NN-MPC adds value.");

  // 20 · Trust in the simulation
  s = slide("PAPER_TITLE");
  s.addText("How far can the simulation be trusted?", { placeholder: "title" });
  const trust = [["2.32 °C", "emulator error on measured days left out of the calibration (2.16 °C on days used)", "MEASURED DATA", P.forest],
    ["0.42 °C", "network error 1 h ahead in closed loop, after retraining on heated greenhouses (0.97 °C before)", "SIMULATED", P.sage],
    ["13.0–13.5 %", "TI saving when heater, vents, floor store or cover loss change by ±30 % in the emulator only", "SIMULATED", P.sage]];
  trust.forEach(([v, d, tag, tc], i) => {
    const x = L + i * 4.0;
    seg(s, x, 1.9, x + 3.6, 1.9, { color: P.forest, width: 1.5 }, "rule");
    rect(s, x, 2.2, 1.6, 0.28, tc, "tag");
    mono(s, tag, { x, y: 2.2, w: 1.6, h: 0.28, fontSize: 9, color: C.background1, align: "center", valign: "middle" });
    big(s, v, x, 2.75, 3.85, 44, C.text1);
    text(s, d, { x, y: 3.85, w: 3.5, h: 1.4, fontSize: 15 });
  });
  text(s, "Limits: one measured week, never heated or ventilated, so heater and vent sizes are assumed; one-zone model with hourly weather; no field test.",
    { x: L, y: 5.85, w: CW, h: 0.8, fontSize: 16, italic: true, color: C.accent3 });
  s.addNotes("Three checks of the test bed. The emulator was validated by leaving each measured day out of the calibration: the error grows only from 2.16 to 2.32 °C. The network had to be retrained on warm-start days, which halved its one-hour error in closed loop. And changing the uncertain emulator parameters by 30 % in either direction does not change the conclusions. The limits remain: one measured week, assumed actuator sizes, and no field test.");

  // =============== ACT IV — THE VERDICT ===============
  section("IV · The verdict");

  // 21 · Matrix
  s = slide("PAPER_TITLE");
  s.addText("Comparison matrix", { placeholder: "title" });
  const hd = (t, color) => ({ text: t, options: { bold: true, color, fontFace: MONO, fontSize: 12 } });
  const win = (t) => ({ text: nb(t), options: { bold: true, color: P.forest } });
  const row = (a, b2, c) => [{ text: a, options: { color: P.ink } }, typeof b2 === "string" ? nb(b2) : b2, typeof c === "string" ? nb(c) : c];
  s.addTable([
    [hd("", P.ink), hd("PID", P.terra), hd("NN-MPC", P.forest)],
    row("Energy, hold 22 °C (27 days)", win("7725 kWh"), "7761 kWh (+0.47 %)"),
    row("Energy, temperature integration (26 days)", "6627 kWh (day/night schedule)", win("5959 kWh (−10.1 %)")),
    row("Cold-side error, hold 22 °C", "0.040 °C", win("0.029 °C (−26 %)")),
    row("Heater movement, hold 22 °C", "4372 %", win("3337 % (−24 %)")),
    row("Vent movement, hold 22 °C", win("3720 %"), "5937 % (+60 %)"),
    row("Lowest temperature, TI (limit 18 °C)", win("19.76 °C"), "17.85 °C (soft limit, ≤ 0.15 °C under)"),
    row("Compute per step", win("< 0.1 ms"), "20 ms (1 h) · 103 ms (6 h)"),
    row("Needs", win("set-points and gains"), "training data, a network, a forecast"),
    row("Heater too small (300 W/m², Naryn)", "13.6 °C minimum", "13.6 °C minimum — identical"),
  ], { x: L, y: 1.4, w: CW, colW: [4.4, 3.5, CW - 7.9], fontFace: BODY, fontSize: 13, color: P.ink,
    border: { type: "solid", pt: 0.5, color: P.stone }, fill: { color: P.paper }, rowH: 0.5, valign: "middle",
    margin: [3, 6, 3, 6], objectName: "Comparison matrix" });
  mono(s, "Bold: the better value in each row. All values simulated, from results/comparison.", { x: L, y: 6.55, w: CW, h: 0.3, fontSize: 10, color: C.accent3 });
  s.addNotes("The verdict in one table. The PID is better or equal on energy at a fixed set-point, vent movement, the lowest temperature under temperature integration, compute time and simplicity. The NN-MPC is better on energy under temperature integration, cold-side error and heater movement. When the heater is too small, both are identical.");

  // 22 · Conclusion
  s = slide("PAPER_BLANK");
  label(s, "Conclusion", L, 0.8, 4);
  const concl = [["PID is enough when", C.accent2, P.terra, ["the set-point is fixed: energy is set by physics (+0.5 %, ≤ 0.1 % possible)",
    "the heater is at its limit: no controller helps", "simplicity matters: no model, no training data, < 0.1 ms per step"]],
  ["NN-MPC adds value when", C.accent1, P.forest, ["the goal leaves freedom in time: −10.1 % under temperature integration",
    "sunny seasons: −17 % in April, −20 % in July (Kyrgyz weather)", "smooth actuation matters: −24 % heater movement; 20–103 ms per step fits real time"]]];
  concl.forEach(([h, color, line, items], i) => {
    const x = L + i * 6.15;
    seg(s, x, 1.3, x + 5.6, 1.3, { color: line, width: 2.5 }, "rule");
    text(s, h, { x, y: 1.5, w: 5.6, h: 0.6, fontFace: HEAD, fontSize: 26, color });
    items.forEach((t, j) => text(s, t, { x, y: 2.3 + j * 0.75, w: 5.6, h: 0.7, fontSize: 15 }));
  });
  seg(s, L, 4.85, R, 4.85, { color: P.stone, width: 0.75 }, "rule");
  text(s, "The algorithm decides when to heat. Physics decides how much.", { x: L, y: 5.1, w: CW, h: 1.0,
    fontFace: HEAD, fontSize: 34, italic: true, color: C.text2 });
  s.addNotes("When is the PID sufficient? When the set-point is fixed, because then the energy is fixed by physics; when the heater is at its limit; and when simplicity matters. When does the NN-MPC add value? When the goal leaves freedom in time, like temperature integration, especially in sunny seasons, and when smooth actuation matters. In one sentence: the algorithm decides when to heat; physics decides how much.");

  // 23 · Sources
  s = slide("PAPER_SIDE");
  s.addText("Sources", { placeholder: "title" });
  const refs = ["Smart Greenhouse Climate Dataset, Texcoco 2025 (Kaggle, devdope)",
    "Open-Meteo Historical Weather API; Hersbach et al., ERA5, QJRMS 2020",
    "Rawlings, Mayne, Diehl. Model Predictive Control, 2nd ed., 2017",
    "Åström, Hägglund. Advanced PID Control, ISA 2006",
    "Andersson et al. CasADi, Math. Prog. Comp. 11, 2019",
    "Kraft. A software package for SQP, DFVLR 1988; Virtanen et al. SciPy, 2020",
    "Light. Mosquitto: server and client implementation of MQTT, JOSS 2017",
    "Vanthoor et al. A greenhouse climate model, Biosyst. Eng. 2011",
    "Körner, Challa. Temperature integration, Comp. Electron. Agric. 2003",
    "Efron, Tibshirani. An Introduction to the Bootstrap, 1993",
    "Cover photo: Choi Kwang-mo, tomato greenhouse, 2020, CC0, Wikimedia Commons"];
  refs.forEach((t, i) => {
    mono(s, String(i + 1).padStart(2, "0"), { x: 5.0, y: 0.9 + i * 0.52, w: 0.5, h: 0.3, fontSize: 10, color: C.accent3 });
    text(s, t, { x: 5.55, y: 0.87 + i * 0.52, w: 7.0, h: 0.4, fontSize: 13 });
  });
  text(s, "Full list and methods: final report, reports/final/report.pdf", { x: L, y: 3.7, w: 3.7, h: 0.8, fontSize: 13, color: C.accent3 });
  s.addNotes("The main sources; the full list is in the final report.");

  // 24 · Q&A
  s = slide("FOREST");
  s.addText("Questions", { placeholder: "title" });
  s.addText("github.com/Snj203/Edge-AI-Greenhouse-Microclimate-Control-Project", { placeholder: "body" });
  s.addNotes("Thank you. Questions are welcome; the code, the report and all results are in the repository.");

  await pres.writeFile({ fileName: OUT });
  if (APPLY_THEME) await require(APPLY_THEME).applyTheme(OUT, THEME);
  console.log("saved " + OUT);
}

build().catch((e) => { console.error(e); process.exit(1); });
