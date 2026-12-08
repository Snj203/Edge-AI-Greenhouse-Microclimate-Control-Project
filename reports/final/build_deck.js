// Final presentation: reports/final/greenhouse_final.pptx
//
//   npm install pptxgenjs react-icons react react-dom sharp      (in any folder; then set NODE_PATH to its node_modules)
//   node reports/final/build_deck.js
//
// Numbers come from results/comparison, results/sensitivity, results/calibration and results/surrogate
// (see reports/final/report.md); time-series figures are the PNGs of scripts/plot_results.py.

const path = require("path");
const pptxgen = require("pptxgenjs");
const React = require("react");
const RDS = require("react-dom/server");
const sharp = require("sharp");
const fa = require("react-icons/fa");

const ROOT = path.resolve(__dirname, "..", "..");
const OUT = path.join(__dirname, "greenhouse_final.pptx");
const FIG = (f) => path.join(ROOT, "results", "final", f);
const APPLY_THEME = process.env.PPTX_SKILL
  ? path.join(process.env.PPTX_SKILL, "scripts", "apply_theme.js") : null;

const THEME = {
  name: "Greenhouse Forest", headFontFace: "Cambria", bodyFontFace: "Calibri",
  colors: {
    dk1: "1B1B1B", lt1: "FFFFFF", dk2: "1E4D36", lt2: "EEF3EC",
    accent1: "257DE0", accent2: "F47230", accent3: "00B894", accent4: "2F855A",
    accent5: "D28E05", accent6: "6A4CE2", hlink: "1B64BE", folHlink: "6A4CE2",
  },
};
const HEX = THEME.colors;
const MUTED = "5F6B64";      // captions, footer (hex: used where scheme colours are not allowed too)
const GRID = "DDE3DE";

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE";  // 13.333 x 7.5 in
pres.title = "Edge-AI Greenhouse Microclimate Control - final presentation";
pres.author = "Minbaev Sanzhar";
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
const C = pres.SchemeColor;
const W = 13.333;
const W4 = 2.875, STEP4 = 3.075;   // four columns from x = 0.6 to 12.7

// ---------- layouts ----------
pres.defineSlideMaster({
  title: "TITLE_DARK",
  background: { color: HEX.dk2 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.8, y: 2.1, w: 7.9, h: 1.9, fontSize: 40, bold: true,
      color: C.background1, valign: "bottom", align: "left" }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: 0.8, y: 4.15, w: 7.9, h: 1.0, fontSize: 18,
      color: C.background2, align: "left" }, text: "" } },
  ],
});
pres.defineSlideMaster({
  title: "CLOSING_DARK",
  background: { color: HEX.dk2 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.8, y: 2.3, w: 11.7, h: 1.5, fontSize: 44, bold: true,
      color: C.background1, valign: "bottom", align: "left" }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: 0.8, y: 4.0, w: 11.7, h: 1.2, fontSize: 18,
      color: C.background2, align: "left" }, text: "" } },
  ],
});
pres.defineSlideMaster({
  title: "CONTENT",
  background: { color: "FFFFFF" },
  margin: [0.4, 0.6, 0.6, 0.6],
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.3, w: 12.1, h: 0.85, fontSize: 30, bold: true,
      color: C.text2, valign: "middle", align: "left", margin: 0 }, text: "" } },
    { text: { text: "Edge-AI Greenhouse Microclimate Control  ·  Final presentation",
      options: { x: 0.6, y: 7.02, w: 8, h: 0.3, fontSize: 10, color: MUTED, margin: 0 } } },
  ],
  slideNumber: { x: 12.1, y: 7.02, w: 0.6, h: 0.3, fontSize: 10, color: MUTED, align: "right" },
});

// ---------- helpers ----------
const iconCache = {};
async function icon(name, color = "#FFFFFF") {
  const key = name + color;
  if (!iconCache[key]) {
    const svg = RDS.renderToStaticMarkup(React.createElement(fa[name], { color, size: "256" }));
    const buf = await sharp(Buffer.from(svg)).png().toBuffer();
    iconCache[key] = "image/png;base64," + buf.toString("base64");
  }
  return iconCache[key];
}
async function iconCircle(slide, name, x, y, d, fill = C.accent4, objectName = "icon") {
  slide.addShape(pres.shapes.OVAL, { x, y, w: d, h: d, fill: { color: fill }, line: { color: fill, width: 0 },
    objectName: objectName + " circle" });
  slide.addImage({ data: await icon(name), x: x + d * 0.24, y: y + d * 0.24, w: d * 0.52, h: d * 0.52,
    altText: objectName, objectName });
}
function card(slide, x, y, w, h, fill = C.background2, name = "card") {
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.08, fill: { color: fill },
    line: { color: fill, width: 0 }, objectName: name });
}
const NB = "\u00A0";
function nb(t) {
  return t.replace(/(\d) (%|°C|ms|kWh|h\b|min\b|W\/)/g, "$1" + NB + "$2").replace(/([<>≤≥≈±]) (?=\d)/g, "$1" + NB);
}
function nbRuns(t) {
  return typeof t === "string" ? nb(t) : t.map((r) => ({ ...r, text: nb(r.text) }));
}
function text(slide, t, opts) {
  slide.addText(nbRuns(t), { isTextBox: true, margin: 0, fontSize: 14, color: C.text1, valign: "top", ...opts });
}
function stat(slide, x, y, w, value, label, color = C.text2, size = 34) {
  text(slide, value, { x, y, w, h: 0.65, fontSize: size, bold: true, color, fontFace: THEME.headFontFace,
    valign: "bottom", objectName: "stat " + label });
  text(slide, label, { x, y: y + 0.7, w, h: 0.62, fontSize: 12, color: MUTED });
}
function bullets(slide, items, opts) {
  const runs = items.map((it, i) => {
    const t = typeof it === "string" ? [{ text: it }] : it;
    return t.map((r, j) => ({ text: nb(r.text), options: { ...(r.options || {}),
      ...(j === 0 ? { bullet: { indent: 14 } } : {}),
      ...(j === t.length - 1 && i < items.length - 1 ? { breakLine: true } : {}) } }));
  }).flat();
  slide.addText(runs, { isTextBox: true, margin: 0, fontSize: 14, color: C.text1, valign: "top",
    paraSpaceAfter: 6, ...opts });
}
const b = (t) => ({ text: t, options: { bold: true } });
const r = (t) => ({ text: t });
async function image(slide, file, x, y, maxW, maxH, alt) {
  const m = await sharp(file).metadata();
  const s = Math.min(maxW / m.width, maxH / m.height);
  const w = m.width * s, h = m.height * s;
  slide.addImage({ path: file, x: x + (maxW - w) / 2, y, w, h, altText: alt, objectName: alt });
  return { w, h };
}
const chartBase = {
  catAxisLabelColor: "444444", valAxisLabelColor: "444444", catAxisLabelFontFace: "+mn-lt",
  valAxisLabelFontFace: "+mn-lt", catAxisLabelFontSize: 11, valAxisLabelFontSize: 11,
  valGridLine: { color: GRID, size: 0.75 }, catGridLine: { style: "none" },
  dataLabelFontFace: "+mn-lt", dataLabelFontSize: 10, dataLabelColor: "333333",
  legendFontFace: "+mn-lt", legendFontSize: 11, legendColor: "333333",
  titleFontFace: "+mn-lt", titleFontSize: 13, titleColor: "333333",
  valAxisTitleFontFace: "+mn-lt", valAxisTitleFontSize: 11, valAxisTitleColor: "555555",
  catAxisLineShow: true, valAxisLineShow: false,
};

let sectionTitle = "";
function addSlide(master = "CONTENT") {
  return pres.addSlide({ masterName: master, sectionTitle });
}
function section(t) { sectionTitle = t; pres.addSection({ title: t }); }

async function build() {
  // ================= Introduction =================
  section("Introduction");

  // 1. Title
  let s = addSlide("TITLE_DARK");
  s.addText("Edge-AI Greenhouse Microclimate Control", { placeholder: "title" });
  s.addText("Neural-network model predictive control (NN-MPC) vs PID: final results", { placeholder: "body" });
  s.addImage({ data: await icon("FaLeaf", "#" + HEX.lt2), x: 0.8, y: 1.15, w: 0.7, h: 0.7, altText: "leaf", objectName: "logo" });
  text(s, "Final presentation  ·  Minbaev Sanzhar, COMSE-23  ·  December 2026",
    { x: 0.8, y: 6.45, w: 8, h: 0.4, fontSize: 13, color: C.background2 });
  const heads = [["−10.1 %", "energy vs a day/night PID\nunder temperature integration"],
    ["27 days", "of evaluation, 12 of them\nreal Kyrgyz weather"], ["103 ms", "mean NN-MPC step over MQTT\n(limit 500 ms)"]];
  heads.forEach(([v, l], i) => {
    const y = 1.35 + i * 1.75;
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 9.4, y, w: 3.3, h: 1.5, rectRadius: 0.08,
      fill: { color: "2A6247" }, line: { color: "2A6247", width: 0 }, objectName: "headline card " + (i + 1) });
    text(s, v, { x: 9.65, y: y + 0.12, w: 2.9, h: 0.6, fontSize: 30, bold: true, color: C.background1,
      fontFace: THEME.headFontFace });
    text(s, l, { x: 9.65, y: y + 0.75, w: 2.9, h: 0.65, fontSize: 12, color: C.background2 });
  });
  s.addNotes("The project controls the climate of a greenhouse with a neural-network model predictive controller and compares it with a classic PID. Everything runs in simulation, with a real-time MQTT loop between the greenhouse emulator and the controller. The three numbers on the right are the main results: about 10 % energy saved under temperature integration, evaluation on 27 days including real Kyrgyz weather, and real-time steps far below the 500 ms budget.");

  // 2. Problem
  s = addSlide();
  s.addText("Heat at night, ventilation by day", { placeholder: "title" });
  const probs = [["FaFire", C.accent2, "Energy", "Heating is the largest running cost of a greenhouse, more so in a Kyrgyz winter."],
    ["FaClock", C.text2, "PID reacts late", "A PID acts on the error that is already there; it cannot see the morning sun coming."],
    ["FaBrain", C.accent1, "Plan ahead", "Model predictive control plans heater and vents hours ahead with a model of the greenhouse; here the model is a neural network."]];
  for (let i = 0; i < probs.length; i++) {
    const [ic, col, h, d] = probs[i];
    const y = 1.55 + i * 1.65;
    await iconCircle(s, ic, 0.6, y, 0.75, col, h);
    text(s, h, { x: 1.6, y, w: 5.6, h: 0.4, fontSize: 18, bold: true, color: C.text2 });
    text(s, d, { x: 1.6, y: y + 0.45, w: 5.6, h: 0.9, fontSize: 14 });
  }
  card(s, 7.7, 1.45, 5.0, 4.95);
  text(s, "Real greenhouse without climate control", { x: 8.0, y: 1.65, w: 4.4, h: 0.4, fontSize: 14, bold: true, color: C.text2 });
  stat(s, 8.0, 2.2, 4.4, "55 %", "of the time below 20 °C", C.accent1, 36);
  stat(s, 8.0, 3.55, 4.4, "32 %", "of the time above 24 °C", C.accent2, 36);
  stat(s, 8.0, 4.9, 4.4, "15 %", "energy saving the project plan asks of NN-MPC", C.text2, 36);
  text(s, "Texcoco, Mexico, 11–17 Sep 2025 (Kaggle dataset)", { x: 0.6, y: 6.55, w: 7, h: 0.3, fontSize: 11, color: MUTED });
  s.addNotes("The real greenhouse in the dataset has no heating or ventilation: more than half of the time it is too cold, a third of the time too hot. It needs heat at night and ventilation by day. A PID only reacts to the current error; MPC plans ahead with a model. The plan's target was at least 15 % energy saving.");

  // 3. Objectives
  s = addSlide();
  s.addText("Objectives and scope", { placeholder: "title" });
  card(s, 0.6, 1.35, 12.1, 0.75);
  await iconCircle(s, "FaQuestion", 0.8, 1.45, 0.55, C.text2, "question");
  text(s, [b("Research question: "), { text: "how does NN-MPC compare to PID in energy efficiency and climate stability?", options: { italic: true } }],
    { x: 1.55, y: 1.45, w: 10.9, h: 0.55, fontSize: 16, valign: "middle" });
  const objs = [["Emulator", "Physics model calibrated on a real week, then validated"],
    ["Neural network", "Predicts the greenhouse 5 min ahead (error < 0.5 °C)"],
    ["PID baseline", "Tuned on separate days: constant, band, day/night"],
    ["NN-MPC", "Plans heater and vents ahead, < 500 ms per step"],
    ["Comparison", "Energy and climate on the same 27 days, paired statistics"],
    ["Real-time loop", "Sensors, controller and actuators talk over MQTT"],
    ["Kyrgyzstan", "Real 2023 / 2024 weather of 4 cities (Open-Meteo)"]];
  for (let i = 0; i < 8; i++) {
    const x = 0.6 + (i % 4) * STEP4, y = 2.4 + Math.floor(i / 4) * 2.15;
    if (i === 7) {
      card(s, x, y, W4, 1.9, "F7F8F7", "scope card");
      text(s, [{ text: "In scope: ", options: { bold: true, color: C.accent4 } }, { text: "air temperature with heater and vents; RH, VPD, light, soil monitored", options: { breakLine: true } },
        { text: "Out of scope: ", options: { bold: true, color: C.accent2, paraSpaceBefore: 6 } }, r("CO₂, cooling, hardware, sensor noise")],
        { x: x + 0.2, y: y + 0.15, w: 2.5, h: 1.65, fontSize: 12 });
      continue;
    }
    card(s, x, y, W4, 1.9);
    s.addShape(pres.shapes.OVAL, { x: x + 0.2, y: y + 0.2, w: 0.5, h: 0.5, fill: { color: i === 6 ? C.accent1 : C.accent4 },
      line: { color: i === 6 ? C.accent1 : C.accent4, width: 0 }, objectName: "number " + (i + 1) });
    text(s, String(i + 1), { x: x + 0.2, y: y + 0.2, w: 0.5, h: 0.5, fontSize: 16, bold: true, color: C.background1, align: "center", valign: "middle" });
    text(s, objs[i][0], { x: x + 0.85, y: y + 0.22, w: 1.95, h: 0.45, fontSize: 16, bold: true, color: C.text2, valign: "middle" });
    text(s, objs[i][1], { x: x + 0.2, y: y + 0.85, w: 2.5, h: 0.95, fontSize: 13 });
  }
  s.addNotes("Seven objectives, from the emulator to the comparison; the seventh, real weather of Kyrgyzstan, was added after the midterm. The plan's criteria: network error below 0.5 °C, compute time below 500 ms per step, at least 15 % energy saving and temperature RMSE of at most 1 °C.");

  // 4. Stages
  s = addSlide();
  s.addText("All eight stages are done", { placeholder: "title" });
  const stages = [["Environment, data, emulator", "Data cleaning, physics emulator, calibration, emulator over MQTT"],
    ["Surrogate network", "Training data, MLP, evaluation, actuator check"],
    ["PID and experiment setup", "Grid-search tuning, warm start, metrics"],
    ["NN-MPC", "CasADi gradients, SLSQP, γ tuning, first comparison"],
    ["Real weather", "Open-Meteo Kyrgyzstan, retraining on heated days"],
    ["Full comparison", "27 days, band and TI goals, day/night PID, statistics"],
    ["Emulator validation", "Leave-one-day-out, plausibility, ±30 % sensitivity"],
    ["Results", "Figures, final report, this presentation"]];
  text(s, "By the midterm", { x: 0.6, y: 1.35, w: 6, h: 0.35, fontSize: 14, bold: true, color: C.accent4 });
  text(s, "Added for the final", { x: 0.6, y: 3.95, w: 6, h: 0.35, fontSize: 14, bold: true, color: C.accent1 });
  for (let i = 0; i < 8; i++) {
    const x = 0.6 + (i % 4) * STEP4, y = i < 4 ? 1.8 : 4.4;
    const col = i < 4 ? C.accent4 : C.accent1;
    card(s, x, y, W4, 1.9);
    await iconCircle(s, "FaCheck", x + 0.2, y + 0.2, 0.5, col, "stage " + (i + 1) + " done");
    text(s, "Stage " + (i + 1), { x: x + 0.85, y: y + 0.17, w: 1.9, h: 0.3, fontSize: 12, color: MUTED });
    text(s, stages[i][0], { x: x + 0.85, y: y + 0.45, w: 1.95, h: 0.55, fontSize: 14, bold: true, color: C.text2 });
    text(s, stages[i][1], { x: x + 0.2, y: y + 1.05, w: 2.55, h: 0.8, fontSize: 12 });
  }
  text(s, "61 automated tests pass  ·  every number in this deck is produced by a script in scripts/",
    { x: 0.6, y: 6.5, w: 12.1, h: 0.3, fontSize: 12, color: MUTED });
  s.addNotes("Stages 1 to 4 were presented at the midterm. For the final: real weather of Kyrgyzstan and retraining of the network, the full comparison on 27 days with fair goals and statistics, a validation of the self-written emulator, and the results, report and this presentation.");

  // ================= Methodology =================
  section("Methodology");

  // 5. Architecture
  s = addSlide();
  s.addText("System architecture", { placeholder: "title" });
  await image(s, FIG("architecture.png"), 0.6, 1.4, 12.1, 5.0, "System architecture diagram");
  s.addNotes("The real data calibrate the emulator, which plays the greenhouse. The controller is a separate program that only sees MQTT messages, exactly as with real sensors and actuators. Every 5 simulated minutes the emulator publishes the readings and the weather forecast, and the controller answers with heater and vent commands. The network is trained on emulator days and is the model inside the NN-MPC. The experiment runner runs all days and controllers and computes the statistics.");

  // 6. Kyrgyz weather
  s = addSlide();
  s.addText("Real weather of Kyrgyzstan", { placeholder: "title" });
  s.addChart(pres.charts.BAR, [
    { name: "January", labels: ["Bishkek", "Osh", "Naryn", "Cholpon-Ata"], values: [0.8, 3.4, -4.2, -0.3] },
    { name: "April", labels: ["Bishkek", "Osh", "Naryn", "Cholpon-Ata"], values: [12.6, 14.0, 7.2, 7.9] },
    { name: "July", labels: ["Bishkek", "Osh", "Naryn", "Cholpon-Ata"], values: [23.9, 25.4, 17.6, 17.5] },
  ], { ...chartBase, x: 0.6, y: 1.35, w: 7.0, h: 5.35, barDir: "col", barGrouping: "clustered", barGapWidthPct: 60,
    chartColors: [HEX.accent1, HEX.accent3, HEX.accent2], showLegend: true, legendPos: "t",
    showValue: true, dataLabelPosition: "outEnd", dataLabelFormatCode: "0.0",
    showTitle: true, title: "Outdoor mean temperature of the 12 evaluation days (2024), °C",
    valAxisMinVal: -10, valAxisMaxVal: 30, valAxisMajorUnit: 10, objectName: "Kyrgyz evaluation days chart" });
  const kgRows = [["FaCloudSun", "Source", "Open-Meteo archive API (ERA5 reanalysis), hourly, no API key"],
    ["FaMapMarkerAlt", "Cities and months", "Bishkek, Osh, Naryn (2040 m), Cholpon-Ata · January, April, July"],
    ["FaSyncAlt", "No leakage", "2023 trains the network and tunes the controllers; 2024 only evaluates"],
    ["FaCalendarCheck", "Representative day", "the day whose mean is closest to the month's median"]];
  for (let i = 0; i < kgRows.length; i++) {
    const [ic, h, d] = kgRows[i];
    const y = 1.5 + i * 1.3;
    await iconCircle(s, ic, 8.0, y, 0.6, C.accent4, h);
    text(s, h, { x: 8.8, y: y - 0.02, w: 3.9, h: 0.35, fontSize: 15, bold: true, color: C.text2 });
    text(s, d, { x: 8.8, y: y + 0.36, w: 3.9, h: 0.75, fontSize: 13 });
  }
  s.addNotes("New since the midterm: real hourly weather of four Kyrgyz cities from the Open-Meteo archive, which is based on the ERA5 reanalysis. 2023 is used to train the network and tune the controllers, 2024 only for evaluation. For each city and month the evaluation day is the one closest to the month's median, so January days go down to minus 10 degrees in Naryn. With a 300 W/m² heater no January night could be held at 22 °C, so the heater was raised to 500 W/m², which matches the cover's heat loss at the coldest training hour.");

  // 7. Emulator
  s = addSlide();
  s.addText("The emulator: calibrated, then checked", { placeholder: "title" });
  bullets(s, [
    [b("Physics: "), r("energy and water balance, 5 states incl. a hidden floor heat store, Runge–Kutta 4")],
    [b("Calibrated "), r("by least squares on the real week, heater and vents off")],
    [b("Cross-validated: "), r("refit without each day, scored on that day")],
    [b("Plausible: "), r("cover loss 9.2 W/(m²·K) ≈ single film; heater 500 W/m² ≈ U·ΔT at −26 °C")],
  ], { x: 0.6, y: 1.45, w: 5.7, h: 3.0, fontSize: 16, paraSpaceAfter: 10 });
  stat(s, 0.6, 4.55, 1.8, "2.14 °C", "temperature RMSE, whole week", C.text2, 28);
  stat(s, 2.55, 4.55, 1.8, "2.32 °C", "on days left out of the fit", C.accent1, 28);
  stat(s, 4.5, 4.55, 1.7, "0.90", "R², temperature", C.text2, 28);
  text(s, "Both controllers run on the same emulator, so its ≈ 2 °C error favours neither.",
    { x: 0.6, y: 6.05, w: 5.6, h: 0.6, fontSize: 13, italic: true, color: MUTED });
  s.addChart(pres.charts.BAR, [
    { name: "day used in the fit", labels: ["12 Sep", "13 Sep", "14 Sep", "15 Sep", "16 Sep", "17 Sep"], values: [2.04, 2.44, 2.22, 1.79, 1.97, 2.50] },
    { name: "day left out of the fit", labels: ["12 Sep", "13 Sep", "14 Sep", "15 Sep", "16 Sep", "17 Sep"], values: [2.26, 2.52, 2.45, 2.00, 2.07, 2.62] },
  ], { ...chartBase, x: 6.7, y: 1.35, w: 6.0, h: 5.35, barDir: "col", barGrouping: "clustered", barGapWidthPct: 50,
    chartColors: ["9DC8F7", HEX.accent1], showLegend: true, legendPos: "t", showValue: true, dataLabelPosition: "outEnd",
    dataLabelFormatCode: "0.0", valAxisMinVal: 0, valAxisMaxVal: 3, valAxisMajorUnit: 0.5,
    showTitle: true, title: "Air-temperature RMSE per day, °C (leave-one-day-out)", objectName: "Calibration cross-validation chart" });
  s.addNotes("The emulator was written in this project, so it had to be checked. Leave one day out: the parameters are refitted without a day and scored on that day. The error grows only from 2.16 to 2.32 °C, so the calibration does not over-fit. The fitted values are physically plausible against engineering references. The remaining 2 °C error is the limit of a one-zone model with hourly weather; since both controllers run on the same emulator it does not favour either.");

  // 8. Network
  s = addSlide();
  s.addText("Surrogate network: trained on heated greenhouses", { placeholder: "title" });
  const nn = [["12", "inputs", "5F6B64"], ["64", "ReLU", HEX.accent4], ["32", "ReLU", HEX.accent4], ["6", "outputs", "5F6B64"]];
  nn.forEach(([n, l, col], i) => {
    const x = 0.6 + i * 1.45;
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y: 1.45, w: 1.1, h: 1.05, rectRadius: 0.08, fill: { color: col },
      line: { color: col, width: 0 }, objectName: "layer " + n });
    text(s, n, { x, y: 1.5, w: 1.1, h: 0.55, fontSize: 24, bold: true, color: C.background1, align: "center" });
    text(s, l, { x, y: 2.05, w: 1.1, h: 0.35, fontSize: 11, color: C.background1, align: "center" });
    if (i < 3) s.addShape(pres.shapes.LINE, { x: x + 1.12, y: 1.97, w: 0.3, h: 0, line: { color: MUTED, width: 1.5, endArrowType: "triangle" } });
  });
  bullets(s, [
    [b("450 emulator days: "), r("synthetic, Texcoco, 180 Kyrgyz 2023 days")],
    [b("70 % start heated "), r("(5 days of thermostat): the floor store is hidden from the network")],
    [b("Split by whole days; "), r("the evaluation days' weather is never used")],
  ], { x: 0.6, y: 2.85, w: 5.7, h: 2.1, fontSize: 16, paraSpaceAfter: 10 });
  stat(s, 0.6, 4.95, 2.6, "0.049 °C", "5 min ahead (target < 0.5 °C)", C.text2, 28);
  stat(s, 3.4, 4.95, 2.9, "0.97 → 0.42 °C", "1 h closed-loop error, before → after retraining", C.accent1, 28);
  s.addChart(pres.charts.LINE, [
    { name: "cold-start training (earlier)", labels: ["1 h", "3 h", "6 h", "12 h"], values: [0.97, 1.48, 1.41, 1.60] },
    { name: "warm-start training (current)", labels: ["1 h", "3 h", "6 h", "12 h"], values: [0.42, 0.73, 0.96, 2.25] },
  ], { ...chartBase, x: 6.7, y: 1.35, w: 6.0, h: 5.35, chartColors: [HEX.accent2, HEX.accent1], lineSize: 2.5,
    lineDataSymbol: "circle", lineDataSymbolSize: 9, showLegend: true, legendPos: "t", showValue: true,
    dataLabelPosition: "t", dataLabelFormatCode: "0.00", valAxisMinVal: 0, valAxisMaxVal: 2.5, valAxisMajorUnit: 0.5,
    showTitle: true, title: "Error at the end of the horizon, °C (324 closed-loop starts)",
    objectName: "Network rollout error chart" });
  s.addNotes("A small network predicts the greenhouse 5 minutes ahead; chaining it gives the forecast the MPC needs. The first network had seen almost only greenhouses that start cold and under-predicted a heated greenhouse by up to 1 °C, because the floor heat store is not one of its inputs. Retraining with 70 % warm-start days halved the error up to 6 hours. Beyond 6 hours the error grows quickly, so the temperature-integration controller uses a 6-hour horizon.");

  // 9. Controllers
  s = addSlide();
  s.addText("Two controllers, three goals", { placeholder: "title" });
  const cols = [["PID: reacts", "FaSlidersH", C.accent2, "u = Kp·e + Ki·Σe·Δt,  e = set-point − T",
    [["Hold 22 °C", "heat to 22 °C, vents above 23 °C"], ["Band 21–23 °C", "heat to 21 °C, vents above 23 °C"],
     ["Temperature integration", "day/night schedule 20.5 / 24.5 °C, switched by the sun"]]],
    ["NN-MPC: plans", "FaBrain", C.accent1, "min Σ α·kWh + β·D(T) + γ·Δu²   (network + forecast)",
    [["Hold 22 °C", "D = (T − 22)², 1 h horizon"], ["Band 21–23 °C", "D = distance outside the band, 1 h"],
     ["Temperature integration", "daily mean ≥ 22 °C, 18–27 °C, 6 h horizon"]]]];
  for (let i = 0; i < 2; i++) {
    const [h, ic, col, f, goals] = cols[i];
    const x = 0.6 + i * 6.2;
    card(s, x, 1.4, 5.9, 4.1);
    await iconCircle(s, ic, x + 0.25, 1.6, 0.65, col, h);
    text(s, h, { x: x + 1.1, y: 1.65, w: 4.6, h: 0.55, fontSize: 20, bold: true, color: C.text2, valign: "middle" });
    s.addShape(pres.shapes.RECTANGLE, { x: x + 0.25, y: 2.45, w: 5.4, h: 0.5, fill: { color: "FFFFFF" }, line: { color: "FFFFFF", width: 0 }, objectName: "formula" });
    text(s, f, { x: x + 0.4, y: 2.45, w: 5.2, h: 0.5, fontSize: 13, italic: true, valign: "middle" });
    goals.forEach(([g, d], j) => {
      text(s, [b(g + ": "), r(d)], { x: x + 0.3, y: 3.15 + j * 0.75, w: 5.35, h: 0.65, fontSize: 14 });
    });
  }
  card(s, 0.6, 5.75, 12.1, 0.95, "E8F1FC", "temperature integration card");
  await iconCircle(s, "FaSeedling", 0.8, 5.92, 0.6, C.accent4, "temperature integration");
  text(s, [b("Temperature integration (TI): "), r("plants respond to the daily mean temperature, so the daily mean must be ≥ 22 °C while the air may float within 18–27 °C. Same requirement for both controllers.")],
    { x: 1.6, y: 5.8, w: 10.9, h: 0.85, fontSize: 14, valign: "middle" });
  s.addNotes("Both controllers get the same three goals. Holding 22 °C is the plan's goal; the band lets both save energy inside 21 to 23 °C; temperature integration is a known horticultural practice where only the daily mean matters. The PID's best answer to TI is a fixed day/night schedule, tuned on separate days; the NN-MPC plans 6 hours ahead with the weather forecast. The NN-MPC uses an exact gradient from the network rebuilt in CasADi and the SLSQP optimiser.");

  // 10. Experiment design
  s = addSlide();
  s.addText("A fair experiment: 27 days, paired statistics", { placeholder: "title" });
  const groups = [["4", "Standard days", "real Texcoco 14 Sep + synthetic summer, winter, spring"],
    ["9", "Synthetic days", "the three profiles with new random seeds"],
    ["2", "Real Texcoco days", "16 and 17 Sep 2025"],
    ["12", "Kyrgyz days", "4 cities × January, April, July 2024"]];
  groups.forEach(([n, h, d], i) => {
    const x = 0.6 + i * STEP4;
    card(s, x, 1.4, W4, 2.1);
    text(s, n, { x: x + 0.25, y: 1.5, w: 1.0, h: 0.75, fontSize: 36, bold: true, color: i === 3 ? C.accent1 : C.text2, fontFace: THEME.headFontFace });
    text(s, h, { x: x + 1.2, y: 1.65, w: 1.6, h: 0.55, fontSize: 15, bold: true, color: C.text2, valign: "middle" });
    text(s, d, { x: x + 0.25, y: 2.4, w: 2.45, h: 0.95, fontSize: 14 });
  });
  text(s, "Fair by construction", { x: 0.6, y: 3.95, w: 5.9, h: 0.4, fontSize: 17, bold: true, color: C.text2 });
  bullets(s, ["Pairs with the same goal; unequal comfort shown only for reference",
    "Each controller starts warm at its own set-point (7 days of spin-up)",
    "Same weather and forecast for both; tuning days never evaluated"], { x: 0.6, y: 4.5, w: 5.9, h: 2.3, fontSize: 16, paraSpaceAfter: 12 });
  text(s, "Statistics", { x: 6.8, y: 3.95, w: 5.9, h: 0.4, fontSize: 17, bold: true, color: C.text2 });
  bullets(s, ["Totals over the days and days won / lost",
    "Bootstrap 95 % confidence interval of the mean daily difference",
    "Days with the heater at its limit > 1 h left out of energy totals"], { x: 6.8, y: 4.5, w: 5.9, h: 2.3, fontSize: 16, paraSpaceAfter: 12 });
  s.addNotes("The midterm compared 4 days. Now: 27 evaluation days in four groups, none of them used for tuning and none of their weather used for training. Each controller is warm-started at its own set-point, otherwise a controller with a lower set-point would get the floor's stored heat for free. Results are paired per day with bootstrap confidence intervals. One day, Naryn in January, is beyond the heater's capacity and is left out of the energy totals.");

  // ================= Real-time application =================
  section("Real-time application");

  // 11. MQTT and latency
  s = addSlide();
  s.addText("Real-time application: the MQTT loop", { placeholder: "title" });
  const flow = [["FaThermometerHalf", "1. Publish", "emulator sends readings + forecast"], ["FaServer", "2. Deliver", "Mosquitto routes the message"],
    ["FaMicrochip", "3. Compute", "controller solves its plan"], ["FaWind", "4. Apply", "heater and vents held for 5 min"]];
  for (let i = 0; i < flow.length; i++) {
    const [ic, h, d] = flow[i];
    const x = 0.6 + i * STEP4;
    await iconCircle(s, ic, x, 1.45, 0.65, [C.accent4, C.accent1, C.text2, C.accent2][i], h);
    text(s, h, { x: x + 0.8, y: 1.42, w: 2.1, h: 0.35, fontSize: 15, bold: true, color: C.text2 });
    text(s, d, { x: x + 0.8, y: 1.78, w: 2.1, h: 0.6, fontSize: 12 });
    if (i < 3) s.addShape(pres.shapes.LINE, { x: x + 2.78, y: 1.78, w: 0.22, h: 0, line: { color: MUTED, width: 1.5, endArrowType: "triangle" } });
  }
  s.addChart(pres.charts.BAR, [
    { name: "mean", labels: ["NN-MPC hold 22 °C (1 h)", "NN-MPC band (1 h)", "NN-MPC TI (6 h)"], values: [20.1, 19.1, 102.6] },
    { name: "slowest step", labels: ["NN-MPC hold 22 °C (1 h)", "NN-MPC band (1 h)", "NN-MPC TI (6 h)"], values: [95, 91, 372] },
  ], { ...chartBase, x: 0.6, y: 2.75, w: 7.6, h: 3.95, barDir: "bar", barGrouping: "clustered", barGapWidthPct: 50,
    chartColors: ["9DC8F7", HEX.accent1], showLegend: true, legendPos: "t", showValue: true, dataLabelPosition: "outEnd",
    dataLabelFormatCode: "0", valAxisMinVal: 0, valAxisMaxVal: 500, valAxisMajorUnit: 100, catAxisOrientation: "maxMin",
    showTitle: true, title: "Controller time per step over MQTT, ms (budget 500 ms)", objectName: "Latency chart" });
  card(s, 8.6, 2.75, 4.1, 3.95);
  stat(s, 8.9, 2.95, 3.6, "288 / 288", "commands received on every MQTT run", C.text2, 30);
  stat(s, 8.9, 4.2, 3.6, "0", "timeouts and steps over 500 ms", C.accent4, 30);
  stat(s, 8.9, 5.45, 3.6, "< 0.1 ms", "PID step, for comparison", C.accent2, 30);
  s.addNotes("This is the real-time part. Every 5 simulated minutes the emulator publishes the sensors and the forecast, the controller computes and publishes the command, and the emulator applies it. In lockstep mode the results are identical to direct calls, which the tests check. The NN-MPC needs about 20 ms per step, the temperature-integration version about 100 ms with a worst case of 372 ms, all under the 500 ms budget of an edge device; a Raspberry Pi measurement is future work.");

  // ================= Results =================
  section("Results");

  // 12. Fixed set-point
  s = addSlide();
  s.addText("At a fixed set-point there is no energy to save", { placeholder: "title" });
  await image(s, FIG("day_hold_winter.png"), 0.6, 1.35, 6.3, 5.4, "Winter day, PID and NN-MPC holding 22 °C");
  const fx = [["+0.47 %", "energy, NN-MPC vs PID (27 days)", C.accent2], ["≤ 0.1 %", "the most any controller could save: PID is only 0.04 °C off", C.text2],
    ["−24 %", "heater movement: a smoother heater", C.accent1], ["−26 %", "error on the cold side of 22 °C", C.accent1]];
  fx.forEach(([v, l, col], i) => {
    const x = 7.3 + (i % 2) * 2.75, y = 1.45 + Math.floor(i / 2) * 1.75;
    card(s, x, y, 2.55, 1.55);
    stat(s, x + 0.2, y + 0.1, 2.2, v, l, col, 28);
  });
  text(s, "Holding 22 °C, the heater must replace the losses U·A·(22 − T_out) whoever controls it. Energy changes only with the temperature that is held.",
    { x: 7.3, y: 5.05, w: 5.3, h: 1.4, fontSize: 14 });
  s.addNotes("This is the honest central finding. Holding 22 °C, the NN-MPC uses half a percent more energy than the PID. The reason is physics: at a fixed set-point the heater must replace the losses, which depend on the temperature held, not on the controller. The tuned PID is only 0.04 °C below 22 °C, worth about 0.1 % of energy, so no controller could save more. The NN-MPC wins in quality: a quarter less heater movement and a quarter smaller cold-side error.");

  // 13. Energy overview
  s = addSlide();
  s.addText("Energy is saved where the goal leaves freedom", { placeholder: "title" });
  s.addChart(pres.charts.BAR, [
    { name: "PID", labels: ["Hold 22 °C", "Band 21–23 °C", "Temperature integration"], values: [6892, 6160, 6627] },
    { name: "NN-MPC", labels: ["Hold 22 °C", "Band 21–23 °C", "Temperature integration"], values: [6928, 6194, 5959] },
  ], { ...chartBase, x: 0.6, y: 1.35, w: 8.0, h: 5.35, barDir: "col", barGrouping: "clustered", barGapWidthPct: 60,
    chartColors: [HEX.accent2, HEX.accent1], showLegend: true, legendPos: "t", showValue: true, dataLabelPosition: "outEnd",
    dataLabelFormatCode: "#,##0", valAxisMinVal: 0, valAxisMaxVal: 8000, valAxisMajorUnit: 2000,
    showTitle: true, title: "Total energy over 26 evaluation days, kWh", objectName: "Energy overview chart" });
  card(s, 9.0, 1.45, 3.7, 1.55);
  stat(s, 9.25, 1.55, 3.3, "+0.5 %", "hold 22 °C and band: NN-MPC ≈ PID", C.accent2, 30);
  card(s, 9.0, 3.2, 3.7, 1.55, "E8F1FC", "TI card");
  stat(s, 9.25, 3.3, 3.3, "−10.1 %", "temperature integration: NN-MPC uses the forecast", C.accent1, 30);
  text(s, "The plan-style comparison (NN-MPC in the band vs PID at 22 °C) gives −9.6 %, but only by holding a cooler greenhouse: a PID with the same band uses as much.",
    { x: 9.0, y: 5.0, w: 3.7, h: 1.7, fontSize: 12, color: MUTED });
  s.addNotes("The three goals side by side. With a fixed set-point or a fixed band both controllers use the same energy. Only temperature integration, where the controller decides when to heat, lets the NN-MPC's foresight pay off: 10 % less energy. The plan's comparison of NN-MPC in the band against PID at 22 °C would show almost 10 % too, but that saving comes from a cooler greenhouse, not from better control.");

  // 14. How TI saves
  s = addSlide();
  s.addText("How temperature integration saves energy", { placeholder: "title" });
  await image(s, FIG("ti_day_bishkek_apr.png"), 0.6, 1.3, 5.6, 5.55, "Temperature integration on 8 April 2024 in Bishkek");
  const how = [["FaSun", "The sun is free heat", "Knowing sunrise, NN-MPC lets the night cool to 18 °C; the sun lifts the daily mean."],
    ["FaClock", "No blind schedule", "The PID jumps to 24.5 °C at dawn (heater 100 %) and ends the day at 23.2 °C mean instead of 22."],
    ["FaMoon", "A cooler night loses less", "Losses are proportional to T − T_out."],
    ["FaExclamationTriangle", "Room to improve", "At midnight the 6 h horizon cannot see the sun yet, so it pre-heats; a longer horizon would save more."]];
  for (let i = 0; i < how.length; i++) {
    const [ic, h, d] = how[i];
    const y = 1.45 + i * 1.32;
    await iconCircle(s, ic, 6.6, y, 0.6, i === 3 ? C.accent2 : C.accent1, h);
    text(s, h, { x: 7.4, y: y - 0.03, w: 5.3, h: 0.38, fontSize: 16, bold: true, color: C.text2 });
    text(s, d, { x: 7.4, y: y + 0.36, w: 5.3, h: 0.85, fontSize: 13 });
  }
  text(s, "Bishkek, 8 Apr 2024: 218 kWh (NN-MPC) vs 269 (PID schedule) vs 289 (PID 22 °C)",
    { x: 6.6, y: 6.75, w: 6.1, h: 0.3, fontSize: 11, color: MUTED });
  s.addNotes("A real April day in Bishkek. Blue is the NN-MPC, orange the PID schedule, green the constant 22 °C PID. The NN-MPC knows from the forecast that the sun will come, so it lets the morning cool to the 18 °C limit and lets the sun bring the mean back. The PID schedule switches to 24.5 °C at sunrise and heats at full power, then ends the day well above the required mean. One weakness is visible: at midnight the 6-hour horizon does not reach the sun, so the NN-MPC pre-heats; a longer horizon needs a better network.");

  // 15. TI by group
  s = addSlide();
  s.addText("Temperature integration: 10–13.5 % less energy", { placeholder: "title" });
  const gl = ["Standard (4)", "Synthetic (9)", "Real Texcoco (2)", "Kyrgyzstan (11)", "All (26)"];
  s.addChart(pres.charts.BAR, [
    { name: "vs PID day/night schedule", labels: gl, values: [11.5, 9.0, 35.8, 8.4, 10.1] },
    { name: "vs PID 22 °C", labels: gl, values: [17.1, 11.8, 47.7, 10.6, 13.5] },
  ], { ...chartBase, x: 0.6, y: 1.35, w: 7.8, h: 5.35, barDir: "col", barGrouping: "clustered", barGapWidthPct: 55,
    chartColors: [HEX.accent2, HEX.accent3], showLegend: true, legendPos: "t", showValue: true, dataLabelPosition: "outEnd",
    dataLabelFormatCode: "0.0", valAxisMinVal: 0, valAxisMaxVal: 50, valAxisMajorUnit: 10,
    showTitle: true, title: "Energy saved by NN-MPC (TI), % per day group", objectName: "TI savings chart" });
  const tis = [["25 of 26", "days with less energy than the PID schedule", C.accent1],
    ["−33 … −18", "kWh per day, 95 % confidence interval", C.text2],
    ["≤ 0.02 °C", "daily-mean shortfall (PID schedule: up to 0.13 °C)", C.accent4],
    ["−62 %", "heater movement", C.accent1]];
  tis.forEach(([v, l, col], i) => {
    const y = 1.45 + i * 1.32;
    card(s, 8.8, y, 3.9, 1.18);
    stat(s, 9.05, y + 0.02, 3.5, v, l, col, 26);
  });
  s.addNotes("Across all 26 days the NN-MPC saves 10.1 % against the best fixed day/night PID, on 25 of 26 days, with a confidence interval well away from zero, and 13.5 % against the plan's PID at 22 °C. It also meets the daily mean more exactly. On the four standard days the saving reaches 17 % against the 22 °C PID, on the sunny real Texcoco days 36 to 48 %. Cloudy winter days save little, 1 to 3 %, because there is no sun to integrate. The 18 °C limit is soft: it was undershot by at most 0.15 °C.");

  // 16. Kyrgyzstan
  s = addSlide();
  s.addText("Kyrgyzstan: most saved in spring and summer", { placeholder: "title" });
  s.addChart(pres.charts.BAR, [
    { name: "PID 22 °C", labels: ["January (3 cities)", "April (4 cities)", "July (4 cities)"], values: [1911, 1262, 314] },
    { name: "PID day/night schedule", labels: ["January (3 cities)", "April (4 cities)", "July (4 cities)"], values: [1888, 1225, 291] },
    { name: "NN-MPC (TI, forecast)", labels: ["January (3 cities)", "April (4 cities)", "July (4 cities)"], values: [1864, 1022, 234] },
  ], { ...chartBase, x: 0.6, y: 1.35, w: 8.0, h: 5.35, barDir: "col", barGrouping: "clustered", barGapWidthPct: 50,
    chartColors: [HEX.accent3, HEX.accent2, HEX.accent1], showLegend: true, legendPos: "t", showValue: true,
    dataLabelPosition: "outEnd", dataLabelFormatCode: "#,##0", valAxisMinVal: 0, valAxisMaxVal: 2200, valAxisMajorUnit: 500,
    showTitle: true, title: "Energy of the 2024 evaluation days per month, kWh (100 m² greenhouse)", objectName: "Kyrgyz energy chart" });
  const kgs = [["−1.3 %", "January: cloudy and cold, the heater runs all day", C.text2],
    ["−16.6 %", "April: cold nights, sunny days", C.accent1], ["−19.6 %", "July: heating only at night (Naryn, Cholpon-Ata)", C.accent1]];
  kgs.forEach(([v, l, col], i) => {
    const y = 1.45 + i * 1.45;
    card(s, 9.0, y, 3.7, 1.3);
    stat(s, 9.25, y + 0.05, 3.3, v, l, col, 28);
  });
  text(s, "vs the PID schedule. Naryn 9 Jan left out: both TI controllers had the heater at 100 % for 1.5–4 h.",
    { x: 9.0, y: 5.85, w: 3.7, h: 0.85, fontSize: 11, color: MUTED });
  s.addNotes("On real Kyrgyz weather the saving depends on the season. In January the heater runs almost all day and there is little sun, so temperature integration saves about 1 %. In April, with cold nights and sunny days, it saves 17 %, and in July 20 %, where only nights in Naryn and Cholpon-Ata need heating. For a Kyrgyz greenhouse that is used in spring, this is where NN-MPC pays off.");

  // 17. Robustness
  s = addSlide();
  s.addText("Robust to the emulator's uncertain parameters", { placeholder: "title" });
  const cases = ["nominal", "heater ×0.7", "heater ×1.3", "ventilation ×0.7", "ventilation ×1.3", "floor store ×0.7",
    "floor store ×1.3", "cover heat loss ×0.7", "cover heat loss ×1.3"];
  s.addChart(pres.charts.BAR, [
    { name: "TI: energy saved by NN-MPC, %", labels: cases, values: [13.2, 13.3, 13.0, 13.2, 13.5, 13.2, 13.4, 13.1, 13.2] },
  ], { ...chartBase, x: 0.6, y: 1.35, w: 7.4, h: 5.35, barDir: "bar", barGapWidthPct: 45, chartColors: [HEX.accent1],
    showLegend: false, showValue: true, dataLabelPosition: "outEnd", dataLabelFormatCode: "0.0",
    valAxisMinVal: 0, valAxisMaxVal: 16, valAxisMajorUnit: 4, catAxisOrientation: "maxMin",
    showTitle: true, title: "Temperature integration: energy saved vs PID schedule, % (4 days)", objectName: "Sensitivity chart" });
  bullets(s, [
    [b("Changed in the emulator only, "), r("±30 %, one at a time: the network and the controllers do not know (model mismatch)")],
    [b("Daily mean still met "), r("within 0.02 °C")],
    [b("Cover heat loss ±30 % "), r("changes total energy by ±21 % but not the comparison")],
  ], { x: 8.4, y: 1.5, w: 4.3, h: 3.3, fontSize: 16, paraSpaceAfter: 10 });
  card(s, 8.4, 4.75, 2.05, 1.65);
  stat(s, 8.55, 4.8, 1.8, "+0.2…+0.6 %", "energy difference, hold 22 °C, all 9 cases", C.accent2, 17);
  card(s, 10.65, 4.75, 2.05, 1.65, "E8F1FC", "TI range card");
  stat(s, 10.75, 4.8, 1.9, "−13.0…−13.5 %", "energy difference, TI, all 9 cases", C.accent1, 17);
  s.addNotes("The parameters that could not be calibrated, because the real greenhouse was never heated or ventilated, were changed by plus and minus 30 percent in the emulator only. The controllers and the network stay as they are, so this is also a model-mismatch test. The sign and size of both conclusions do not change: no saving at a fixed set-point, about 13 % with temperature integration.");

  // 18. Criteria
  s = addSlide();
  s.addText("Status against the plan's criteria", { placeholder: "title" });
  const hdr = (t) => ({ text: t, options: { bold: true, color: C.background1, fill: { color: C.text2 } } });
  const ok = (t) => ({ text: t, options: { bold: true, color: C.accent4 } });
  const part = (t) => ({ text: t, options: { bold: true, color: C.accent2 } });
  s.addTable([
    [hdr("Criterion (project plan)"), hdr("Target"), hdr("Result"), hdr("Status")],
    ["Network accuracy, 5 min", "< 0.5 °C", "0.049 °C", ok("Met")],
    ["Compute time per NN-MPC step", "< 500 ms", "20 ms mean, 95 ms max; TI 103 / 372 ms (PC)", ok("Met on PC")],
    ["Energy saving vs PID", "≥ 15 %", "fixed set-point +0.5 % (≤ 0.1 % possible); TI −10.1 % / −13.5 %; standard days −17 %, real Texcoco −48 %", part("Partly")],
    ["Temperature RMSE", "≤ 1 °C", "cold side 0.03 °C; summer overheating without cooling dominates the total", part("Heating side")],
    ["Monitoring of all sensors", "T, RH, VPD, light, soil", "all logged every step", ok("Met")],
    ["Real weather of Kyrgyzstan", "4 cities", "12 evaluation days 2024, 180 training days 2023", ok("Met")],
  ], { x: 0.6, y: 1.45, w: 12.1, colW: [3.0, 2.0, 5.4, 1.7], fontSize: 14, fontFace: THEME.bodyFontFace, color: C.text1,
    border: { type: "solid", pt: 0.75, color: "D5DDD7" }, fill: { color: "FFFFFF" }, rowH: 0.62, valign: "middle",
    margin: [4, 8, 4, 8], objectName: "Criteria table" });
  s.addNotes("Against the plan: the network accuracy, compute time, monitoring and real weather criteria are met. The 15 % energy saving is reached on the standard and real Texcoco days under temperature integration, not on average, and at a fixed set-point it is physically impossible for any controller. The 1 °C RMSE is met on the heating side; summer overheating cannot be removed without cooling.");

  // ================= Conclusion =================
  section("Conclusion");

  // 19. Conclusions
  s = addSlide();
  s.addText("Conclusions", { placeholder: "title" });
  const concl = [["FaBalanceScale", "Same set-point, same energy", "NN-MPC ≈ PID (+0.5 %); no controller can do better than 0.1 %. NN-MPC wins on smoothness and cold-side error.", C.text2],
    ["FaSun", "Foresight pays under TI", "With a daily-mean goal NN-MPC saves 10.1 % vs a day/night PID and 13.5 % vs PID 22 °C, 25 of 26 days.", C.accent1],
    ["FaShieldAlt", "Valid test bed", "Calibration cross-validates (2.3 °C held out); results hold under ±30 % parameter changes.", C.accent4],
    ["FaMicrochip", "Edge-ready", "20–103 ms per step over MQTT, 0 timeouts; the network had to learn heated greenhouses first.", C.accent2]];
  for (let i = 0; i < 4; i++) {
    const [ic, h, d, col] = concl[i];
    const x = 0.6 + (i % 2) * 6.2, y = 1.45 + Math.floor(i / 2) * 2.65;
    card(s, x, y, 5.9, 2.4);
    await iconCircle(s, ic, x + 0.3, y + 0.3, 0.7, col, h);
    text(s, h, { x: x + 1.2, y: y + 0.35, w: 4.5, h: 0.6, fontSize: 19, bold: true, color: C.text2, valign: "middle" });
    text(s, d, { x: x + 0.3, y: y + 1.15, w: 5.3, h: 1.1, fontSize: 15 });
  }
  s.addNotes("Four conclusions. At a fixed set-point the NN-MPC cannot save energy and no controller can, but it holds the climate more smoothly. When the goal leaves freedom, as with temperature integration, its foresight saves 10 to 13.5 % energy. The emulator was checked and the result does not depend on its uncertain parameters. And the controller runs well within real-time limits.");

  // 20. Improvements
  s = addSlide();
  s.addText("Potential improvements", { placeholder: "title" });
  const imp = [["FaChartLine", "Longer horizon", "network that tracks the hidden floor: 12–24 h, no midnight pre-heat"],
    ["FaBolt", "Day/night tariff", "pre-heat the floor with cheap night energy"],
    ["FaThermometerHalf", "Heat pump COP", "heat in warmer hours: real kWh saved"],
    ["FaCloudSun", "Forecast errors", "noise, delays and real forecasts in the emulator"],
    ["FaTint", "Humidity and VPD", "in the NN-MPC cost; cooling or shading for summer"],
    ["FaExchangeAlt", "Second model", "GreenLight behind the same interface"],
    ["FaSlidersH", "Stronger baseline", "rule-based TI that also uses the forecast"],
    ["FaMicrochip", "Raspberry Pi 4", "measure there, CasADi-generated C code"]];
  for (let i = 0; i < 8; i++) {
    const [ic, h, d] = imp[i];
    const x = 0.6 + (i % 4) * STEP4, y = 1.45 + Math.floor(i / 4) * 2.6;
    card(s, x, y, W4, 2.35);
    await iconCircle(s, ic, x + 0.25, y + 0.25, 0.6, C.accent4, h);
    text(s, h, { x: x + 0.25, y: y + 1.0, w: 2.45, h: 0.4, fontSize: 16, bold: true, color: C.text2 });
    text(s, d, { x: x + 0.25, y: y + 1.42, w: 2.45, h: 0.85, fontSize: 13 });
  }
  s.addNotes("Next steps. The most promising is a longer horizon with a network that also tracks the hidden floor temperature. A day/night tariff or a heat pump would let the NN-MPC save money or energy even at a fixed set-point. Robustness to real forecasts, humidity control, a second greenhouse model, a stronger rule-based baseline and a measurement on the Raspberry Pi complete the list.");

  // 21. References
  s = addSlide();
  s.addText("References", { placeholder: "title" });
  const refs = ["devdope. Smart Greenhouse Climate Dataset. Kaggle", "Open-Meteo Historical Weather API; Hersbach et al., ERA5, QJRMS 2020",
    "Rawlings, Mayne, Diehl. Model Predictive Control, 2nd ed., 2017", "Åström, Hägglund. Advanced PID Control, ISA 2006",
    "Pannocchia, Rawlings. Offset-free MPC. AIChE J. 2003", "Andersson et al. CasADi. Math. Prog. Comp. 11, 2019",
    "Kraft. SQP software package, DFVLR 1988; Virtanen et al. SciPy, 2020", "Paszke et al. PyTorch, NeurIPS 2019; Kingma, Ba. Adam, 2015",
    "Light. Mosquitto, JOSS 2017", "Vanthoor et al. Greenhouse climate model. Biosyst. Eng. 2011",
    "Katzin et al. GreenLight. Biosyst. Eng. 2020", "Körner, Challa. Temperature integration. Comp. Electron. Agric. 2003",
    "ASAE EP406; Both, Greenhouse Glazing; UF/IFAS AE030; UGA B792", "Efron, Tibshirani. An Introduction to the Bootstrap, 1993"];
  [0, 1].forEach((c) => {
    const part = refs.slice(c * 7, c * 7 + 7);
    s.addText(part.map((t, i) => ({ text: `[${c * 7 + i + 1}]  ${t}`, options: { breakLine: i < part.length - 1 } })),
      { isTextBox: true, x: 0.6 + c * 6.2, y: 1.45, w: 5.9, h: 5.2, fontSize: 15, color: C.text1, margin: 0,
        paraSpaceAfter: 16, valign: "top" });
  });
  s.addNotes("Full references are in the final report.");

  // 22. Thank you
  s = addSlide("CLOSING_DARK");
  s.addText("Thank you — questions?", { placeholder: "title" });
  s.addText("Source code: github.com/Snj203/Edge-AI-Greenhouse-Microclimate-Control-Project", { placeholder: "body" });
  s.addNotes("Thank you. The source code, the report and all results are in the repository.");

  await pres.writeFile({ fileName: OUT });
  if (APPLY_THEME) {
    const { applyTheme } = require(APPLY_THEME);
    await applyTheme(OUT, THEME);
  }
  console.log("saved " + OUT);
}

build().catch((e) => { console.error(e); process.exit(1); });
