/**
 * optics-lab-app.js
 * 光的偏振 · 交互光学实验室模块
 */
(function () {
  "use strict";

  let api = null;

  function initOpticsLab() {
    if (api) return api;
    const root = document.getElementById("opticsLabStage");
    if (!root) return null;

    const factory = () => {

"use strict";
const byId = id => document.getElementById(id);
const setText = (id, text) => { byId(id).textContent = text; };
const read = id => byId(id).valueAsNumber;
const rad = degrees => degrees * Math.PI / 180;
const deg = radians => radians * 180 / Math.PI;
const fullTurn = 2 * Math.PI;
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const axisAngle = angle => ((angle % 180) + 180) % 180;
const fmtAngle = value => Number(value.toFixed(1)) + "°";
const percent = value => (100 * value).toFixed(1) + "%";
const norm = value => value.toFixed(3);

const color = {
  ink: "#25352d", dim: "#4b5b53", grid: "#d3dbce", navy: "#37617a",
  teal: "#096c60", amber: "#a9511d", light: "#e2ebe0", darkLight: "#a9f0c9",
  gold: "#f2ce83", darkGrid: "#36564b", backing: "#f5f3e9"
};
function syncOpticsPalette() {
  const dark = document.body.dataset.theme === "dark";
  if (dark) {
    color.ink = "#e2e8f0";
    color.dim = "#94a3b8";
    color.grid = "#334155";
    color.navy = "#7dd3fc";
    color.teal = "#2dd4bf";
    color.amber = "#fbbf24";
    color.light = "#1e293b";
    color.backing = "#0f172a";
  } else {
    color.ink = "#25352d";
    color.dim = "#4b5b53";
    color.grid = "#d3dbce";
    color.navy = "#37617a";
    color.teal = "#096c60";
    color.amber = "#a9511d";
    color.light = "#e2ebe0";
    color.backing = "#f5f3e9";
  }
}
syncOpticsPalette();
const scenes = [];
let phase = 0;

function line(ctx, points, stroke = color.grid, width = 1, dashed = []) {
  ctx.save();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.setLineDash(dashed);
  ctx.beginPath();
  for (const [i, point] of points.entries()) {
    if (i === 0) ctx.moveTo(...point);
    else ctx.lineTo(...point);
  }
  ctx.stroke();
  ctx.restore();
}

function ball(ctx, x, y, radius, fill) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, fullTurn);
  ctx.fillStyle = fill;
  ctx.fill();
}

function arrow(ctx, x1, y1, x2, y2, stroke, width = 2, size = 7) {
  line(ctx, [[x1, y1], [x2, y2]], stroke, width);
  const direction = Math.atan2(y2 - y1, x2 - x1);
  ctx.fillStyle = stroke;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - size * Math.cos(direction - .47), y2 - size * Math.sin(direction - .47));
  ctx.lineTo(x2 - size * Math.cos(direction + .47), y2 - size * Math.sin(direction + .47));
  ctx.closePath();
  ctx.fill();
}

function label(ctx, text, x, y, options = {}) {
  const { fill = color.dim, align = "center", size = 12, strong = false, backing = null } = options;
  ctx.font = (strong ? "600 " : "") + size * Math.max(1, .84 / ctx.displayScale) + 'px Aptos, "Microsoft YaHei UI", sans-serif';
  ctx.fillStyle = fill;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  if (backing) {
    const textWidth = ctx.measureText(text).width;
    ctx.fillStyle = backing;
    const left = align === "left" ? x : align === "right" ? x - textWidth : x - textWidth / 2;
    ctx.fillRect(left - 3, y - size * .65, textWidth + 6, size * 1.3);
    ctx.fillStyle = fill;
  }
  ctx.fillText(text, x, y);
}

function plotCurve(ctx, fn, start, end, stroke, width = 2, steps = 120, dashed = []) {
  const points = Array.from({length: steps + 1}, (_, i) => fn(start + (end - start) * i / steps));
  line(ctx, points, stroke, width, dashed);
}

function circleOutline(ctx, x, y, radius, stroke, dashed = []) {
  ctx.save();
  ctx.strokeStyle = stroke;
  ctx.setLineDash(dashed);
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, fullTurn);
  ctx.stroke();
  ctx.restore();
}

function xyAxes(ctx, x, y, radius, names = false, mirror = 1) {
  circleOutline(ctx, x, y, radius, color.grid, [3, 4]);
  arrow(ctx, x - mirror * (radius + 7), y, x + mirror * (radius + 9), y, color.grid, 1, 5);
  arrow(ctx, x, y + radius + 7, x, y - radius - 9, color.grid, 1, 5);
  if (names) {
    label(ctx, "x", x + mirror * (radius + 16), y + 10);
    label(ctx, "y", x - 11, y - radius - 14);
  }
}

function orientation(ctx, x, y, length, angle, stroke) {
  const dx = length * Math.cos(rad(angle));
  const dy = -length * Math.sin(rad(angle));
  arrow(ctx, x, y, x + dx, y + dy, stroke, 2, 6);
  arrow(ctx, x, y, x - dx, y - dy, stroke, 2, 6);
}

function orbit(ctx, x, y, radius, sample, stroke = color.teal, names = false, mirror = 1) {
  xyAxes(ctx, x, y, radius, names, mirror);
  const project = t => {
    const [ex, ey] = sample(t);
    return [x + mirror * radius * ex, y - radius * ey];
  };
  plotCurve(ctx, project, 0, fullTurn, stroke, 2.1);
  const [endX, endY] = project(phase);
  if (Math.hypot(endX - x, endY - y) > 4) arrow(ctx, x, y, endX, endY, stroke, 1.5);
  ball(ctx, endX, endY, 3.6, color.amber);
}

function buildScene(id, width, height, draw, animated = false) {
  const canvas = byId(id);
  const scene = {canvas, ctx: canvas.getContext("2d"), width, height, draw, animated, visible: true};
  scenes.push(scene);
  return scene;
}

function render(scene) {
  const {canvas, ctx, draw} = scene;
  const {width: pixelWidth, height: pixelHeight} = canvas.getBoundingClientRect();
  if (!pixelWidth || !pixelHeight) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = typeof scene.width === "function" ? scene.width(pixelWidth) : scene.width;
  const h = scene.height;
  const canvasWidth = Math.round(pixelWidth * dpr);
  const canvasHeight = Math.round(pixelHeight * dpr);
  if (canvas.width !== canvasWidth || canvas.height !== canvasHeight) {
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
  }
  ctx.setTransform(canvasWidth / w, 0, 0, canvasHeight / h, 0, 0);
  ctx.displayScale = Math.min(pixelWidth / w, pixelHeight / h);
  ctx.clearRect(0, 0, w, h);
  draw(ctx, w, h);
}

function heroDiagram(ctx) {
  const transform = (z, x, y) => [77 + z * 440 + x * 65, 237 - z * 119 + x * 25 - y * 61];
  const tWave = z => phase - z * fullTurn * 2.15;
  const electricField = t => [
    .94 * Math.cos(t) * Math.cos(.41) - .6 * Math.sin(t) * Math.sin(.41),
    .94 * Math.cos(t) * Math.sin(.41) + .6 * Math.sin(t) * Math.cos(.41)
  ];
  for (let i = 0; i <= 10; i++) {
    const z = i / 10;
    line(ctx, [transform(z, -1.04, 0), transform(z, 1.04, 0)], color.darkGrid, 1);
  }
  for (let i = -4; i <= 4; i++) {
    line(ctx, [transform(0, i / 4, 0), transform(1, i / 4, 0)], color.darkGrid, 1);
  }
  const frameZ = .89;
  const corners = [[-1.15, -1.2], [1.15, -1.2], [1.15, 1.2], [-1.15, 1.2], [-1.15, -1.2]];
  line(ctx, corners.map(([x, y]) => transform(frameZ, x, y)), "#597b6d", 1, [4, 4]);
  arrow(ctx, ...transform(0, 0, 0), ...transform(1.12, 0, 0), "#71968a", 1.3, 8);
  arrow(ctx, ...transform(frameZ, 0, -1.16), ...transform(frameZ, 0, 1.22), "#71968a", 1, 6);
  arrow(ctx, ...transform(frameZ, -1.12, 0), ...transform(frameZ, 1.25, 0), "#71968a", 1, 6);
  for (let i = 0; i <= 36; i++) {
    const z = i / 36;
    line(ctx, [transform(z, 0, 0), transform(z, ...electricField(tWave(z)))], "#629886", 1);
  }
  plotCurve(ctx, z => transform(z, ...electricField(tWave(z))), 0, 1, color.darkLight, 2.7);
  plotCurve(ctx, t => transform(frameZ, ...electricField(t)), 0, fullTurn, "#d3bd7e", 1.2, 65, [4, 4]);
  const tip = transform(frameZ, ...electricField(tWave(frameZ)));
  arrow(ctx, ...transform(frameZ, 0, 0), ...tip, color.gold, 2.7, 9);
  ball(ctx, ...tip, 4, color.gold);
  const style = {fill: "#dceade", size: 14};
  label(ctx, "x", ...transform(frameZ, 1.28, -.22), style);
  label(ctx, "y", ...transform(frameZ, .05, 1.4), style);
  label(ctx, "z", ...transform(1.14, 0, .2), style);
}

function flow(ctx, x1, x2, y) {
  arrow(ctx, x1, y, x2, y, color.grid, 1.5, 8);
}

function polarDiagram(ctx) {
  const angle = read("polar-angle");
  const source = byId("polar-source").value;
  const strength = source === "linear" ? Math.abs(Math.cos(rad(angle))) : 1 / Math.SQRT2;
  xyAxes(ctx, 80, 91, 42);
  if (source === "unpolarized") {
    for (const offset of [0, 45, 90, 135]) orientation(ctx, 80, 91, 29, offset, color.amber);
  } else {
    orientation(ctx, 80, 91, 34, 0, color.amber);
    ball(ctx, 80 + 34 * Math.cos(phase), 91, 4, color.amber);
  }
  flow(ctx, 136, 174, 91);
  ctx.fillStyle = color.light;
  ctx.fillRect(187, 43, 92, 96);
  ctx.strokeStyle = color.navy;
  ctx.strokeRect(187, 43, 92, 96);
  ctx.save();
  ctx.beginPath();
  ctx.rect(191, 47, 84, 88);
  ctx.clip();
  ctx.translate(233, 91);
  ctx.rotate(-rad(angle));
  for (let i = -70; i <= 70; i += 9) line(ctx, [[-80, i], [80, i]], color.grid, 1);
  ctx.restore();
  orientation(ctx, 233, 91, 36, angle, color.navy);
  flow(ctx, 292, 331, 91);
  orbit(ctx, 392, 91, 42, t => [strength * Math.cos(rad(angle)) * Math.cos(t), strength * Math.sin(rad(angle)) * Math.cos(t)]);
  label(ctx, source === "unpolarized" ? "非偏振光" : "水平线偏振", 80, 163);
  label(ctx, "理想偏振片", 233, 163, {fill: color.navy, strong: true});
  label(ctx, strength < 1e-8 ? "消光" : "出射线偏振", 392, 163, {fill: color.teal, strong: true});
}

function rotationDiagram(ctx) {
  const angle = read("rotation-input");
  const turn = read("rotation-angle");
  for (const x of [80, 394]) xyAxes(ctx, x, 91, 42);
  orientation(ctx, 80, 91, 34, angle, color.amber);
  orientation(ctx, 394, 91, 34, angle + turn, color.teal);
  const position = 30 * Math.cos(phase);
  ball(ctx, 80 + position * Math.cos(rad(angle)), 91 - position * Math.sin(rad(angle)), 3.8, color.amber);
  ball(ctx, 394 + position * Math.cos(rad(angle + turn)), 91 - position * Math.sin(rad(angle + turn)), 3.8, color.amber);
  if (turn !== 0) {
    const point = a => [394 + 25 * Math.cos(rad(a)), 91 - 25 * Math.sin(rad(a))];
    plotCurve(ctx, point, angle, angle + turn, color.amber, 1.5, 30, [3, 3]);
    arrow(ctx, ...point(angle + turn * .87), ...point(angle + turn), color.amber, 1.5, 5);
  }
  flow(ctx, 136, 176, 91);
  flow(ctx, 291, 339, 91);
  function facet(points, fill) {
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = "#6a8e7d";
    ctx.stroke();
  }
  facet([[190, 55], [213, 43], [280, 43], [258, 55]], "#ceead7");
  facet([[258, 55], [280, 43], [280, 124], [258, 136]], "#a3c9b5");
  facet([[190, 55], [258, 55], [258, 136], [190, 136]], "#b8dbc7");
  arrow(ctx, 211, 98, 242, 81, color.teal, 2);
  label(ctx, "入射方向", 80, 163);
  label(ctx, "旋光介质", 234, 163, {fill: color.teal, strong: true});
  label(ctx, "出射方向", 394, 163, {fill: color.teal, strong: true});
}

const statePresets = {linear: [.75, 0], left: [.55, -65], right: [.55, 65], circle: [1, -90]};
const stateNames = {linear: "线偏振", elliptical: "椭圆偏振", circular: "圆偏振"};

function fieldSample(field, t) {
  const c = Math.cos(t);
  const s = Math.sin(t);
  return field.map(([re, im]) => re * c - im * s);
}

function stateField() {
  const ratio = read("state-ratio");
  const delta = rad(read("state-phase"));
  return [[1, 0], [ratio * Math.cos(delta), ratio * Math.sin(delta)]];
}

function stokesFromJones(field) {
  const [[xr, xi], [yr, yi]] = field;
  const xx = xr * xr + xi * xi;
  const yy = yr * yr + yi * yi;
  return {total: xx + yy, q: xx - yy, u: 2 * (xr * yr + xi * yi), v: 2 * (xi * yr - xr * yi)};
}

function polarization(field) {
  const {total, q, u, v} = stokesFromJones(field);
  const anisotropy = Math.hypot(q, u);
  const type = Math.abs(v) < 1e-8 * total ? "linear" :
    anisotropy < 1e-8 * total ? "circular" : "elliptical";
  return {
    type,
    hand: v > 0 ? "左旋" : "右旋",
    axis: axisAngle(deg(.5 * Math.atan2(u, q))),
    aspect: Math.abs(v) / (total + anisotropy)
  };
}

function shapeDetail(state) {
  if (state.type === "linear") return "振动方向 " + fmtAngle(state.axis);
  if (state.type === "circular") return state.hand;
  return state.hand + " · 短轴/长轴 " + state.aspect.toFixed(2);
}

function viewIsMirrored() {
  return byId("state-view").value === "along";
}

function stateOrbit(ctx) {
  const field = stateField();
  const scale = Math.max(1, read("state-ratio"));
  orbit(ctx, 135, 109, 74, t => fieldSample(field, t).map(v => v / scale),
    color.teal, true, viewIsMirrored() ? -1 : 1);
}

function stateComponents(ctx) {
  const field = stateField();
  const scale = Math.max(1, read("state-ratio"));
  const x = t => 26 + 220 * t / fullTurn;
  const y = value => 107 - 61 * value / scale;
  for (const t of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2, fullTurn]) {
    line(ctx, [[x(t), 26], [x(t), 180]]);
  }
  line(ctx, [[26, 47], [246, 47]], color.grid, 1, [4, 4]);
  line(ctx, [[26, 168], [246, 168]], color.grid, 1, [4, 4]);
  arrow(ctx, 22, 107, 248, 107, color.grid, 1, 5);
  const cursor = phase % fullTurn;
  line(ctx, [[x(cursor), 27], [x(cursor), 179]], "#a2b1a4", 1, [3, 3]);
  for (const [index, stroke] of [color.teal, color.amber].entries()) {
    plotCurve(ctx, t => [x(t), y(fieldSample(field, t)[index])], 0, fullTurn, stroke, 2, 100, index ? [5, 3] : []);
    ball(ctx, x(cursor), y(fieldSample(field, cursor)[index]), 3.5, stroke);
  }
  label(ctx, "0", 26, 193);
  label(ctx, "π", 136, 193);
  label(ctx, "2π", 246, 193);
  label(ctx, "ωt", 135, 209);
}


function interfaceData() {
  const n1 = read("index-first");
  const n2 = read("index-second");
  return {
    n1, n2, angle: read("incidence"),
    brewster: n1 === n2 ? null : deg(Math.atan2(n2, n1)),
    critical: n1 > n2 ? deg(Math.asin(n2 / n1)) : null
  };
}

function fresnel(n1, n2, angle) {
  if (n1 === n2) return {rs: 0, rp: 0, t: angle, tir: false};
  const cosineI = Math.cos(rad(angle));
  const sineT = n1 / n2 * Math.sin(rad(angle));
  if (sineT > 1 + 1e-12) return {rs: 1, rp: 1, t: null, tir: true};
  const bounded = Math.min(sineT, 1);
  const atCritical = Math.abs(bounded - 1) < 1e-12;
  if (atCritical) return {rs: 1, rp: 1, t: 90, tir: false};
  const cosineT = Math.sqrt(1 - bounded * bounded);
  const leftS = n1 * cosineI;
  const rightS = n2 * cosineT;
  const leftP = n2 * cosineI;
  const rightP = n1 * cosineT;
  return {
    rs: ((leftS - rightS) / (leftS + rightS)) ** 2,
    rp: ((leftP - rightP) / (leftP + rightP)) ** 2,
    t: deg(Math.asin(bounded)), tir: false
  };
}

function interfacePower(rs, rp) {
  const source = byId("interface-source").value;
  const sIn = source === "p" ? 0 : source === "s" ? 1 : .5;
  return {pIn: 1 - sIn, sIn, reflected: (1 - sIn) * rp + sIn * rs};
}

function powerRay(ctx, start, end, stroke, power) {
  if (power <= 1e-12) return;
  const brightness = Math.sqrt(power);
  ctx.save();
  ctx.globalAlpha = .3 + .7 * brightness;
  arrow(ctx, ...start, ...end, stroke, 1.45 + 1.7 * brightness, 6 + 3 * brightness);
  ctx.restore();
}

function interfaceDiagram(ctx, w) {
  const {n1, n2, angle} = interfaceData();
  const {rs, rp, t, tir} = fresnel(n1, n2, angle);
  const {reflected: reflectedPower} = interfacePower(rs, rp);
  const x = w * .49;
  const y = 137;
  ctx.fillStyle = "#e3ebdf";
  ctx.fillRect(13, y, w - 26, 124);
  for (let k = 0; k < 5; k++) {
    line(ctx, [[13, y + 24 + k * 22], [w - 13, y + 24 + k * 22]], "#d7e3d6");
  }
  line(ctx, [[13, y], [w - 13, y]], "#879989", 1.6);
  line(ctx, [[x, 20], [x, 255]], "#819085", 1.25, [5, 4]);
  label(ctx, "法线", x, 15);
  label(ctx, "n₁ = " + n1.toFixed(2), 36, 36, {align: "left", strong: true});
  label(ctx, "n₂ = " + n2.toFixed(2), 36, 240, {align: "left", strong: true});
  function point(a, distance, vertical, horizontal) {
    return [x + horizontal * distance * Math.sin(rad(a)), y + vertical * distance * Math.cos(rad(a))];
  }
  function arc(angle, length, vertical, horizontal, stroke) {
    plotCurve(ctx, a => point(a, length, vertical, horizontal), 0, angle, stroke, 1.4, 32);
  }
  const above = Math.min(100 / Math.max(.01, Math.cos(rad(angle))), w * .34);
  const incident = point(angle, above, -1, -1);
  const reflected = point(angle, above, -1, 1);
  if (angle === 0) {
    arrow(ctx, incident[0] - 2, incident[1], x - 2, y, color.ink, 2.8, 9);
    powerRay(ctx, [x + 2, y], [reflected[0] + 2, reflected[1]], color.amber, reflectedPower);
  } else {
    arrow(ctx, ...incident, x, y, color.ink, 2.8, 9);
    powerRay(ctx, [x, y], reflected, color.amber, reflectedPower);
    arc(angle, 45, -1, -1, color.ink);
    if (reflectedPower > 1e-12) arc(angle, 45, -1, 1, color.amber);
  }
  label(ctx, "i = " + fmtAngle(angle), x - 55, y - 57, {fill: color.ink, backing: color.backing});
  if (reflectedPower > 1e-12) label(ctx, "r = " + fmtAngle(angle), x + 55, y - 57, {fill: color.amber, backing: "#f5f3e9"});
  if (t !== null && t < 90) {
    const below = Math.min(92 / Math.max(.01, Math.cos(rad(t))), w * .35);
    const transmitted = point(t, below, 1, 1);
    powerRay(ctx, [x, y], transmitted, color.teal, 1 - reflectedPower);
    if (t > 0) arc(t, 44, 1, 1, color.teal);
    label(ctx, "t = " + fmtAngle(t), x + 55, y + 59, {fill: color.teal, backing: "#e3ebdf"});
  } else if (!tir) {
    line(ctx, [[x, y], [w - 29, y]], color.teal, 2, [6, 5]);
    label(ctx, "t = 90°", x + 68, y + 50, {fill: color.teal, strong: true});
  } else {
    label(ctx, "全内反射", x + 68, y + 50, {fill: color.teal, strong: true});
  }
  ball(ctx, x, y, 3.2, color.ink);
}

function rotateJones(field, angle) {
  const [[xr, xi], [yr, yi]] = field;
  const cos = Math.cos(rad(angle));
  const sin = Math.sin(rad(angle));
  return [[cos * xr - sin * yr, cos * xi - sin * yi],
          [sin * xr + cos * yr, sin * xi + cos * yi]];
}

const plateTypes = {
  quarter: {name: "λ/4", phase: [0, -1], fill: "#dce7ee", ink: color.navy},
  half: {name: "λ/2", phase: [-1, 0], fill: "#f3dfbe", ink: color.amber}
};

function passWaveplate(field, angle, plate) {
  const [fast, [slowRe, slowIm]] = rotateJones(field, -angle);
  const [re, im] = plate.phase;
  const slow = [slowRe * re - slowIm * im, slowRe * im + slowIm * re];
  return rotateJones([fast, slow], angle);
}

function plateFields() {
  const initial = rotateJones([[1, 0], [0, 0]], read("plate-input"));
  const firstAngle = read("plate-first");
  const secondAngle = read("plate-second");
  const firstType = byId("plate-first-type").value;
  const secondType = byId("plate-second-type").value;
  const enabled = byId("plate-enabled").checked;
  const first = passWaveplate(initial, firstAngle, plateTypes[firstType]);
  const second = enabled ? passWaveplate(first, secondAngle, plateTypes[secondType]) : first;
  return {initial, first, second, firstAngle, secondAngle, firstType, secondType, enabled};
}

function plateSymbol(ctx, x, y, angle, plate, enabled) {
  if (!enabled) {
    circleOutline(ctx, x, y, 22, "#849286", [3, 4]);
    label(ctx, "移出", x, y);
    return;
  }
  ctx.fillStyle = plate.fill;
  ctx.beginPath();
  ctx.ellipse(x, y, 24, 41, 0, 0, fullTurn);
  ctx.fill();
  ctx.strokeStyle = plate.ink;
  ctx.stroke();
  orientation(ctx, x, y, 19, angle, plate.ink);
  label(ctx, plate.name, x, 146, {fill: plate.ink, size: 14, strong: true});
}

function plateDiagram(ctx, w) {
  const {initial, first, second, firstAngle, secondAngle, firstType, secondType, enabled} = plateFields();
  const x = [w / 6, w / 2, w * 5 / 6];
  const plates = [w / 3, w * 2 / 3];
  const y = 85;
  const radius = w < 800 ? 39 : 49;
  orbit(ctx, x[0], y, radius, t => fieldSample(initial, t));
  orbit(ctx, x[1], y, radius, t => fieldSample(first, t));
  orbit(ctx, x[2], y, radius, t => fieldSample(second, t));
  for (let i = 0; i < 2; i++) {
    const mid = plates[i];
    const attached = i === 0 || enabled;
    flow(ctx, x[i] + radius + 9, mid - 29, y);
    flow(ctx, mid + 29, x[i + 1] - radius - 9, y);
    const plate = plateTypes[i === 0 ? firstType : secondType];
    plateSymbol(ctx, mid, y, i === 0 ? firstAngle : secondAngle, plate, attached);
  }
}

const chartFrame = {width: 480, height: 202, left: 58, right: 452, top: 22, base: 153};

function chartAxes(ctx, xMax, yMax, xTicks, yTicks, xUnit) {
  const {left, right, top, base} = chartFrame;
  const x = value => left + (right - left) * value / xMax;
  const y = value => base - (base - top) * value / yMax;
  for (const [value, text] of yTicks) {
    line(ctx, [[left, y(value)], [right, y(value)]]);
    label(ctx, text, left - 8, y(value), {align: "right", size: 11});
  }
  for (const value of xTicks) {
    line(ctx, [[x(value), top], [x(value), base]]);
    label(ctx, value + "°", x(value), 169, {size: 11});
  }
  line(ctx, [[left, top], [left, base], [right, base]], "#849286", 1.1);
  label(ctx, xUnit, (left + right) / 2, 188, {size: 11});
  return {x, y, top, base};
}

function fresnelDiagram(ctx) {
  const {n1, n2, angle, brewster, critical} = interfaceData();
  const {x, y, top, base} = chartAxes(ctx, 90, 1, [0, 30, 60, 90],
    [[0, "0%"], [.25, "25%"], [.5, "50%"], [.75, "75%"], [1, "100%"]], "入射角 i");
  if (critical !== null) {
    ctx.fillStyle = "#dce9dc85";
    ctx.fillRect(x(critical), top, x(90) - x(critical), base - top);
  }
  line(ctx, [[x(angle), top], [x(angle), base]], "#7c8f81", 1, [4, 3]);
  const samples = Array.from({length: 361}, (_, i) => i / 4);
  if (brewster !== null) samples.push(brewster);
  if (critical !== null) samples.push(critical);
  samples.sort((a, b) => a - b);
  const current = fresnel(n1, n2, angle);
  for (const [key, stroke] of [["rs", color.teal], ["rp", color.amber]]) {
    line(ctx, samples.map(a => [x(a), y(fresnel(n1, n2, a)[key])]), stroke, 2.1, key === "rp" ? [5, 4] : []);
    ball(ctx, x(angle), y(current[key]), key === "rs" ? 5.2 : 3.4, stroke);
  }
  for (const [value, text, stroke, position] of [[brewster, "B", color.amber, .73], [critical, "C", "#514b7a", .20]]) {
    if (value === null) continue;
    const mark = x(value);
    const textX = text === "B" ? mark - 11 : mark + 11;
    line(ctx, [[mark, top], [mark, base]], stroke, 1, [2, 4]);
    label(ctx, text, textX, top + (base - top) * position, {fill: stroke, strong: true, backing: color.backing});
  }
}

function analyzerInput(source) {
  if (source === "custom") return {total: 1, q: read("analyzer-degree"), u: 0, v: 0};
  if (source === "circular") return {total: 1, q: 0, u: 0, v: 1};
  if (source === "unpolarized") return {total: 1, q: 0, u: 0, v: 0};
  if (source === "plate") return stokesFromJones(plateFields().second);

  const {n1, n2, angle} = interfaceData();
  const {rs, rp} = fresnel(n1, n2, angle);
  const {pIn, sIn} = interfacePower(rs, rp);
  const reflected = source === "reflected";
  const p = pIn * (reflected ? rp : 1 - rp);
  const s = sIn * (reflected ? rs : 1 - rs);
  return {total: p + s, q: p - s, u: 0, v: 0};
}

function retardStokes({total, q, u, v}, fastAxis) {
  const c = Math.cos(2 * rad(fastAxis));
  const s = Math.sin(2 * rad(fastAxis));
  const fastQ = c * q + s * u;
  const fastU = -s * q + c * u;
  // In the fast/slow basis a -90° delay sends the (U, V) pair to (-V, U).
  return {total, q: c * fastQ + s * v, u: s * fastQ - c * v, v: fastU};
}

function throughAnalyzer({total, q, u}, angle) {
  const a = 2 * rad(angle);
  return Math.max(0, .5 * (total + q * Math.cos(a) + u * Math.sin(a)));
}

function analyzerData() {
  const source = byId("analyzer-source").value;
  const input = analyzerInput(source);
  const insertPlate = byId("analyzer-plate").checked;
  const measured = insertPlate ? retardStokes(input, read("analyzer-fast")) : input;
  const contrast = clamp(Math.hypot(measured.q, measured.u), 0, measured.total);
  const lit = input.total > 1e-12;
  return {
    source, input, insertPlate, measured, lit,
    iMax: (input.total + contrast) / 2,
    iMin: (input.total - contrast) / 2,
    linear: lit ? contrast / input.total : null,
    totalDegree: lit ? clamp(Math.hypot(input.q, input.u, input.v) / input.total, 0, 1) : null
  };
}

function analyzerDiagram(ctx) {
  const {source, lit, measured, iMax} = analyzerData();
  const linkedInterface = source === "reflected" || source === "transmitted";
  const scale = linkedInterface && lit ? iMax : 1;
  const {x, y, top, base} = chartAxes(ctx, 180, scale, [0, 45, 90, 135, 180],
    [[0, "0"], [scale / 2, norm(scale / 2)], [scale, norm(scale)]], "检偏轴角度");
  if (!lit) {
    label(ctx, "无待测光强", x(90), y(scale / 2), {strong: true, fill: color.ink});
    return;
  }
  const angle = read("analyzer-angle");
  const signal = a => throughAnalyzer(measured, a);
  line(ctx, [[x(angle), top], [x(angle), base]], "#7c8f81", 1, [4, 3]);
  plotCurve(ctx, a => [x(a), y(signal(a))], 0, 180, color.teal, 2.3);
  ball(ctx, x(angle), y(signal(angle)), 4.5, color.amber);
}

function syncReadouts() {
  const polarAngle = read("polar-angle");
  const unpolarized = byId("polar-source").value === "unpolarized";
  const polarPower = unpolarized ? .5 : Math.cos(rad(polarAngle)) ** 2;
  setText("polar-angle-value", fmtAngle(polarAngle));
  setText("polar-equation", unpolarized ? "I / I₀ = 1/2" : "I / I₀ = cos² α");
  setText("polar-power", "透射 " + percent(polarPower));
  setText("polar-caption", unpolarized ? "非偏振光含有各个方向的电场振动。" : "α 是透光轴与水平入射偏振方向的夹角。");

  const inputAngle = read("rotation-input");
  const rotation = read("rotation-angle");
  setText("rotation-input-value", fmtAngle(inputAngle));
  setText("rotation-angle-value", fmtAngle(rotation));
  setText("rotation-result", "出射方向 " + fmtAngle(axisAngle(inputAngle + rotation)));

  const ratio = read("state-ratio");
  const shift = read("state-phase");
  setText("state-ratio-value", ratio.toFixed(2));
  setText("state-phase-value", fmtAngle(shift));
  const state = polarization(stateField());
  setText("state-result", stateNames[state.type]);
  const mirrored = viewIsMirrored();
  const counterclockwise = (state.hand === "左旋") !== mirrored;
  setText("state-turn", shapeDetail(state) + (state.type === "linear" ? "" :
    " · 画面" + (counterclockwise ? "逆时针" : "顺时针")));
  setText("state-view-caption", mirrored ? "沿光传播方向看" : "迎着来光看");
  root.querySelectorAll("[data-state]").forEach(button => {
    const [presetRatio, presetShift] = statePresets[button.dataset.state];
    button.setAttribute("aria-pressed", ratio === presetRatio && shift === presetShift);
  });

  const {n1, n2, angle, brewster, critical} = interfaceData();
  const {rs, rp, t, tir} = fresnel(n1, n2, angle);
  setText("index-first-value", n1.toFixed(2));
  setText("index-second-value", n2.toFixed(2));
  setText("incidence-value", fmtAngle(angle));
  setText("fresnel-angle-value", fmtAngle(angle));
  byId("brewster").disabled = brewster === null;
  byId("critical").disabled = critical === null;
  byId("brewster").textContent = brewster === null ? "布儒斯特角" : "布儒斯特角 " + fmtAngle(brewster);
  byId("critical").textContent = critical === null ? "临界角" : "临界角 " + fmtAngle(critical);
  setText("interface-result", tir ? "全内反射" : "折射角 " + fmtAngle(t));
  const meanReflectance = (rs + rp) / 2;
  const {reflected: selectedR} = interfacePower(rs, rp);
  setText("interface-extra", "R " + percent(selectedR) + " · T " + percent(1 - selectedR));
  setText("fresnel-markers", (brewster === null ? "" : " · B 布儒斯特角") +
    (critical === null ? "" : " · C 临界角"));
  const incidentSource = byId("interface-source").value;
  root.querySelectorAll("[data-incidence]").forEach(row => {
    row.setAttribute("aria-current", row.dataset.incidence === incidentSource);
  });
  setText("reflect-s", percent(rs));
  setText("reflect-p", percent(rp));
  setText("reflect-total", percent(meanReflectance));
  setText("transmit-s", percent(1 - rs));
  setText("transmit-p", percent(1 - rp));
  setText("transmit-total", percent(1 - meanReflectance));

  const {first, second, firstType, secondType, enabled} = plateFields();
  ["plate-input", "plate-first", "plate-second"].forEach(id => setText(id + "-value", fmtAngle(read(id))));
  const intermediate = polarization(first);
  const outgoing = polarization(second);
  setText("plate-mid", stateNames[intermediate.type]);
  setText("plate-mid-detail", shapeDetail(intermediate));
  setText("plate-final", stateNames[outgoing.type]);
  setText("plate-final-detail", shapeDetail(outgoing));
  byId("plate-second-slot").disabled = !enabled;
  const hasHalfPlate = firstType === "half" || (enabled && secondType === "half");
  setText("plate-guide", hasHalfPlate ?
    "单片 λ/2 使线偏振方向镜像到快轴另一侧，出射角为 2 × 快轴角 − 入射角（按 180° 等效）。圆偏振通过 λ/2 后旋向反转。" :
    "线偏振方向与 λ/4 的快轴相差 45° 时，出射为圆偏振。两片平行快轴的 λ/4 合起来相当于半波片。");

  const analyzerAngle = read("analyzer-angle");
  const {source, input, insertPlate, measured, lit, iMax, iMin, linear, totalDegree} = analyzerData();
  byId("analyzer-custom").hidden = source !== "custom";
  byId("analyzer-fast-field").hidden = !insertPlate;
  setText("analyzer-angle-value", fmtAngle(analyzerAngle));
  setText("analyzer-fast-value", fmtAngle(read("analyzer-fast")));
  setText("analyzer-degree-value", read("analyzer-degree").toFixed(2));
  setText("analyzer-result", lit ? "线偏振度 " + norm(linear) : "线偏振度未定义");
  setText("analyzer-degrees", lit ? "待测光 · 线偏振度 " + norm(Math.hypot(input.q, input.u) / input.total) +
    "，总偏振度 " + norm(totalDegree) : "无待测光强");
  setText("analyzer-metrics", "I / I₀ = " + norm(throughAnalyzer(measured, analyzerAngle)) +
    "　 Iₘₐₓ / I₀ = " + norm(iMax) + "　 Iₘᵢₙ / I₀ = " + norm(iMin));
  const linkedInterface = source === "reflected" || source === "transmitted";
  setText("analyzer-note", linkedInterface ?
    "0° 对应 p，90° 对应 s。I₀ 为实验 04 的入射强度，待测光随入射偏振和界面参数联动。" :
    "曲线反映到达检偏器时的线偏振度。λ/4 波片可将圆偏振转换为线偏振。");
}

function refresh() {
  syncReadouts();
  scenes.forEach(render);
}

buildScene("hero", 600, 330, heroDiagram, true);
buildScene("polar-diagram", 480, 202, polarDiagram, true);
buildScene("rotation-diagram", 480, 202, rotationDiagram, true);
buildScene("state-orbit", 270, 219, stateOrbit, true);
buildScene("state-components", 270, 219, stateComponents, true);
buildScene("interface-diagram", 640, 275, interfaceDiagram);
buildScene("plate-diagram", pixels => pixels <= 665 ? 600 : 920, 180, plateDiagram, true);
buildScene("fresnel-diagram", 480, 202, fresnelDiagram);
buildScene("analyzer-diagram", 480, 202, analyzerDiagram);

const sceneFor = new Map(scenes.map(scene => [scene.canvas, scene]));
const resizeObserver = new ResizeObserver(entries => {
  for (const entry of entries) render(sceneFor.get(entry.target));
});
const resultPane = root.querySelector(".optics-workbench-results");
const visibilityObserver = new IntersectionObserver(entries => {
  for (const entry of entries) sceneFor.get(entry.target).visible = entry.isIntersecting;
}, { root: resultPane });
for (const scene of scenes) {
  resizeObserver.observe(scene.canvas);
  if (scene.animated) visibilityObserver.observe(scene.canvas);
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let playing = !reducedMotion.matches;
let moduleVisible = false;
let frame = 0, lastTick = 0;

function animation(time) {
  if (lastTick === 0) lastTick = time;
  const elapsed = time - lastTick;
  if (elapsed > 29) {
    lastTick = time;
    phase = (phase + Math.min(elapsed, 60) * .0019) % fullTurn;
    for (const scene of scenes) if (scene.animated && scene.visible) render(scene);
  }
  frame = requestAnimationFrame(animation);
}

function syncMotion() {
  setText("motion-icon", playing ? "Ⅱ" : "▶");
  setText("motion-label", playing ? "暂停动画" : "播放动画");
  byId("motion").setAttribute("aria-pressed", String(playing));
  cancelAnimationFrame(frame);
  frame = 0;
  lastTick = 0;
  if (moduleVisible && playing && !document.hidden) frame = requestAnimationFrame(animation);
}

byId("motion").addEventListener("click", () => {
  playing = !playing;
  syncMotion();
});
reducedMotion.addEventListener("change", event => {
  playing = !event.matches;
  syncMotion();
});
document.addEventListener("visibilitychange", syncMotion);

root.querySelector("#opticsLabControlDock").addEventListener("input", event => {
  const id = event.target.id;
  if (id === "incidence") byId("fresnel-angle").value = event.target.value;
  if (id === "fresnel-angle") byId("incidence").value = event.target.value;
  refresh();
});

root.querySelectorAll("[data-state]").forEach(button => {
  button.addEventListener("click", () => {
    const [ratio, shift] = statePresets[button.dataset.state];
    byId("state-ratio").value = ratio;
    byId("state-phase").value = shift;
    refresh();
  });
});

function setIncidence(angle) {
  if (angle === null) return;
  byId("incidence").value = angle;
  byId("fresnel-angle").value = angle;
  refresh();
}
byId("brewster").addEventListener("click", () => setIncidence(interfaceData().brewster));
byId("critical").addEventListener("click", () => setIncidence(interfaceData().critical));
byId("fresnel-diagram").addEventListener("click", event => {
  const bounds = event.currentTarget.getBoundingClientRect();
  const {width, height, left, right, top, base} = chartFrame;
  const x = width * (event.clientX - bounds.left) / bounds.width;
  const y = height * (event.clientY - bounds.top) / bounds.height;
  if (x < left - 3 || x > right + 3 || y < top - 5 || y > base + 10) return;
  const picked = clamp(90 * (x - left) / (right - left), 0, 89.9);
  const {brewster, critical} = interfaceData();
  const nearby = [brewster, critical].filter(value => value !== null && Math.abs(value - picked) < 1.8);
  const exact = nearby.sort((a, b) => Math.abs(a - picked) - Math.abs(b - picked))[0];
  setIncidence(exact ?? Number(picked.toFixed(1)));
});
byId("plate-half-demo").addEventListener("click", () => {
  byId("plate-input").value = 0;
  byId("plate-first-type").value = "half";
  byId("plate-first").value = 30;
  byId("plate-enabled").checked = false;
  refresh();
});
byId("send-to-analyzer").addEventListener("click", () => {
  byId("analyzer-source").value = "plate";
  refresh();
});

const chapterLinks = [...byId("chapter-links").querySelectorAll("a")];
const chapters = new Map(chapterLinks.map(link => [link.hash, byId(link.hash.slice(1))]));
const controlPanels = [...root.querySelectorAll("[data-chapter-controls]")];
let selectedChapter = "#polarizer";
let focusChapterHeading = false;

function showChapter(hash) {
  const next = chapters.has(hash) ? hash : "#polarizer";
  const changed = next !== selectedChapter;
  selectedChapter = next;
  const id = next.slice(1);
  for (const [chapter, panel] of chapters) panel.hidden = chapter !== next;
  const dock = byId("opticsLabControlDock");
  const dockTitle = byId("opticsDockTitle");
  let activeControls = null;
  for (const controls of controlPanels) {
    const match = controls.dataset.chapterControls === id;
    controls.hidden = !match;
    if (match) activeControls = controls;
  }
  if (dock) dock.hidden = !activeControls;
  if (dockTitle && activeControls?.dataset.dockTitle) {
    dockTitle.textContent = activeControls.dataset.dockTitle;
  }
  for (const link of chapterLinks) {
    if (link.hash === next) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
  if (changed) resultPane.scrollTop = 0;
  if (focusChapterHeading) {
    const heading = chapters.get(next).querySelector("h1, h2");
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    focusChapterHeading = false;
  }
}

root.addEventListener("click", event => {
  const link = event.target.closest('a[href^="#"]');
  if (!link || !chapters.has(link.hash) || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  focusChapterHeading = link.closest(".chapter-nav") === null;
  window.workspaceRouter.setMode("opticslab", { hash: link.hash });
});

byId("reset").addEventListener("click", () => {
  const panel = controlPanels.find(item => !item.hidden);
  if (!panel) return;
  panel.querySelectorAll("input[type=range]").forEach(input => { input.value = input.defaultValue; });
  panel.querySelectorAll("select").forEach(select => { select.selectedIndex = 0; });
  panel.querySelectorAll("input[type=checkbox]").forEach(input => { input.checked = input.defaultChecked; });
  phase = 0;
  refresh();
});
refresh();
syncMotion();



      return {
        activate(hash) {
          moduleVisible = true;
          syncOpticsPalette();
          showChapter(hash);
          refresh();
          syncMotion();
        },
        deactivate() {
          moduleVisible = false;
          syncMotion();
        },
        onThemeChange() {
          syncOpticsPalette();
          for (const scene of scenes) render(scene);
          refresh();
        }
      };
    };

    api = factory();
    return api;
  }

  function registerWithRouter() {
    if (!window.workspaceRouter) return;
    window.workspaceRouter.registerModule("opticslab", {
      onActivate(hash) {
        const mod = initOpticsLab();
        mod?.activate(hash);
      },
      onDeactivate() {
        api?.deactivate();
      },
      onThemeChange(theme) {
        api?.onThemeChange?.(theme);
      }
    });
  }

  registerWithRouter();
})();
