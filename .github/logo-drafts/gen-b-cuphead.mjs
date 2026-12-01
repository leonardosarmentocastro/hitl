// Throwaway spike: logo direction B in a 1930s "Fleischer / Cuphead" animation idiom.
// Usage: node gen-cuphead.mjs <out dir> [<svg to show next to it>]
import { writeFileSync, readFileSync } from "node:fs";

const N = 8; // drawings per loop
const MS = 83; // 12 drawings a second ("on twos" of 24 fps)
const INK = "#1a1410";
const CREAM = "#fbf3dd";
const PAPER = "#efe2c0";
const RED = "#c9452f";
const OCHRE = "#d9a441";
const TEAL = "#7fb0a8";
const WOOD = "#b9783a";
const GOLD = "#f2b632";

let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const f1 = (v) => Number(v).toFixed(1);
const j = (v, a = 0.7) => f1(v + (rnd() * 2 - 1) * a);
const hose = (a, c, b, w = 7) =>
  `<path d="M${j(a[0])} ${j(a[1])} Q${j(c[0])} ${j(c[1])} ${j(b[0])} ${j(b[1])}" stroke="${INK}" stroke-width="${w}" fill="none" stroke-linecap="round"/>`;
const glove = (x, y, r = 9) =>
  `<g transform="translate(${j(x)} ${j(y)})"><circle r="${r}" fill="#fff" stroke="${INK}" stroke-width="3"/><path d="M-3 -4 v5 M0 -5 v6 M3 -4 v5" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/></g>`;
const shoe = (x, y, rot, fill = OCHRE) =>
  `<ellipse transform="translate(${j(x + 5)} ${j(y)}) rotate(${f1(rot)})" rx="14" ry="8" fill="${fill}" stroke="${INK}" stroke-width="3"/>`;
const pieEye = (x, y, rx, ry, face) =>
  `<ellipse cx="${j(x)}" cy="${j(y)}" rx="${rx}" ry="${ry}" fill="${INK}"/><path d="M${f1(x)} ${f1(y)} L${f1(x + rx + 2)} ${f1(y - ry)} L${f1(x + rx + 2)} ${f1(y - 1)}Z" fill="${face}"/>`;

const W = [170, 195]; // wheel centre
const GROUND = 288;

function leg(phi, hip) {
  const up = Math.max(0, Math.sin(phi));
  const foot = [hip[0] - 30 * Math.cos(phi), GROUND - up * 26];
  const knee = [(hip[0] + foot[0]) / 2 + 13, (hip[1] + foot[1]) / 2 - 6 - 8 * up];
  return hose(hip, knee, foot) + shoe(foot[0], foot[1], up > 0 ? 25 * Math.cos(phi) : 0);
}
function arm(phi, sh) {
  const s = Math.sin(phi);
  const hand = [sh[0] + 28 * s, sh[1] + 12 - 8 * Math.abs(s)];
  return hose(sh, [sh[0] + 9 * s, sh[1] + 22], hand, 6) + glove(hand[0], hand[1]);
}

function film() {
  let s = "";
  for (let k = 0; k < 2; k++) {
    const x = 30 + rnd() * 370;
    s += `<line x1="${f1(x)}" y1="-10" x2="${f1(x + rnd() * 4 - 2)}" y2="335" stroke="${k ? "#fff" : INK}" stroke-width="${k ? 1.2 : 0.8}" opacity="${k ? 0.5 : 0.28}"/>`;
  }
  for (let k = 0; k < 6; k++)
    s += `<circle cx="${f1(30 + rnd() * 370)}" cy="${f1(rnd() * 330)}" r="${f1(0.6 + rnd() * 2)}" fill="${INK}" opacity="${f1(0.25 + rnd() * 0.4)}"/>`;
  if (rnd() > 0.5) {
    const x = 40 + rnd() * 340;
    const y = 20 + rnd() * 280;
    s += `<path d="M${f1(x)} ${f1(y)} q${f1(rnd() * 16 - 8)} ${f1(8 + rnd() * 10)} ${f1(rnd() * 10)} ${f1(20 + rnd() * 10)}" stroke="${INK}" stroke-width="1" fill="none" opacity=".45"/>`;
  }
  s += `<rect x="20" y="-10" width="390" height="345" fill="${rnd() > 0.5 ? "#fff" : "#3a2a10"}" opacity="${f1(rnd() * 0.07)}"/>`;
  return s;
}

function frame(i) {
  const t = i / N;
  const phi = 2 * Math.PI * t;
  const by = -7 * Math.abs(Math.sin(phi)); // bounce twice per stride
  const sy = 1 + 0.09 * Math.cos(2 * phi); // squash and stretch
  const sx = 1 / sy;
  const hip = [165, 238 + by];
  const sh = [174, 206 + by];

  const spokes = Array.from({ length: 8 }, (_, k) => {
    const a = ((k * 45 + (i * 45) / N) * Math.PI) / 180;
    return `<line x1="${W[0]}" y1="${W[1]}" x2="${f1(W[0] + 99 * Math.cos(a))}" y2="${f1(W[1] + 99 * Math.sin(a))}" stroke="${INK}" stroke-width="3" opacity=".55"/>`;
  }).join("");
  const speed =
    i % 2
      ? `<path d="M52 150 q-10 45 0 90 M40 170 q-6 25 0 50" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round" opacity=".6"/>`
      : `<path d="M48 140 q-10 55 4 108" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round" opacity=".6"/>`;

  // human: torso + head, squashed about the hip
  const hx = 182;
  const hy = 172;
  const sweat = [0, 1, 2]
    .map((k) => {
      const p = (t * 2 + k / 3) % 1;
      return `<path transform="translate(${f1(152 - p * 34)} ${f1(150 - 30 * p + 60 * p * p)}) rotate(40)" d="M0 -6 q-5 8 0 10 q5 -2 0 -10Z" fill="#a9d6ee" stroke="${INK}" stroke-width="2" opacity="${f1(1 - p * 0.6)}"/>`;
    })
    .join("");
  const body = `<g transform="translate(${hip[0]} ${f1(hip[1])}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(${-hip[0]} -238)">
      <ellipse transform="rotate(12 169 220)" cx="${j(169)}" cy="${j(218)}" rx="14" ry="21" fill="${INK}"/>
      <ellipse cx="${j(166)}" cy="${j(233)}" rx="17" ry="11" fill="${RED}" stroke="${INK}" stroke-width="3"/>
      <path d="M${j(170)} ${j(150)} q-4 -14 8 -12" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>
      <circle cx="${j(hx)}" cy="${j(hy)}" r="25" fill="${CREAM}" stroke="${INK}" stroke-width="4"/>
      ${pieEye(hx + 6, hy - 5, 4.5, 10, CREAM)}${pieEye(hx + 17, hy - 5, 4.5, 10, CREAM)}
      <ellipse cx="${j(hx + 26)}" cy="${j(hy + 3)}" rx="4" ry="3" fill="${INK}"/>
      <path d="M${j(hx + 2)} ${j(hy + 9)} Q${j(hx + 13)} ${f1(hy + 22 + 4 * Math.sin(2 * phi))} ${j(hx + 22)} ${j(hy + 8)}Z" fill="${INK}"/>
      <ellipse cx="${j(hx + 13)}" cy="${f1(hy + 14 + 2 * Math.sin(2 * phi))}" rx="5" ry="3" fill="${RED}"/>
    </g>`;

  // robot on the rim
  const rb = 3 * Math.sin(2 * phi);
  const rs = 1 + 0.06 * Math.sin(2 * phi + 1);
  const kick = 7 * Math.sin(phi);
  const robot = `
    ${hose([156, 78], [152, 92], [150 + kick, 104], 6)}${shoe(146 + kick, 106, 0, INK)}
    ${hose([184, 78], [188, 92], [190 - kick, 104], 6)}${shoe(186 - kick, 106, 0, INK)}
    <g transform="translate(170 ${f1(78 + rb)}) scale(${(1 / rs).toFixed(3)} ${rs.toFixed(3)}) translate(-170 -78)">
      <path d="M170 24 q${f1(8 * Math.sin(phi))} -8 ${f1(5 * Math.sin(phi))} -17" stroke="${INK}" stroke-width="3" fill="none"/>
      <circle cx="${f1(170 + 5 * Math.sin(phi))}" cy="6" r="5" fill="${GOLD}" stroke="${INK}" stroke-width="2.5"/>
      <rect x="132" y="42" width="10" height="16" rx="3" fill="${INK}"/><rect x="198" y="42" width="10" height="16" rx="3" fill="${INK}"/>
      <rect x="${j(140)}" y="${j(24)}" width="60" height="54" rx="14" fill="${TEAL}" stroke="${INK}" stroke-width="4"/>
      <path d="M150 30 q8 -3 16 0" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" opacity=".7"/>
      <path d="M${j(151)} ${j(31)} L${j(166)} ${j(37)} M${j(189)} ${j(31)} L${j(174)} ${j(37)}" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
      ${pieEye(160, 47, 4.5, 8, TEAL)}${pieEye(180, 47, 4.5, 8, TEAL)}
      <path d="M${j(150)} ${j(60)} Q170 ${f1(76 + 2 * Math.sin(2 * phi))} ${j(190)} ${j(60)} Q170 66 ${f1(150)} ${f1(60)}Z" fill="#fff" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M160 63 v6 M170 64 v7 M180 63 v6" stroke="${INK}" stroke-width="2"/>
      ${hose([140, 58], [124, 64], [132, 76], 6)}${glove(132, 76, 7)}
      ${hose([200, 58], [216, 64], [222, 48], 6)}
      <path d="M${j(222)} ${j(48)} Q${j(296)} ${j(-8)} ${j(352)} ${j(40)}" stroke="${WOOD}" stroke-width="6" fill="none" stroke-linecap="round"/>
      <path d="M${j(222)} ${j(48)} Q${j(296)} ${j(-8)} ${j(352)} ${j(40)}" stroke="${INK}" stroke-width="1.5" fill="none" opacity=".5"/>
      ${glove(222, 48, 8)}
    </g>`;

  // the bait
  const sw = 9 * Math.sin(phi);
  const pulse = 1 + 0.14 * Math.sin(2 * phi);
  const rays =
    i % 2 === 0
      ? `<path d="M-30 -22 l-8 -6 M30 -22 l8 -6 M-30 22 l-8 6 M30 22 l8 6" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`
      : `<path d="M0 -34 v-9 M0 34 v9 M-34 0 h-9 M34 0 h9" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`;
  const bait = `<g transform="rotate(${f1(sw)} 352 ${f1(40 + rb)})">
      <line x1="352" y1="${f1(40 + rb)}" x2="352" y2="126" stroke="${INK}" stroke-width="2"/>
      <g transform="translate(352 150) scale(${pulse.toFixed(3)})">
        ${rays}
        <path d="M0,-24 C3,-7 7,-3 24,0 C7,3 3,7 0,24 C-3,7 -7,3 -24,0 C-7,-3 -3,-7 0,-24Z" fill="${GOLD}" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M-5 -6 q2 -5 5 -8" stroke="#fff" stroke-width="2.5" fill="none" stroke-linecap="round"/>
      </g>
    </g>`;

  const weave = `translate(${f1(rnd() * 1.6 - 0.8)} ${f1(rnd() * 1.6 - 0.8)})`;
  return `<g class="cf" style="animation-delay:${i * MS}ms">
  <g transform="${weave}" filter="url(#ink${i % 3})">
    <ellipse cx="170" cy="320" rx="92" ry="8" fill="${INK}" opacity=".22"/>
    <path d="M170 195 L120 318 M170 195 L220 318 M98 318 L242 318" stroke="#8a6238" stroke-width="8" fill="none" stroke-linecap="round"/>
    ${spokes}
    <circle cx="${W[0]}" cy="${W[1]}" r="105" fill="none" stroke="${WOOD}" stroke-width="10"/>
    <circle cx="${W[0]}" cy="${W[1]}" r="110" fill="none" stroke="${INK}" stroke-width="3.5"/>
    <circle cx="${W[0]}" cy="${W[1]}" r="100" fill="none" stroke="${INK}" stroke-width="3.5"/>
    <circle cx="${W[0]}" cy="${W[1]}" r="8" fill="${INK}"/>
    ${speed}
    ${leg(phi + Math.PI, hip)}${arm(phi, sh)}
    ${body}
    ${leg(phi, hip)}${arm(phi + Math.PI, sh)}
    ${sweat}
    ${robot}
    ${bait}
  </g>
  ${film()}
</g>`;
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="20 -10 390 345" width="390" height="345" role="img" aria-label="hitl: a grinning robot on a hamster wheel dangles a golden sparkle in front of a running human">
<style>
.cf{visibility:hidden;animation:show ${N * MS}ms step-end infinite}
@keyframes show{0%{visibility:visible}${100 / N}%{visibility:hidden}100%{visibility:hidden}}
</style>
<defs>
  <clipPath id="card"><rect x="20" y="-10" width="390" height="345" rx="20"/></clipPath>
  <filter id="wash" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="20"/></filter>
  ${[0, 1, 2].map((k) => `<filter id="ink${k}" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="2" seed="${k * 7 + 2}"/><feDisplacementMap in="SourceGraphic" scale="3"/></filter>`).join("")}
  <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="5"/><feColorMatrix values="0 0 0 0 .12  0 0 0 0 .09  0 0 0 0 .05  0 0 0 1.3 -.45"/></filter>
  <radialGradient id="vig" cx="50%" cy="50%" r="72%"><stop offset="55%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#3a2408" stop-opacity=".6"/></radialGradient>
</defs>
<g clip-path="url(#card)">
  <rect x="20" y="-10" width="390" height="345" fill="${PAPER}"/>
  <g filter="url(#wash)">
    <ellipse cx="120" cy="70" rx="140" ry="80" fill="#8fbdb4" opacity=".55"/>
    <ellipse cx="340" cy="90" rx="110" ry="90" fill="#e8b86a" opacity=".45"/>
    <ellipse cx="215" cy="345" rx="260" ry="60" fill="#9c8a4e" opacity=".6"/>
    <ellipse cx="330" cy="250" rx="80" ry="50" fill="#d98b6a" opacity=".3"/>
  </g>
${Array.from({ length: N }, (_, i) => frame(i)).join("\n")}
  <rect x="20" y="-10" width="390" height="345" filter="url(#grain)" opacity=".16"/>
  <rect x="20" y="-10" width="390" height="345" fill="url(#vig)"/>
</g>
</svg>`;

const out = process.argv[2];
writeFileSync(`${out}/logo-b-cuphead.svg`, svg);
const prev = process.argv[3] ? readFileSync(process.argv[3], "utf8") : "";
const at = (s, w) => s.replace(/width="\d+" height="\d+"/, `width="${w}"`);
writeFileSync(
  `${out}/screen.html`,
  `<h2>Logo B — 1930s cartoon, Cuphead-style motion (spike)</h2>
<p class="subtitle">Left: new. Right: the version you saved. Both are plain SVG, no script.</p>
<div style="display:flex;gap:36px;align-items:flex-end;flex-wrap:wrap">
  <div><div class="label">New — 8 drawings, 12 a second</div>${at(svg, 400)}</div>
  <div><div class="label">Saved — 4 drawings, 8 a second</div>${at(prev, 300)}</div>
</div>
<div style="display:flex;gap:36px;align-items:flex-end;margin-top:24px">
  <div><div class="label">Small</div>${at(svg, 130)}</div>
  <div><div class="label">Icon</div>${at(svg, 52)}</div>
</div>`,
);
