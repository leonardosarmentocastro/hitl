// How hitl works, in four stacked acts: the interview, the review, the verdict, the build.
// A 40-second loop in the logo's cartoon style; plain SVG with CSS animation, showing every
// act at its end state under reduced motion. Seeded, so every run writes the same file.
// Usage: node .github/art/how-it-works.mjs [<out dir>]  (default: this script's directory)
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const N = 8;
const MS = 83;
const LOOP = 40; // seconds
const INK = "#1a1410";
const CREAM = "#fbf3dd";
const PAPER = "#efe2c0";
const RED = "#c9452f";
const OCHRE = "#d9a441";
const TEAL = "#7fb0a8";
const COLD = "#b9cfe0";
const MAUVE = "#c9a0c4";
const SALMON = "#e3a78c";
const HOT = "#dd7a5f";
const NAVY = "#3d4a63";
const WOOD = "#b9783a";
const GOLD = "#f2b632";
const GROUND = 288; // local ground of a character drawing
const W = 900;
const H = 1120;
const GA = 235; // ground of each act
const GB = 515;
const GC = 785;
const GD = 1070;
const YELLOW = "#e9d36a";
const SPLIT = [0, 24, 46, 72, 100]; // act boundaries, percent of the loop
const FONT = `font-family="Georgia,serif" font-weight="700"`;

let seed = 31;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const f1 = (v) => Number(v).toFixed(1);
const j = (v, a = 0.7) => f1(v + (rnd() * 2 - 1) * a);
const hose = (a, c, b, w = 7) =>
  `<path d="M${j(a[0])} ${j(a[1])} Q${j(c[0])} ${j(c[1])} ${j(b[0])} ${j(b[1])}" stroke="${INK}" stroke-width="${w}" fill="none" stroke-linecap="round"/>`;
const glove = (x, y, r = 9) =>
  `<g transform="translate(${j(x)} ${j(y)})"><circle r="${r}" fill="#fff" stroke="${INK}" stroke-width="3"/><path d="M-3 -4 v5 M0 -5 v6 M3 -4 v5" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/></g>`;
const shoe = (x, y, fill = OCHRE) =>
  `<ellipse cx="${j(x + 5)}" cy="${j(y)}" rx="14" ry="8" fill="${fill}" stroke="${INK}" stroke-width="3"/>`;
const pieEye = (x, y, rx, ry, face) =>
  `<ellipse cx="${j(x)}" cy="${j(y)}" rx="${rx}" ry="${ry}" fill="${INK}"/><path d="M${f1(x)} ${f1(y)} L${f1(x + rx + 2)} ${f1(y - ry)} L${f1(x + rx + 2)} ${f1(y - 1)}Z" fill="${face}"/>`;
const leg = (hip, dx, fill) =>
  hose(hip, [hip[0] + dx / 2 + 9, (hip[1] + GROUND) / 2 - 4], [hip[0] + dx, GROUND]) +
  shoe(hip[0] + dx, GROUND, fill);

// The human, standing, feet centre x 165, facing right. b = 0 | 1 (two drawings: a soft bounce)
function human(b, reading = false) {
  const by = b ? -3 : 0;
  const sy = b ? 0.97 : 1.03;
  const hip = [165, 238 + by];
  const sh = [174, 206 + by];
  const hx = 182;
  const hy = 172;
  const arm = (dx) =>
    hose(sh, [sh[0] + dx / 2, sh[1] + 22], [sh[0] + dx, sh[1] + 12], 6) +
    glove(sh[0] + dx, sh[1] + 12);
  return `<ellipse cx="170" cy="${GROUND + 8}" rx="34" ry="5" fill="${INK}" opacity=".2"/>
    ${leg(hip, -8)}${arm(-6)}
    <g transform="translate(${hip[0]} ${hip[1]}) scale(${(1 / sy).toFixed(3)} ${sy}) translate(${-hip[0]} -238)">
      <ellipse transform="rotate(4 169 220)" cx="${j(169)}" cy="${j(218)}" rx="14" ry="21" fill="${INK}"/>
      <ellipse cx="${j(166)}" cy="${j(233)}" rx="17" ry="11" fill="${RED}" stroke="${INK}" stroke-width="3"/>
      <path d="M${j(170)} ${j(150)} q-4 -14 8 -12" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>
      <circle cx="${j(hx)}" cy="${j(hy)}" r="25" fill="${CREAM}" stroke="${INK}" stroke-width="4"/>
      ${pieEye(hx + 6, hy - 5, 4.5, 10, CREAM)}${pieEye(hx + 17, hy - 5, 4.5, 10, CREAM)}
      <ellipse cx="${j(hx + 26)}" cy="${j(hy + 3)}" rx="4" ry="3" fill="${INK}"/>
      <path d="M${j(hx + 3)} ${j(hy + 10)} Q${j(hx + 13)} ${j(hy + 19)} ${j(hx + 22)} ${j(hy + 9)}" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>
      ${reading ? `<circle cx="${hx + 5}" cy="${hy - 5}" r="11" fill="none" stroke="${INK}" stroke-width="3"/><circle cx="${hx + 22}" cy="${hy - 5}" r="9" fill="none" stroke="${INK}" stroke-width="3"/><path d="M${hx - 6} ${hy - 6} l-14 -4" stroke="${INK}" stroke-width="3"/>` : ""}
    </g>
    ${leg(hip, 8)}${reading ? hose(sh, [sh[0] + 14, sh[1] + 16], [sh[0] + 34, sh[1] + (b ? 2 : 6)], 6) + `<line x1="${sh[0] + 36}" y1="${sh[1] + 2}" x2="${sh[0] + 48}" y2="${sh[1] - 14}" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><circle cx="${sh[0] + 56}" cy="${sh[1] - 26 + (b ? -3 : 0)}" r="15" fill="#fff" fill-opacity=".5" stroke="${INK}" stroke-width="4"/>` + glove(sh[0] + 34, sh[1] + (b ? 2 : 6)) : arm(8)}`;
}

// A robot head in a 60x54 box at (140,24). kind: plain | reader | breaker | detective
function face(fill, kind = "plain") {
  const extra = {
    plain: "",
    reader: `<circle cx="162" cy="45" r="11" fill="none" stroke="${INK}" stroke-width="3"/><circle cx="184" cy="45" r="11" fill="none" stroke="${INK}" stroke-width="3"/><path d="M173 45 h0.5" stroke="${INK}" stroke-width="3"/>`,
    breaker: `<path d="M150 31 L166 38 M194 31 L178 38" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><path d="M148 26 l-5 -16 l14 10Z M192 26 l5 -16 l-14 10Z" fill="${RED}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`,
    detective: `<ellipse cx="170" cy="27" rx="44" ry="8" fill="${NAVY}" stroke="${INK}" stroke-width="3"/><path d="M144 26 Q146 -6 170 -2 Q194 -6 196 26Z" fill="${NAVY}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><path d="M146 17 H194" stroke="${GOLD}" stroke-width="5"/><path transform="translate(170 70) scale(.5)" d="M0,-18 L5,-6 L18,-6 L8,3 L12,16 L0,8 L-12,16 L-8,3 L-18,-6 L-5,-6Z" fill="${GOLD}" stroke="${INK}" stroke-width="3"/>`,
  }[kind];
  const mouth =
    kind === "breaker"
      ? `<path d="M152 62 Q172 76 192 62 Q172 66 152 62Z" fill="#fff" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`
      : kind === "detective"
        ? `<path d="M158 62 h24" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>`
        : `<path d="M${j(154)} ${j(60)} Q172 72 ${j(192)} ${j(60)}" stroke="${INK}" stroke-width="3.5" fill="none" stroke-linecap="round"/>`;
  return `
      <rect x="132" y="42" width="10" height="16" rx="3" fill="${INK}"/><rect x="198" y="42" width="10" height="16" rx="3" fill="${INK}"/>
      <rect x="${j(140)}" y="${j(24)}" width="60" height="54" rx="14" fill="${fill}" stroke="${INK}" stroke-width="4"/>
      <path d="M150 30 q8 -3 16 0" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" opacity=".7"/>
      ${pieEye(162, 45, 4.5, 8, fill)}${pieEye(182, 45, 4.5, 8, fill)}
      ${mouth}${extra}`;
}

// A robot standing, centre x 170, facing right. hold: none | notes
function robot(b, fill, hold = "none") {
  const by = b ? -3 : 0;
  const sy = b ? 0.97 : 1.03;
  const held =
    hold === "notes"
      ? `<rect x="206" y="30" width="24" height="32" rx="2" fill="${WOOD}" stroke="${INK}" stroke-width="2.5"/><rect x="209" y="35" width="18" height="24" fill="#fff" stroke="${INK}" stroke-width="1.5"/><path d="M212 41 h12 M212 46 h12 M212 51 h8" stroke="${INK}" stroke-width="1.5"/>`
      : "";
  return `<ellipse cx="170" cy="${GROUND + 8}" rx="36" ry="5" fill="${INK}" opacity=".2"/>
    ${leg([160, 246 + by], -6, INK)}
    <g transform="translate(170 ${248 + by}) scale(${(1 / sy).toFixed(3)} ${sy}) translate(-170 -78)">
      <path d="M170 24 q${b ? 6 : -6} -8 ${b ? 4 : -4} -17" stroke="${INK}" stroke-width="3" fill="none"/>
      <circle cx="${170 + (b ? 4 : -4)}" cy="6" r="5" fill="${GOLD}" stroke="${INK}" stroke-width="2.5"/>
      ${hose([140, 58], [126, 66], [134, 76], 6)}${glove(134, 76, 7)}
      ${face(fill)}
      ${hose([200, 58], [212, 68], [216, 60], 6)}${held}${glove(216, 60, 7)}
    </g>
    ${leg([180, 246 + by], 6, INK)}`;
}

const two = (draw) =>
  [0, 1]
    .map(
      (i) =>
        `<g class="${i === 0 ? "hw-i hw-i0" : "hw-i"}" style="animation-delay:${i * 4 * MS}ms">${draw(i)}</g>`,
    )
    .join("");
const place = (x, ground, s, cx, inner, flip = false) =>
  `<g transform="translate(${x} ${ground}) scale(${flip ? -s : s} ${s}) translate(${-cx} ${-GROUND})">${inner}</g>`;
const head = (x, y, fill, kind, s = 0.5) =>
  `<g transform="translate(${x} ${y}) scale(${s}) translate(-170 -51)">${face(fill, kind)}</g>`;

function film() {
  let s = "";
  for (let k = 0; k < 2; k++) {
    const x = rnd() * W;
    s += `<line x1="${f1(x)}" y1="0" x2="${f1(x + rnd() * 4 - 2)}" y2="${H}" stroke="${k ? "#fff" : INK}" stroke-width="${k ? 1.2 : 0.8}" opacity="${k ? 0.45 : 0.25}"/>`;
  }
  for (let k = 0; k < 14; k++)
    s += `<circle cx="${f1(rnd() * W)}" cy="${f1(rnd() * H)}" r="${f1(0.6 + rnd() * 2)}" fill="${INK}" opacity="${f1(0.2 + rnd() * 0.4)}"/>`;
  s += `<rect width="${W}" height="${H}" fill="${rnd() > 0.5 ? "#fff" : "#3a2a10"}" opacity="${f1(rnd() * 0.06)}"/>`;
  return s;
}

// ---------- timeline helpers (percent of the loop) ----------
const css = [];
const T = (name, timing = "step-end") =>
  `animation:${name} ${LOOP}s ${timing} infinite var(--t,0s)`;
let uid = 0;
const stills = []; // classes shown under reduced motion
const slides = []; // [class, dx, dy]: slide classes, held at their end offset under reduced motion
/**
 * A class that is visible only inside the given [from, to] windows. A trailing
 * `{ still: true }` keeps the element visible in the reduced-motion still.
 */
function during(...args) {
  const { still = false } = Array.isArray(args.at(-1)) ? {} : args.pop();
  const wins = args;
  const name = `hw-o${uid++}`;
  if (still) stills.push(name);
  let s = wins[0][0] === 0 ? "" : "0%{opacity:0}";
  for (const [a, b] of wins) s += `${a}%{opacity:1}${b === 100 ? "" : `${b}%{opacity:0}`}`;
  css.push(
    `@keyframes ${name}{${s}100%{opacity:${wins.at(-1)[1] === 100 ? 1 : 0}}}.${name}{${T(name)}}`,
  );
  return name;
}
const from = (p) => during([p, 100], { still: true });
/** A class that slides its element by dx between a% and b%, in `steps` jumps. */
function slide(a, b, dx, dy = 0, steps = 8) {
  const name = `hw-m${uid++}`;
  slides.push([name, dx, dy]);
  css.push(
    `@keyframes ${name}{0%{transform:translate(0,0)}${a}%{transform:translate(0,0)}${b}%{transform:translate(${dx}px,${dy}px)}100%{transform:translate(${dx}px,${dy}px)}}.${name}{${T(name, `steps(${steps},end)`)}}`,
  );
  return name;
}

// ---------- props ----------
const sign = (x, top, ground, num, label, lamp, w = 136) => `
  <line x1="${x}" y1="${ground + 6}" x2="${x + 2}" y2="${top + 36}" stroke="${WOOD}" stroke-width="6" stroke-linecap="round"/>
  <g transform="rotate(${f1(rnd() * 4 - 2)} ${x} ${top + 18})">
    <rect x="${x - w / 2}" y="${top}" width="${w}" height="36" rx="6" fill="${CREAM}" stroke="${INK}" stroke-width="3.5"/>
    <rect class="${lamp}" x="${x - w / 2}" y="${top}" width="${w}" height="36" rx="6" fill="${GOLD}" stroke="${INK}" stroke-width="3.5"/>
    <circle cx="${x - w / 2 + 18}" cy="${top + 18}" r="${String(num).length > 1 ? 12 : 10.5}" fill="${INK}"/>
    <text x="${x - w / 2 + 18}" y="${top + 23}" text-anchor="middle" ${FONT} font-size="${String(num).length > 1 ? 12 : 14}" fill="${CREAM}">${num}</text>
    <text x="${x + 15}" y="${top + 23}" text-anchor="middle" ${FONT} font-style="italic" font-size="${label.length > 16 ? 12.5 : 14}" fill="${INK}">${label}</text>
  </g>`;
const stamp = (x, y, cls) => `
  <g class="${cls}" transform="translate(${x} ${y}) rotate(-14) scale(.85)">
    <circle r="19" fill="${CREAM}" fill-opacity=".9" stroke="${RED}" stroke-width="4"/>
    <path d="M-9 0 l6 7 l12 -14" stroke="${RED}" stroke-width="5.500" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M-28 -18 l-7 -5 M28 -18 l7 -5 M0 -27 v-8" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
  </g>`;
const bubble = (x, y, cls, inner, flip = false) => `
  <g class="${cls}" transform="translate(${x} ${y}) scale(.72)">
    <path transform="scale(${flip ? -1 : 1} 1)" d="M-24 -18 h48 a10 10 0 0 1 10 10 v14 a10 10 0 0 1 -10 10 h-30 l-10 12 l1 -12 h-9 a10 10 0 0 1 -10 -10 v-14 a10 10 0 0 1 10 -10Z" fill="#fff" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
    ${inner}
  </g>`;
const spark = `<path d="M0,-12 C2,-3 3,-2 12,0 C3,2 2,3 0,12 C-2,3 -3,2 -12,0 C-3,-2 -2,-3 0,-12Z" fill="${GOLD}" stroke="${INK}" stroke-width="2"/>`;
const word = (t, fill = INK) =>
  `<text y="7" text-anchor="middle" ${FONT} font-size="20" fill="${fill}">${t}</text>`;
const envelope = (x, y, cls) => `
  <g class="${cls}" transform="translate(${x} ${y}) rotate(-8)">
    <rect x="-18" y="-12" width="36" height="24" rx="2" fill="#fff" stroke="${INK}" stroke-width="3"/>
    <path d="M-18 -12 L0 4 L18 -12" stroke="${INK}" stroke-width="2.5" fill="none"/>
    <circle cy="3" r="4.500" fill="${RED}" stroke="${INK}" stroke-width="1.5"/>
  </g>`;
const banner = (y, text) => `
  <g transform="translate(22 ${y})">
    <rect x="-6" y="-17" width="${text.length * 9.7 + 14}" height="24" rx="4" fill="${INK}"/>
    <text x="2" y="0" ${FONT} font-size="13" letter-spacing="1" fill="${CREAM}">${text}</text>
  </g>`;
const arrow = (x1, x2, y) =>
  `<path d="M${x1} ${y} H${x2} m-10 -7 l10 7 l-10 7" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
const groundLine = (g) =>
  `<path d="M-10 ${g + 10} Q220 ${g + 5} 450 ${g + 11} T910 ${g + 8}" stroke="${INK}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
const desk = (x1, x2, g) =>
  `<path d="M${x1 + 8} ${g - 34} V${g + 6} M${x2 - 8} ${g - 34} V${g + 6}" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><rect x="${x1}" y="${g - 40}" width="${x2 - x1}" height="9" rx="3" fill="${WOOD}" stroke="${INK}" stroke-width="3"/>`;
const SEV = [RED, RED, OCHRE, OCHRE, YELLOW];
/** The findings table: one row per finding, a severity dot and a line. */
const findings = (x, y, s, rowCls) => `<g transform="translate(${x} ${y}) scale(${s})">
  <rect width="88" height="100" rx="2" fill="#fff" stroke="${INK}" stroke-width="3"/>
  <text x="44" y="16" text-anchor="middle" ${FONT} font-size="11.500" fill="${INK}">FINDINGS</text>
  <path d="M6 22 h76" stroke="${INK}" stroke-width="2"/>
  ${SEV.map((c, k) => `<g class="${rowCls[k]}"><circle cx="14" cy="${34 + k * 14}" r="5" fill="${c}" stroke="${INK}" stroke-width="2"/><path d="M26 ${34 + k * 14} h${52 - (k % 2) * 10}" stroke="${INK}" stroke-width="2" stroke-linecap="round"/></g>`).join("")}
</g>`;
/** A sheet of paper whose lines appear one by one. */
const sheet = (x, y, w, h, title, lineCls) => `
  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="#fff" stroke="${INK}" stroke-width="3"/>
  ${title ? `<text x="${x + w / 2}" y="${y + 17}" text-anchor="middle" ${FONT} font-size="12" fill="${INK}">${title}</text>` : ""}
  ${lineCls.map((c, k) => `<path class="${c}" d="M${x + 6} ${y + (title ? 26 : 9) + k * 8} h${w - 12 - (k % 2) * 8}" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`).join("")}`;

// =====================================================================
// ACT 1 — the interview → the writers → the spec            (0% – 30%)
// =====================================================================
const QA = [
  [1, 2.5, 4],
  [4, 5.5, 7],
  [7, 8, 9],
]; // [robot asks, human answers, note written]
const noteLines = QA.map(([, , n]) => from(n));
const typing = Array.from({ length: 8 }, (_, k) => [13 + k, 13.5 + k]);
const specLines = [14.5, 15.7, 16.9, 18.1, 19.3, 20.5].map(from);
const act1 = `
  ${banner(26, "ACT 1 · THE INTERVIEW — YOU + AGENT")}
  ${groundLine(GA)}
  ${sign(175, 42, GA, 1, "the interview", during([0, 10]))}
  ${sign(500, 42, GA, 2, "spec writers", during([10, 21]))}
  ${sign(790, 42, GA, 3, "the spec", during([21, 24]))}
  ${place(92, GA, 0.6, 165, two(human))}
  ${desk(134, 216, GA)}
  ${place(
    262,
    GA,
    0.62,
    170,
    two((b) => robot(b, TEAL, "notes")),
    true,
  )}
  ${bubble(232, 128, during(...QA.map(([a, b]) => [a, b])), word("?"), true)}
  ${bubble(118, 122, during(...QA.map(([, a, b]) => [a, b])), spark)}
  <g class="${slide(10, 13, 262, 0, 10)}"><g transform="rotate(-6 175 ${GA - 60})">${sheet(162, GA - 80, 28, 36, "", noteLines)}</g></g>
  ${arrow(300, 410, GA - 14)}
  <text x="355" y="${GA - 22}" text-anchor="middle" ${FONT} font-style="italic" font-size="11.500" fill="${INK}">the notes</text>
  ${place(
    505,
    GA,
    0.62,
    170,
    two((b) => robot(b, SALMON)),
  )}
  ${desk(532, 612, GA)}
  <rect x="566" y="${GA - 74}" width="24" height="22" fill="#fff" stroke="${INK}" stroke-width="2.5"/>
  <path d="M570 ${GA - 68} h16 M570 ${GA - 62} h16" stroke="${INK}" stroke-width="1.5"/>
  <rect x="552" y="${GA - 58}" width="52" height="18" rx="5" fill="${NAVY}" stroke="${INK}" stroke-width="3"/>
  <path d="M558 ${GA - 49} h40" stroke="${CREAM}" stroke-width="3" stroke-dasharray="3 3"/>
  <path class="${during(...typing)}" d="M548 ${GA - 84} l-8 -8 M578 ${GA - 90} v-11 M608 ${GA - 84} l8 -8" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
  <text class="${during(...typing.map(([a, b]) => [a + 0.5, b + 0.5]))}" x="620" y="${GA - 70}" ${FONT} font-style="italic" font-size="12" fill="${INK}">clack!</text>
  ${arrow(626, 676, GA - 14)}
  <g transform="rotate(3 715 ${GA - 70})">${sheet(688, GA - 112, 56, 78, "SPEC", specLines)}</g>
  <g class="${from(21)}" transform="translate(744 ${GA - 112})">${spark}<path d="M-20 -14 l-7 -6 M20 -14 l7 -6 M0 -20 v-9" stroke="${INK}" stroke-width="3" stroke-linecap="round"/></g>`;

// =====================================================================
// ACT 2 — how hard to review → the findings                  (24% – 46%)
// =====================================================================
const LANES = [
  {
    name: "simple",
    y: 352,
    crew: ["reader"],
    note: "one cold read",
    pill: [26, 29],
    lit: [[26, 29]],
  },
  {
    name: "elaborate",
    y: 402,
    crew: ["reader", "breaker"],
    note: "+ one tries to break it",
    pill: [29, 32],
    lit: [
      [29, 30.5],
      [30.5, 32],
    ],
  },
  {
    name: "complete",
    y: 452,
    crew: ["reader", "breaker", "detective"],
    note: "+ a security audit",
    pill: [32, 42],
    lit: [
      [33, 36],
      [36, 39],
      [39, 42],
    ],
  },
];
const CREW = { reader: COLD, breaker: HOT, detective: "#aab4c4" };
const lanes = LANES.map(
  (l) => `
  <rect x="196" y="${l.y - 21}" width="402" height="42" rx="21" fill="${CREAM}" fill-opacity=".55" stroke="${INK}" stroke-width="2.5"/>
  <rect class="${during(l.pill, { still: l === LANES[2] })}" x="196" y="${l.y - 21}" width="402" height="42" rx="21" fill="${GOLD}" fill-opacity=".55" stroke="${INK}" stroke-width="3.5"/>
  <text x="212" y="${l.y + 5}" ${FONT} font-style="italic" font-size="14" fill="${INK}">${l.name}</text>
  ${l.crew.map((c, k) => `<circle class="${during(l.lit[k])}" cx="${318 + k * 48}" cy="${l.y}" r="22" fill="#fff" stroke="${RED}" stroke-width="4"/>${head(318 + k * 48, l.y + 2, CREW[c], c, 0.46)}`).join("")}
  <text x="${318 + l.crew.length * 48 - 14}" y="${l.y + 4}" ${FONT} font-style="italic" font-size="11.500" fill="${INK}">${l.note}</text>`,
).join("");
const act2 = `
  ${banner(288, "ACT 2 · THE REVIEW — BY REVIEWERS WHO NEVER SAW THE INTERVIEW")}
  ${groundLine(GB)}
  ${sign(104, 304, GB, 4, "how hard to review?", during([24, 42]), 178)}
  <g class="${from(24)}" transform="rotate(-4 70 420)">${sheet(48, 384, 44, 60, "SPEC", [from(24), from(24), from(24), from(24)])}</g>
  ${arrow(140, 186, 402)}
  ${lanes}
  ${arrow(612, 676, 402)}
  ${sign(770, 304, GB, 5, "the findings", during([42, 46]))}
  <g transform="rotate(3 740 420)">${findings(696, 366, 1, [34, 35.5, 37, 38.5, 40.5].map(from))}</g>
  ${[
    ["blocker", RED],
    ["major", OCHRE],
    ["minor", YELLOW],
  ]
    .map(
      ([t, c], k) =>
        `<circle cx="${676 + k * 68}" cy="${GB - 16}" r="5" fill="${c}" stroke="${INK}" stroke-width="2"/><text x="${685 + k * 68}" y="${GB - 12}" ${FONT} font-style="italic" font-size="11" fill="${INK}">${t}</text>`,
    )
    .join("")}`;

// =====================================================================
// ACT 3 — triage → your call → the spec is amended → slices → handover (46% – 72%)
// =====================================================================
const TRAYS = [
  ["apply", 630],
  ["decline", 668],
  ["your call", 706],
];
// finding k lands in tray t at p%
const SORT = [
  [0, 0, 48],
  [1, 2, 50],
  [2, 0, 52],
  [3, 1, 54],
  [4, 2, 55.5],
];
const trays = TRAYS.map(([name, y], t) => {
  const mine = SORT.filter(([, tt]) => tt === t);
  return `
  <rect x="92" y="${y}" width="134" height="30" rx="6" fill="${CREAM}" stroke="${INK}" stroke-width="3"/>
  ${t === 2 ? `<rect class="${during([56, 63])}" x="92" y="${y}" width="134" height="30" rx="6" fill="${GOLD}" stroke="${INK}" stroke-width="3"/>` : ""}
  <text x="100" y="${y + 20}" ${FONT} font-style="italic" font-size="12.500" fill="${INK}">${name}</text>
  ${mine.map(([k, , p], n) => `<circle class="${from(p)}" cx="${180 + n * 17}" cy="${y + 15}" r="6" fill="${SEV[k]}" stroke="${INK}" stroke-width="2"/>`).join("")}
  ${t === 2 ? [59.5, 62.5].map((p, n) => `<path class="${from(p)}" d="M${176 + n * 17} ${y + 15} l3 4 l6 -8" stroke="${INK}" stroke-width="2.500" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`).join("") : ""}`;
}).join("");
const ASK = [
  [56.5, 58, 59.5],
  [59.5, 61, 62.5],
];
const act3 = `
  ${banner(556, "ACT 3 · THE VERDICT — THE AGENT SORTS, YOU DECIDE")}
  ${groundLine(GC)}
  ${sign(250, 572, GC, 6, "the triage", during([46, 56]))}
  ${sign(404, 572, GC, 7, "your call", during([56, 63]))}
  ${sign(560, 572, GC, 8, "spec amended", during([63, 67]))}
  ${sign(720, 572, GC, 9, "slice plans", during([67, 72]))}
  <g transform="rotate(-4 50 670)">${findings(
    24,
    640,
    0.56,
    SORT.map(([, , p]) => during([46, p])),
  )}</g>
  ${trays}
  ${place(
    292,
    GC,
    0.62,
    170,
    two((b) => robot(b, TEAL, "notes")),
  )}
  ${desk(326, 396, GC)}
  ${place(436, GC, 0.6, 165, two(human), true)}
  ${bubble(322, GC - 106, during(...ASK.map(([a, b]) => [a, b])), word("?"))}
  ${bubble(412, GC - 112, during(...ASK.map(([, a, b]) => [a, b])), spark, true)}
  ${arrow(462, 494, GC - 14)}
  <g transform="rotate(2 534 ${GC - 72})">${sheet(506, GC - 112, 56, 78, "SPEC", [46, 46, 46, 46].map(from))}
    <path class="${from(63.5)}" d="M512 ${GC - 54} h40" stroke="${RED}" stroke-width="2.500" stroke-linecap="round"/>
    <path class="${from(64.5)}" d="M512 ${GC - 46} h30" stroke="${RED}" stroke-width="2.500" stroke-linecap="round"/>
  </g>
  <text x="534" y="${GC - 137}" text-anchor="middle" ${FONT} font-style="italic" font-size="11.500" fill="${INK}">↺ up to 2 rounds,</text>
  <text x="534" y="${GC - 124}" text-anchor="middle" ${FONT} font-style="italic" font-size="11.500" fill="${INK}">then you approve</text>
  ${stamp(566, GC - 40, from(66))}
  ${arrow(600, 634, GC - 14)}
  ${[RED, OCHRE, TEAL].map((c, k) => `<g class="${from(67.5 + k * 0.8)}"><rect x="648" y="${GC - 16 - k * 18}" width="44" height="18" rx="3" fill="${c}" stroke="${INK}" stroke-width="3"/><text x="670" y="${GC - 3 - k * 18}" text-anchor="middle" ${FONT} font-size="11" fill="${INK}">${k + 1}</text></g>`).join("")}
  <text x="670" y="${GC - 92}" text-anchor="middle" ${FONT} font-style="italic" font-size="11.500" fill="${INK}">small slices,</text>
  <text x="670" y="${GC - 79}" text-anchor="middle" ${FONT} font-style="italic" font-size="11.500" fill="${INK}">same review ↺</text>
  ${arrow(742, 790, GC - 14)}
  ${envelope(840, GC - 28, from(71))}
  <text class="${from(71)}" x="840" y="${GC - 50}" text-anchor="middle" ${FONT} font-style="italic" font-size="12.500" fill="${INK}">the handover</text>`;

// =====================================================================
// ACT 4 — a new session: the agents' wheel                   (72% – 100%)
// =====================================================================
const CX = 400;
const CY = 935;
const R = 90;
const D = R * 0.707;
const LAPS = [
  [74.5, 80.5],
  [80.5, 86.5],
  [86.5, 92.5],
];
const STATIONS = [
  ["implementer", TEAL, -1, -1],
  ["reviewer", COLD, 1, -1],
  ["fixer", OCHRE, 1, 1],
  ["evidence", MAUVE, -1, 1],
];
LAPS.forEach(([a, b], k) =>
  css.push(
    `@keyframes hw-tr${k}{0%{transform:rotate(-45deg)}${a}%{transform:rotate(-45deg)}${b}%{transform:rotate(315deg)}100%{transform:rotate(315deg)}}.hw-tr${k}{transform-origin:${CX}px ${CY}px;${T(`hw-tr${k}`, "steps(8,end)")}}`,
  ),
);
const PRX = 650;
const TOP = GD - 40; // the desk top
const act4 = `
  ${banner(826, "ACT 4 · THE BUILD — A NEW SESSION, AGENTS ONLY")}
  ${groundLine(GD)}
  ${sign(132, 870, GD, 10, "/implement-stack", during([72, 74.5]), 164)}
  ${place(
    58,
    GD,
    0.62,
    170,
    two((b) => robot(b, "#a8c98f")),
  )}
  ${desk(92, 186, GD)}
  <g class="${slide(72, 73.4, 190, 0, 7)}">${envelope(-52, GD - 54, from(72))}</g>
  ${bubble(96, GD - 112, during([73.4, 74.5]), word("!", RED))}
  <rect x="194" y="${GD - 12}" width="34" height="18" rx="4" fill="${NAVY}" stroke="${INK}" stroke-width="3"/>
  <g class="${during([0, 74.5])}"><path d="M211 ${GD - 10} L198 ${GD - 46}" stroke="${INK}" stroke-width="6" stroke-linecap="round"/><circle cx="198" cy="${GD - 48}" r="8" fill="${RED}" stroke="${INK}" stroke-width="3"/></g>
  <g class="${from(74.5)}"><path d="M211 ${GD - 10} L224 ${GD - 40}" stroke="${INK}" stroke-width="6" stroke-linecap="round"/><circle cx="224" cy="${GD - 42}" r="8" fill="${GOLD}" stroke="${INK}" stroke-width="3"/>
    <path d="M212 ${GD - 58} l-5 -7 M224 ${GD - 60} v-9 M236 ${GD - 56} l5 -7" stroke="${INK}" stroke-width="3" stroke-linecap="round"/></g>
  <text x="211" y="${GD + 30}" text-anchor="middle" ${FONT} font-style="italic" font-size="11.500" fill="${INK}">start</text>
  ${arrow(236, 296, CY + 35)}
  <ellipse cx="${CX}" cy="${GD + 8}" rx="80" ry="6" fill="${INK}" opacity=".2"/>
  <path d="M${CX} ${CY} L${CX - 52} ${GD + 6} M${CX} ${CY} L${CX + 52} ${GD + 6} M${CX - 70} ${GD + 6} L${CX + 70} ${GD + 6}" stroke="#8a6238" stroke-width="7" fill="none" stroke-linecap="round"/>
  <g class="${during([0, 74.5])}">${Array.from({ length: 8 }, (_, k) => {
    const a = (k * 45 * Math.PI) / 180;
    return `<line x1="${CX}" y1="${CY}" x2="${f1(CX + (R - 6) * Math.cos(a))}" y2="${f1(CY + (R - 6) * Math.sin(a))}" stroke="${INK}" stroke-width="2.5" opacity=".4"/>`;
  }).join("")}</g>
  <g class="${from(74.5)}">${Array.from(
    { length: N },
    (_, i) =>
      `<g class="${i === 0 ? "hw-c hw-c0" : "hw-c"}" style="animation-delay:${i * MS}ms">${Array.from(
        { length: 8 },
        (_, k) => {
          const a = ((k * 45 + (i * 45) / N) * Math.PI) / 180;
          return `<line x1="${CX}" y1="${CY}" x2="${f1(CX + (R - 6) * Math.cos(a))}" y2="${f1(CY + (R - 6) * Math.sin(a))}" stroke="${INK}" stroke-width="2.5" opacity=".4"/>`;
        },
      ).join("")}</g>`,
  ).join("")}
    <path d="M${CX - R - 16} ${CY - 40} q-12 40 0 80 M${CX + R + 16} ${CY - 40} q12 40 0 80" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round" opacity=".55"/></g>
  <circle cx="${CX}" cy="${CY}" r="${R - 4}" fill="none" stroke="${WOOD}" stroke-width="9"/>
  <circle cx="${CX}" cy="${CY}" r="${R}" fill="none" stroke="${INK}" stroke-width="3.5"/>
  <circle cx="${CX}" cy="${CY}" r="${R - 9}" fill="none" stroke="${INK}" stroke-width="3"/>
  <circle cx="${CX}" cy="${CY}" r="7" fill="${INK}"/>
  ${LAPS.map((w, k) => `<g class="hw-tr${k}"><g class="${during(w)}"><rect x="${CX - 16}" y="${CY - 63}" width="32" height="18" rx="3" fill="${[RED, OCHRE, TEAL][k]}" stroke="${INK}" stroke-width="3"/><text x="${CX}" y="${CY - 50}" text-anchor="middle" ${FONT} font-size="11" fill="${INK}">${k + 1}</text></g></g>`).join("")}
  ${STATIONS.map(([name, fill, sx, sy], k) => {
    const x = CX + sx * D;
    const y = CY + sy * D;
    const lit = during(
      ...LAPS.map(([a, b]) => [a + ((b - a) * k) / 4, a + ((b - a) * (k + 1)) / 4]),
    );
    return `<circle class="${lit}" cx="${f1(x)}" cy="${f1(y)}" r="27" fill="${GOLD}" stroke="${INK}" stroke-width="2.5"/>${head(f1(x), f1(y), fill, "plain", 0.52)}
      <text x="${f1(x + sx * 30)}" y="${f1(y + sy * 22 + 5)}" text-anchor="${sx < 0 ? "end" : "start"}" ${FONT} font-style="italic" font-size="14" fill="${INK}">${name}</text>`;
  }).join("")}
  <text x="${CX}" y="${GD + 30}" text-anchor="middle" ${FONT} font-style="italic" font-size="12.500" fill="${INK}">one lap per slice</text>
  ${arrow(520, 586, CY + 35)}
  <g class="${from(92.5)}">
    <path d="M800 ${GD + 6} V${GD - 84} h26 V${GD + 6}" stroke="${INK}" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="798" y="${GD - 88}" width="30" height="34" rx="6" fill="${WOOD}" stroke="${INK}" stroke-width="3"/>
    ${place(
      778,
      GD + 14,
      0.66,
      165,
      two((b) => human(b, true)),
      true,
    )}
  </g>
  <rect x="606" y="${GD - 34}" width="200" height="40" fill="#c98f52" stroke="${INK}" stroke-width="3"/>
  ${desk(600, 812, GD)}
  ${LAPS.map(
    ([, b], k) => `
  <g class="${from(b)}" transform="rotate(${[-3, 2, -1.5][k]} ${PRX} ${TOP - 12 - k * 25})">
    <rect x="${PRX - 36}" y="${TOP - 24 - k * 25}" width="72" height="24" rx="4" fill="#fff" stroke="${INK}" stroke-width="3"/>
    <rect x="${PRX - 36}" y="${TOP - 24 - k * 25}" width="12" height="24" rx="4" fill="${[RED, OCHRE, TEAL][k]}" stroke="${INK}" stroke-width="3"/>
    <text x="${PRX + 6}" y="${TOP - 7 - k * 25}" text-anchor="middle" ${FONT} font-size="13" fill="${INK}">PR ${k + 1}</text>
  </g>`,
  ).join("")}
  <g class="${from(93.5)}" transform="translate(${PRX} ${TOP - 112})">
    <path d="M-50 0 Q0 -52 50 0 q-12 -9 -25 0 q-12 -9 -25 0 q-12 -9 -25 0 q-12 -9 -25 0Z" fill="${RED}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
    <path d="M0 -4 V30" stroke="${INK}" stroke-width="3"/>
    <text y="-36" text-anchor="middle" ${FONT} font-style="italic" font-size="12.500" fill="${INK}">umbrella PR</text>
  </g>
  ${sign(806, 852, GD, 11, "you review", during([94.5, 100]))}
  ${stamp(872, 896, from(97.5))}`;

// ---------- assemble ----------
css.unshift(
  `.hw-c{visibility:hidden;animation:hw-show ${N * MS}ms step-end infinite}`,
  `.hw-i{visibility:hidden;animation:hw-show2 ${N * MS}ms step-end infinite}`,
  `@keyframes hw-show{0%{visibility:visible}${100 / N}%{visibility:hidden}100%{visibility:hidden}}`,
  `@keyframes hw-show2{0%{visibility:visible}50%{visibility:hidden}100%{visibility:hidden}}`,
);
const ROWS = [
  [0, 262],
  [262, 530],
  [530, 800],
  [800, H],
];
const dims = ROWS.map(([y1, y2], k) => {
  const off = [
    [0, SPLIT[k]],
    [SPLIT[k + 1], 100],
  ].filter(([a, b]) => b > a);
  return `<rect class="${during(...off)}" y="${y1}" width="${W}" height="${y2 - y1}" fill="#3a2a10" fill-opacity=".42"/>`;
});
const acts = [act1, act2, act3, act4];
// The reduced-motion still: every act undimmed, at its end state. It must be the last rule:
// `[class^="hw-"]` and `.hw-oN` have the same specificity.
css.push(
  `@media (prefers-reduced-motion:reduce){` +
    `[class^="hw-"]{animation:none}` +
    `[class^="hw-o"]{opacity:0}` +
    stills.map((c) => `.${c}{opacity:1}`).join("") +
    slides.map(([c, dx, dy]) => `.${c}{transform:translate(${dx}px,${dy}px)}`).join("") +
    `.hw-c0,.hw-i0{visibility:visible}}`,
);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="How hitl works, in four acts. Act 1: the agent interviews you and takes notes; the notes become a written spec. Act 2: reviewers who never saw the interview read the spec, as hard as you choose (simple: one cold read; elaborate: plus one who tries to break it; complete: plus a security audit), and write a table of findings by severity. Act 3: the agent sorts each finding into apply, decline or your call, asks you about the ones only you can decide, and amends the spec, for up to two rounds; you approve; the work is planned as small slices, reviewed the same way, and a handover letter is written. Act 4: in a new session, agents only, each slice goes through implementer, reviewer, fixer and evidence and becomes one PR; an umbrella PR collects them and you review.">
<style>${css.join("\n")}</style>
<defs>
  <clipPath id="hw-card"><rect width="${W}" height="${H}" rx="20"/></clipPath>
  <filter id="hw-wash" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="24"/></filter>
  <filter id="hw-ink" x="-2%" y="-2%" width="104%" height="104%"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="2.4"/></filter>
  <filter id="hw-grain"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="5"/><feColorMatrix values="0 0 0 0 .12  0 0 0 0 .09  0 0 0 0 .05  0 0 0 1.3 -.45"/></filter>
  <radialGradient id="hw-vig" cx="50%" cy="50%" r="75%"><stop offset="64%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#3a2408" stop-opacity=".5"/></radialGradient>
</defs>
<g clip-path="url(#hw-card)">
  <rect width="${W}" height="${H}" fill="${PAPER}"/>
  <g filter="url(#hw-wash)">
    <ellipse cx="160" cy="70" rx="220" ry="90" fill="#8fbdb4" opacity=".5"/>
    <ellipse cx="700" cy="110" rx="220" ry="100" fill="#e8b86a" opacity=".42"/>
    <ellipse cx="450" cy="${GA + 28}" rx="560" ry="24" fill="#9c8a4e" opacity=".5"/>
    <ellipse cx="680" cy="400" rx="240" ry="100" fill="#8fbdb4" opacity=".4"/>
    <ellipse cx="170" cy="420" rx="200" ry="100" fill="#d98b6a" opacity=".3"/>
    <ellipse cx="450" cy="${GB + 28}" rx="560" ry="24" fill="#9c8a4e" opacity=".5"/>
    <ellipse cx="200" cy="680" rx="220" ry="100" fill="#e8b86a" opacity=".38"/>
    <ellipse cx="700" cy="670" rx="220" ry="100" fill="#8fbdb4" opacity=".4"/>
    <ellipse cx="450" cy="${GC + 28}" rx="560" ry="24" fill="#9c8a4e" opacity=".5"/>
    <ellipse cx="180" cy="950" rx="220" ry="100" fill="#8fbdb4" opacity=".4"/>
    <ellipse cx="720" cy="940" rx="220" ry="100" fill="#d98b6a" opacity=".3"/>
    <ellipse cx="450" cy="${H + 6}" rx="560" ry="46" fill="#9c8a4e" opacity=".6"/>
  </g>
  ${acts.map((a, k) => `<g filter="url(#hw-ink)">${a}</g>${dims[k]}`).join("\n")}
  ${Array.from({ length: N }, (_, i) => `<g class="${i === 0 ? "hw-c hw-c0" : "hw-c"}" style="animation-delay:${i * MS}ms">${film()}</g>`).join("")}
  <rect width="${W}" height="${H}" filter="url(#hw-grain)" opacity=".15"/>
  <rect width="${W}" height="${H}" fill="url(#hw-vig)"/>
</g>
</svg>`;

const out = process.argv[2] ?? import.meta.dirname;
writeFileSync(join(out, "how-it-works.svg"), svg);
