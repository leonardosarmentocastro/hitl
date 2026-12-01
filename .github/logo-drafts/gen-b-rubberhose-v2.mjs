// Throwaway spike: rubber-hose, frame-by-frame animated version of logo direction B.
import { writeFileSync } from "node:fs";

const FRAMES = 4;
const FRAME_MS = 125; // ~8 drawings per second: old-cartoon "on threes" feel
const INK = "#1b1611";
const PAPER = "#f2e6c9";
const SPARK = "#e07a2e";

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const J = 1.3; // boil amplitude in px
const j = (v) => (v + (rnd() * 2 - 1) * J).toFixed(1);

const hose = (pts, w = 6, color = INK) =>
  `<path d="M${j(pts[0][0])} ${j(pts[0][1])} Q${j(pts[1][0])} ${j(pts[1][1])} ${j(pts[2][0])} ${j(pts[2][1])}" stroke="${color}" stroke-width="${w}" fill="none" stroke-linecap="round"/>`;
const glove = (x, y, r = 6) =>
  `<circle cx="${j(x)}" cy="${j(y)}" r="${r}" fill="#fff" stroke="${INK}" stroke-width="3"/>`;
const shoe = (x, y, dir = 1) =>
  `<ellipse cx="${j(x + 4 * dir)}" cy="${j(y)}" rx="9" ry="5" fill="${INK}"/>`;
const sparkle = (cx, cy, s = 1) =>
  `<path transform="translate(${j(cx)} ${j(cy)}) scale(${s})" fill="${SPARK}" stroke="${INK}" stroke-width="2.5" d="M0,-18 C2,-5 5,-2 18,0 C5,2 2,5 0,18 C-2,5 -5,2 -18,0 C-5,-2 -2,-5 0,-18Z"/>`;

// run cycle: [front leg, back leg] as [hip, knee, foot]
const HIP = [140, 196];
const legs = [
  [[[158, 212], [170, 234]], [[126, 214], [114, 230]]],
  [[[150, 216], [150, 238]], [[136, 208], [142, 222]]],
  [[[126, 214], [114, 230]], [[158, 212], [170, 234]]],
  [[[136, 208], [142, 222]], [[150, 216], [150, 238]]],
];
const SH = [146, 168];
const arms = [
  [[[158, 178], [172, 166]], [[132, 180], [122, 172]]],
  [[[152, 182], [160, 176]], [[140, 182], [136, 178]]],
  [[[132, 180], [122, 172]], [[158, 178], [172, 166]]],
  [[[140, 182], [136, 178]], [[152, 182], [160, 176]]],
];
const swing = [0, 7, 0, -7];
const bob = [0, -3, 0, 3];

function frame(i) {
  const W = [140, 150]; // wheel centre
  const spokes = Array.from({ length: 8 }, (_, k) => {
    const a = ((k * 45 - i * 11.25) * Math.PI) / 180;
    return `<line x1="${j(W[0])}" y1="${j(W[1])}" x2="${j(W[0] + 92 * Math.cos(a))}" y2="${j(W[1] + 92 * Math.sin(a))}" stroke="${INK}" stroke-width="2.5" opacity=".55"/>`;
  }).join("");
  const [fl, bl] = legs[i];
  const [fa, ba] = arms[i];
  const sweat = i % 2 === 1
    ? `<path fill="#9fd3f0" stroke="${INK}" stroke-width="2" d="M${j(132)} ${j(132)} q-5 8 0 10 q5 -2 0 -10Z"/><path fill="#9fd3f0" stroke="${INK}" stroke-width="2" d="M${j(126)} ${j(146)} q-4 6 0 8 q4 -2 0 -8Z"/>`
    : "";
  const dust = i % 2 === 0
    ? `<circle cx="${j(96)}" cy="${j(232)}" r="5" fill="none" stroke="${INK}" stroke-width="2" opacity=".6"/><circle cx="${j(84)}" cy="${j(226)}" r="3" fill="none" stroke="${INK}" stroke-width="2" opacity=".5"/>`
    : `<circle cx="${j(90)}" cy="${j(228)}" r="4" fill="none" stroke="${INK}" stroke-width="2" opacity=".5"/>`;
  const b = bob[i];
  return `<g class="f f${i}">
    <!-- stand (behind) -->
    <path d="M${j(140)} ${j(150)} L${j(104)} ${j(272)} M${j(140)} ${j(150)} L${j(176)} ${j(272)} M${j(86)} ${j(272)} L${j(194)} ${j(272)}" stroke="${INK}" stroke-width="7" opacity=".85" fill="none" stroke-linecap="round"/>
    <!-- wheel -->
    <circle cx="${j(W[0])}" cy="${j(W[1])}" r="96" fill="none" stroke="${INK}" stroke-width="7"/>
    <circle cx="${j(W[0])}" cy="${j(W[1])}" r="86" fill="none" stroke="${INK}" stroke-width="2.5"/>
    ${spokes}
    <circle cx="${j(W[0])}" cy="${j(W[1])}" r="7" fill="${INK}"/>
    <!-- human -->
    <g transform="translate(142 236) scale(1.4) translate(-142 -236)">
    ${hose([HIP, ...bl])}${shoe(bl[1][0], bl[1][1], 1)}
    ${hose([SH, ...ba])}${glove(ba[1][0], ba[1][1])}
    <path d="M${j(HIP[0])} ${j(HIP[1])} Q${j(140)} ${j(180)} ${j(SH[0])} ${j(SH[1])}" stroke="${INK}" stroke-width="16" stroke-linecap="round" fill="none"/>
    ${hose([HIP, ...fl])}${shoe(fl[1][0], fl[1][1], 1)}
    ${hose([SH, ...fa])}${glove(fa[1][0], fa[1][1])}
    <circle cx="${j(152)}" cy="${j(146)}" r="15" fill="#fff" stroke="${INK}" stroke-width="4"/>
    <ellipse cx="${j(156)}" cy="${j(142)}" rx="3" ry="5.5" fill="${INK}"/>
    <ellipse cx="${j(164)}" cy="${j(142)}" rx="3" ry="5.5" fill="${INK}"/>
    <path d="M${j(154)} ${j(153)} q6 ${i % 2 ? 3 : 5} 12 0" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>
    ${sweat}${dust}
    </g>
    <!-- robot on top of the wheel -->
    <g transform="translate(0 ${b})">
      <path d="M${j(124)} ${j(54)} q-4 14 -10 18 M${j(148)} ${j(54)} q4 14 10 18" stroke="${INK}" stroke-width="5" fill="none" stroke-linecap="round"/>
      <rect x="${j(116)}" y="${j(14)}" width="42" height="40" rx="10" fill="#fff" stroke="${INK}" stroke-width="4"/>
      <rect x="${j(122)}" y="${j(22)}" width="30" height="16" rx="5" fill="${INK}"/>
      <circle cx="${j(130)}" cy="${j(30)}" r="3.5" fill="${SPARK}"/><circle cx="${j(144)}" cy="${j(30)}" r="3.5" fill="${SPARK}"/>
      <path d="M${j(130)} ${j(46)} q7 ${i % 2 ? 4 : 6} 14 0" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M${j(137)} ${j(14)} L${j(137)} ${j(2)}" stroke="${INK}" stroke-width="3"/><circle cx="${j(137)}" cy="${j(2)}" r="4" fill="${SPARK}" stroke="${INK}" stroke-width="2"/>
      ${hose([[158, 36], [170, 40], [176, 30]], 5)}${glove(176, 30)}
      <path d="M${j(176)} ${j(30)} Q${j(240)} ${j(-6 + b)} ${j(292)} ${j(26)}" stroke="#7a4a22" stroke-width="5" fill="none" stroke-linecap="round"/>
    </g>
    <g transform="rotate(${swing[i]} 292 ${26 + b})">
      <line x1="${j(292)}" y1="${j(26 + b)}" x2="${j(292)}" y2="${j(112)}" stroke="${INK}" stroke-width="2"/>
      ${sparkle(292, 130, 1)}
    </g>
  </g>`;
}

const dur = FRAMES * FRAME_MS;
const css = Array.from({ length: FRAMES }, (_, i) => {
  const a = (i / FRAMES) * 100;
  const z = ((i + 1) / FRAMES) * 100;
  return `@keyframes k${i}{0%{opacity:0}${a ? `${a - 0.001}%{opacity:0}` : ""}${a}%{opacity:1}${z - 0.001}%{opacity:1}${z < 100 ? `${z}%{opacity:0}` : ""}100%{opacity:${z < 100 ? 0 : 1}}} .f${i}{animation:k${i} ${dur}ms step-end infinite}`;
}).join("\n");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -20 340 310" width="340" height="310" role="img" aria-label="hitl: a robot on a hamster wheel dangles an AI sparkle in front of a running human">
<style>
.f{opacity:0}
${css}
@keyframes flick{0%,100%{opacity:.10}50%{opacity:.16}}
.grain{animation:flick ${dur / 2}ms step-end infinite}
</style>
<defs>
  <filter id="g"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="3"/><feColorMatrix values="0 0 0 0 .1  0 0 0 0 .08  0 0 0 0 .05  0 0 0 1.4 -.4"/></filter>
  <radialGradient id="v" cx="50%" cy="50%" r="70%"><stop offset="60%" stop-color="${PAPER}" stop-opacity="0"/><stop offset="100%" stop-color="#8a6a3a" stop-opacity=".55"/></radialGradient>
</defs>
<rect x="-10" y="-20" width="340" height="310" rx="18" fill="${PAPER}"/>
${Array.from({ length: FRAMES }, (_, i) => frame(i)).join("\n")}
<rect class="grain" x="-10" y="-20" width="340" height="310" rx="18" filter="url(#g)"/>
<rect x="-10" y="-20" width="340" height="310" rx="18" fill="url(#v)"/>
</svg>`;

const out = process.argv[2];
writeFileSync(`${out}/logo-b-cartoon.svg`, svg);
writeFileSync(
  `${out}/screen.html`,
  `<h2>Logo B — old-cartoon animation (spike)</h2>
<p class="subtitle">4 hand-drawn-style frames at ~8 fps, line "boil" between frames, paper + grain + vignette. Pure SVG, no script: plays in a GitHub README.</p>
<div style="display:flex;gap:40px;align-items:flex-end;flex-wrap:wrap">
  <div><div class="label">README size</div>${svg}</div>
  <div><div class="label">Small (sidebar / social)</div><div style="width:120px">${svg.replace('width="340" height="310"', 'width="120" height="110"')}</div></div>
  <div><div class="label">Icon</div><div style="width:48px">${svg.replace('width="340" height="310"', 'width="48" height="44"')}</div></div>
</div>`,
);
