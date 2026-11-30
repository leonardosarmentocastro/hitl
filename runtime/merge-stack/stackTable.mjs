// /hitl:merge-stack — the stack out of an umbrella MR description, as /hitl:umbrella-pr writes
// it: the Markdown table between `<!-- stack -->` and `<!-- /stack -->`, columns
// `slice | title | PR` (header case-insensitive, `MR` accepted for the third), the PR cell `!N`,
// or `—` (or `-`) for a slice with no MR yet. Lines inside the markers that are not table rows
// (the wipe line) are ignored. Strict about what a row holds, lenient about its spacing.

const START = "<!-- stack -->";
const END = "<!-- /stack -->";

const isHeader = (cells) =>
  cells.length === 3 &&
  cells[0].toLowerCase() === "slice" &&
  cells[1].toLowerCase() === "title" &&
  ["pr", "mr"].includes(cells[2].toLowerCase());

const isSeparator = (cells) => cells.every((c) => /^:?-+:?$/.test(c));

function splitRow(line) {
  let body = line.trim();
  if (body.startsWith("|")) body = body.slice(1);
  if (body.endsWith("|")) body = body.slice(0, -1);
  return body.split("|").map((c) => c.trim());
}

/**
 * @param {string} description
 * @returns {{ rows: { slice: number; title: string; mr: number | null }[]; error: string | null }}
 */
export function parseStackTable(description) {
  const text = description ?? "";
  const start = text.indexOf(START);
  const end = start === -1 ? -1 : text.indexOf(END, start + START.length);
  if (start === -1 || end === -1) {
    return { rows: [], error: `no ${START} table found in the umbrella description` };
  }

  const lines = text
    .slice(start + START.length, end)
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("|"));

  const rows = [];
  const fail = (error) => ({ rows: [], error });
  for (const line of lines) {
    const cells = splitRow(line);
    if (isHeader(cells) || isSeparator(cells)) continue;
    const n = rows.length + 1;
    if (cells.length !== 3) {
      return fail(
        `stack table row ${n} has ${cells.length} cells, expected slice | title | PR: ${line}`,
      );
    }
    const [sliceCell, title, prCell] = cells;
    if (!/^\d+$/.test(sliceCell)) {
      return fail(`stack table row ${n}: slice cell "${sliceCell}" is not a number`);
    }
    if (!title) return fail(`stack table row ${n}: title is empty`);
    let mr = null;
    if (prCell !== "—" && prCell !== "-") {
      const m = /^!(\d+)$/.exec(prCell);
      if (!m) return fail(`stack table row ${n}: PR cell "${prCell}" is not written !N or —`);
      mr = Number(m[1]);
      if (rows.some((r) => r.mr === mr)) {
        return fail(`stack table row ${n}: !${mr} is listed twice`);
      }
    }
    rows.push({ slice: Number(sliceCell), title, mr });
  }

  if (rows.length === 0) return fail(`the ${START} table has no rows`);
  const misplaced = rows.findIndex((r, i) => r.slice !== i + 1);
  if (misplaced !== -1) {
    return fail(
      `stack table slices out of order at row ${misplaced + 1}: expected slice ${misplaced + 1}, found ${rows[misplaced].slice}`,
    );
  }
  return { rows, error: null };
}
