#!/usr/bin/env node
// Fake GitLab REST API for the PR-shim tests. Run as
//   node server.mjs --state <json file> --log <file>
// It listens on 127.0.0.1, port 0, and prints {"port":<n>} as its first stdout line. The state
// file is re-read on every request:
//   { mode?: "ok"|"fail"|"redirect", project?: <url-encoded id, default "g%2Fr">,
//     failFromPage?: n (a paged list answers 500 from page n on),
//     htmlFromPage?: n (a paged list answers 200 with an HTML body from page n on),
//     mergeRequests: MR[],
//     approvals: { [iid]: { approved_by?: [{ user: { username } }], approved?: boolean } },
//     discussions: { [iid]: Discussion[] }, notes?: { [iid]: Note[] },
//     user?: User (GET /api/v4/user, the token's own user; default { id: 1, username: "hitl" }),
//     projectRecord?: Project (GET /projects/:p), protectedBranches?: ProtectedBranch[],
//     projectApprovals?: ProjectApprovals | "forbidden" | "missing" (GET /projects/:p/approvals;
//       403, or 404 as on a tier without the API),
//     pipelines?: { [iid]: Pipeline[] } (GET merge_requests/:iid/pipelines, newest first),
//     jobs?: { [pipelineId]: Job[] } (GET pipelines/:id/jobs),
//     traces?: { [jobId]: string } (GET jobs/:id/trace, plain text),
//     createPipeline?: { status, message } (POST /projects/:p/pipeline answers it instead),
//     mergeScript?: { [iid]: { status, message }[] } (PUT merge_requests/:iid/merge answers
//       these, one per call, before it merges),
//     bare?: <path> (a bare repository: a merge squashes the source branch onto the target,
//       keeps the source branch, and records the head as refs/merge-requests/<iid>/head) }
// with MR and Discussion in GitLab's REST shape. Every request appends one JSON line to the
// log: { method, path, query, token, body } (body parsed as JSON when it is). Writes —
// POST merge_requests, PUT merge_requests/:iid, PUT merge_requests/:iid/merge,
// POST merge_requests/:iid/notes, POST pipeline — rewrite the state file. A POST for a source and target branch that already have an opened MR is 409.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const STATE = opt("--state");
const LOG = opt("--log");
if (!STATE || !LOG) {
  process.stderr.write("usage: server.mjs --state <file> --log <file>\n");
  process.exit(1);
}

// GitLab's draft rule, the same narrow one the backend's create uses.
const DRAFT_MARKER = /^(?:\[draft\]|\(draft\)|draft:|draft - |draft$)/i;

const IDENTITY = {
  GIT_AUTHOR_NAME: "Fake GitLab",
  GIT_AUTHOR_EMAIL: "fake-gitlab@example.com",
  GIT_COMMITTER_NAME: "Fake GitLab",
  GIT_COMMITTER_EMAIL: "fake-gitlab@example.com",
};

const gitIn = (bare, args) =>
  execFileSync("git", ["-C", bare, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ...IDENTITY },
  }).trim();

/** Squash `source` onto `target` in `bare` (a three-way tree merge when the target moved on). */
function squashInBare(bare, iid, source, target) {
  const sourceHead = gitIn(bare, ["rev-parse", `refs/heads/${source}^{commit}`]);
  const targetHead = gitIn(bare, ["rev-parse", `refs/heads/${target}^{commit}`]);
  let tree = gitIn(bare, ["rev-parse", `${sourceHead}^{tree}`]);
  try {
    gitIn(bare, ["merge-base", "--is-ancestor", targetHead, sourceHead]);
  } catch {
    tree = gitIn(bare, ["merge-tree", "--write-tree", targetHead, sourceHead]).split("\n")[0];
  }
  const squash = gitIn(bare, ["commit-tree", tree, "-p", targetHead, "-m", `squash ${source}`]);
  gitIn(bare, ["update-ref", `refs/heads/${target}`, squash, targetHead]);
  gitIn(bare, ["update-ref", `refs/merge-requests/${iid}/head`, sourceHead]);
  return { sha: sourceHead, squash };
}

function save(state) {
  writeFileSync(STATE, JSON.stringify(state));
}

function send(res, status, json, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(json));
}

/** One page of `items`, with GitLab's x-next-page header. */
function sendPage(res, items, query, state) {
  const perPage = Number(query.per_page ?? 20) || 20;
  const page = Number(query.page ?? 1) || 1;
  if (state.failFromPage && page >= state.failFromPage) {
    return send(res, 500, { message: "boom" });
  }
  if (state.htmlFromPage && page >= state.htmlFromPage) {
    res.writeHead(200, { "content-type": "text/html" });
    return res.end("<html><body>proxy login</body></html>");
  }
  const slice = items.slice((page - 1) * perPage, page * perPage);
  const next = page * perPage < items.length ? String(page + 1) : "";
  send(res, 200, slice, { "x-next-page": next, "x-page": String(page) });
}

function handle(req, res, bodyText) {
  const url = new URL(req.url, "http://127.0.0.1");
  const query = Object.fromEntries(url.searchParams);
  const token = req.headers["private-token"] ?? null;
  let body = null;
  if (bodyText !== "") {
    try {
      body = JSON.parse(bodyText);
    } catch {
      body = bodyText;
    }
  }
  appendFileSync(
    LOG,
    `${JSON.stringify({ method: req.method, path: url.pathname, query, token, body })}\n`,
  );

  const state = JSON.parse(readFileSync(STATE, "utf8"));
  if (state.mode === "fail") return send(res, 500, { message: "boom" });
  if (state.mode === "redirect") {
    return send(res, 301, { message: "moved" }, { location: "http://127.0.0.1:1/elsewhere" });
  }

  const parts = url.pathname.split("/").filter(Boolean);
  if (req.method === "GET" && url.pathname === "/api/v4/user") {
    return send(res, 200, state.user ?? { id: 1, username: "hitl" });
  }
  if (parts[0] !== "api" || parts[1] !== "v4" || parts[2] !== "projects") {
    return send(res, 404, { error: "404 Not Found" });
  }
  if (parts[3] !== (state.project ?? "g%2Fr")) {
    return send(res, 404, { message: "404 Project Not Found" });
  }
  const rest = parts.slice(4);
  const mrs = state.mergeRequests ?? [];

  if (req.method === "GET" && rest.length === 0) {
    return send(res, 200, state.projectRecord ?? { squash_option: "default_off" });
  }
  if (req.method === "GET" && rest.length === 1 && rest[0] === "protected_branches") {
    return sendPage(res, state.protectedBranches ?? [], query, state);
  }
  if (req.method === "GET" && rest.length === 1 && rest[0] === "approvals") {
    if (state.projectApprovals === "forbidden") return send(res, 403, { message: "403 Forbidden" });
    if (state.projectApprovals === "missing") return send(res, 404, { message: "404 Not Found" });
    return send(res, 200, state.projectApprovals ?? { reset_approvals_on_push: false });
  }

  if (req.method === "GET" && rest[0] === "pipelines" && rest[2] === "jobs" && rest.length === 3) {
    return sendPage(res, state.jobs?.[rest[1]] ?? [], query, state);
  }
  if (req.method === "GET" && rest[0] === "jobs" && rest[2] === "trace" && rest.length === 3) {
    const trace = state.traces?.[rest[1]];
    if (trace === undefined) return send(res, 404, { message: "404 Not found" });
    res.writeHead(200, { "content-type": "text/plain" });
    return res.end(trace);
  }

  // ASSUMPTION (not seen in a real response): a created branch pipeline answers 201 with
  // { id, sha, ref, status: "created" } and is listed first among the pipelines of every open MR
  // whose source branch is the ref.
  if (req.method === "POST" && rest.length === 1 && rest[0] === "pipeline") {
    if (state.createPipeline) {
      return send(res, state.createPipeline.status, { message: state.createPipeline.message });
    }
    const ref = query.ref;
    let sha = `sha-${ref}`;
    if (state.bare) {
      try {
        sha = gitIn(state.bare, ["rev-parse", `refs/heads/${ref}^{commit}`]);
      } catch {
        return send(res, 400, { message: { base: ["Reference not found"] } });
      }
    }
    const pipelines = { ...(state.pipelines ?? {}) };
    const all = Object.values(pipelines).flat();
    const id = all.reduce((max, p) => Math.max(max, Number(p.id) || 0), 0) + 1;
    const created = { id, sha, ref, status: "created", created_at: new Date().toISOString() };
    for (const mr of mrs) {
      if (mr.state === "opened" && mr.source_branch === ref) {
        pipelines[mr.iid] = [created, ...(pipelines[mr.iid] ?? [])];
      }
    }
    save({ ...state, pipelines });
    return send(res, 201, created);
  }

  if (req.method === "GET" && rest.length === 1 && rest[0] === "merge_requests") {
    const labelsWanted = query.labels ? query.labels.split(",") : [];
    const items = mrs.filter(
      (mr) =>
        (!query.state || query.state === "all" || mr.state === query.state) &&
        labelsWanted.every((l) => (mr.labels ?? []).includes(l)) &&
        (!query.source_branch || mr.source_branch === query.source_branch) &&
        (!query.target_branch || mr.target_branch === query.target_branch),
    );
    return sendPage(res, items, query, state);
  }

  if (req.method === "POST" && rest.length === 1 && rest[0] === "merge_requests") {
    const b = body ?? {};
    const existing = mrs.find(
      (m) =>
        m.state === "opened" &&
        m.source_branch === b.source_branch &&
        m.target_branch === b.target_branch,
    );
    if (existing) {
      return send(res, 409, {
        message: [
          `Another open merge request already exists for this source branch: !${existing.iid}`,
        ],
      });
    }
    const iid = mrs.reduce((max, m) => Math.max(max, m.iid), 0) + 1;
    const origin = `http://${req.headers.host}`;
    const created = {
      iid,
      web_url: `${origin}/g/r/-/merge_requests/${iid}`,
      source_branch: b.source_branch,
      target_branch: b.target_branch,
      state: "opened",
      draft: DRAFT_MARKER.test(b.title ?? ""),
      title: b.title,
      description: b.description ?? null,
      sha: `sha-${iid}`,
      labels: b.labels ? String(b.labels).split(",").filter(Boolean) : [],
    };
    save({ ...state, mergeRequests: [...mrs, created] });
    return send(res, 201, created);
  }

  if (rest[0] === "merge_requests" && rest.length >= 2) {
    const iid = Number(rest[1]);
    const mr = mrs.find((m) => m.iid === iid);
    if (!mr) return send(res, 404, { message: "404 Not found" });
    if (req.method === "GET" && rest.length === 2) return send(res, 200, mr);
    if (req.method === "GET" && rest[2] === "approvals" && rest.length === 3) {
      return send(res, 200, {
        approved_by: [],
        approved: false,
        ...(state.approvals?.[iid] ?? {}),
      });
    }
    if (req.method === "GET" && rest[2] === "pipelines" && rest.length === 3) {
      return sendPage(res, state.pipelines?.[iid] ?? [], query, state);
    }
    if (req.method === "PUT" && rest[2] === "merge" && rest.length === 3) {
      const scripted = state.mergeScript?.[iid] ?? [];
      if (scripted.length > 0) {
        const { status, message } = scripted.shift();
        save(state);
        return send(res, status, { message });
      }
      if (mr.state !== "opened") return send(res, 405, { message: "405 Method Not Allowed" });
      if (state.bare) {
        const made = squashInBare(state.bare, iid, mr.source_branch, mr.target_branch);
        mr.sha = made.sha;
        mr.squash_commit_sha = made.squash;
      } else if (body?.sha) {
        mr.sha = body.sha;
      }
      mr.state = "merged";
      save(state);
      return send(res, 200, mr);
    }
    if (req.method === "GET" && rest[2] === "notes" && rest.length === 3) {
      return sendPage(res, state.notes?.[iid] ?? [], query, state);
    }
    if (req.method === "GET" && rest[2] === "discussions" && rest.length === 3) {
      return sendPage(res, state.discussions?.[iid] ?? [], query, state);
    }
    if (req.method === "PUT" && rest.length === 2) {
      const b = body ?? {};
      if (b.description !== undefined) mr.description = b.description;
      if (b.target_branch !== undefined) mr.target_branch = b.target_branch;
      if (b.title !== undefined) {
        mr.title = b.title;
        mr.draft = DRAFT_MARKER.test(b.title);
      }
      if (b.add_labels !== undefined) {
        const labels = mr.labels ?? [];
        for (const l of String(b.add_labels).split(",").filter(Boolean)) {
          if (!labels.includes(l)) labels.push(l);
        }
        mr.labels = labels;
      }
      save(state);
      return send(res, 200, mr);
    }
    if (req.method === "POST" && rest[2] === "notes" && rest.length === 3) {
      const n = {
        id: Date.now(),
        body: body?.body ?? "",
        author: { id: state.user?.id ?? 1, username: "hitl" },
        created_at: new Date().toISOString(),
        system: false,
        resolvable: false,
      };
      const discussions = { ...(state.discussions ?? {}) };
      discussions[iid] = [...(discussions[iid] ?? []), { id: `n${n.id}`, notes: [n] }];
      save({ ...state, discussions });
      return send(res, 201, n);
    }
  }
  return send(res, 404, { error: "404 Not Found" });
}

const server = createServer((req, res) => {
  let bodyText = "";
  req.setEncoding("utf8");
  req.on("data", (chunk) => (bodyText += chunk));
  req.on("end", () => {
    try {
      handle(req, res, bodyText);
    } catch (e) {
      send(res, 500, { message: `fake gitlab: ${e.message}` });
    }
  });
});

server.listen(0, "127.0.0.1", () => {
  process.stdout.write(`${JSON.stringify({ port: server.address().port })}\n`);
});
