// /hitl:merge-stack — the GitLab calls the command makes, for one project, and the target it
// runs on. Built on the PR shim's own request helper (`api`, `paged`): the token goes only in
// the PRIVATE-TOKEN header, only to the API base the host rule resolved, and is never printed.
// A GitLab failure exits 2 with a message on stderr (the helper's behaviour).
import { api, paged } from "../pr/gitlab.mjs";
import { problemMessage, resolveHost } from "../pr/host.mjs";

// GitLab's own draft rule, copied from runtime/pr/gitlab.mjs (`GITLAB_DRAFT`): only these
// leading markers (or a title that is exactly "Draft") make an MR a draft.
const GITLAB_DRAFT = /^(?:\[draft\]|\(draft\)|draft:|draft - |draft$)/i;

/** `title` without GitLab's draft prefix, repeated markers included. */
export function readyTitle(title) {
  let out = title;
  while (GITLAB_DRAFT.test(out)) out = out.replace(GITLAB_DRAFT, "").trimStart();
  return out;
}

// An MR page or one of its tabs (`/diffs`, `/commits`, `/pipelines`), as copied from a browser.
const MR_PATH = /^\/(.+?)\/-\/merge_requests\/(\d+)(?:\/[a-z_]+)?\/?$/;

/**
 * The umbrella the command runs on: `!N` (the project is origin's) or an MR URL of origin's
 * project. `{ apiBase, project, webBase, iid }`, or `{ error }` before any request.
 */
export function parseTarget(arg, originUrl, env) {
  const resolved = resolveHost(originUrl, env);
  if (resolved.host !== "gitlab") {
    const named = problemMessage(resolved.problem);
    return {
      error:
        named ??
        "the origin remote is not gitlab.com and does not match GITLAB_URL. For a self-hosted " +
          "GitLab, set GITLAB_URL to its address.",
    };
  }
  const { apiBase, project } = resolved;
  const webBase = `${apiBase}/${decodeURIComponent(project)}`;
  const target = (iid) => ({ apiBase, project, webBase, iid });

  const bang = /^!(\d+)$/.exec(arg ?? "");
  if (bang) return target(Number(bang[1]));

  let url;
  try {
    url = new URL(arg);
  } catch {
    return { error: `not an MR: ${arg} (give !N or the MR's URL)` };
  }
  const base = new URL(apiBase);
  const basePath = base.pathname.replace(/\/+$/, "");
  if (url.host.toLowerCase() !== base.host.toLowerCase() || !url.pathname.startsWith(basePath)) {
    return { error: `${arg} is not on ${apiBase}, the GitLab of the origin remote` };
  }
  const m = MR_PATH.exec(url.pathname.slice(basePath.length));
  if (!m) return { error: `not an MR URL: ${arg}` };
  if (encodeURIComponent(m[1]) !== project) {
    return {
      error: `${arg} is in project ${m[1]}, not ${decodeURIComponent(project)}, the origin remote's`,
    };
  }
  return target(Number(m[2]));
}

/**
 * A GET whose body is plain text (a job's trace), under the same rules as the shim's `api`: the
 * token only in PRIVATE-TOKEN, only to `apiBase`, no redirect followed; any other answer than 2xx
 * exits 2 with a message on stderr.
 */
async function getText(ctx, path) {
  const fail = (message) => {
    process.stderr.write(`merge-stack: ${message}\n`);
    process.exit(2);
  };
  let res;
  try {
    res = await fetch(new URL(`${ctx.apiBase}/api/v4/projects/${ctx.project}${path}`), {
      headers: { "PRIVATE-TOKEN": ctx.token },
      redirect: "manual",
    });
  } catch (e) {
    fail(`could not reach GitLab at ${ctx.apiBase}: ${e.cause?.message ?? e.message}`);
  }
  const text = await res.text();
  if (res.status < 200 || res.status >= 300) {
    fail(`GitLab ${res.status} on ${path}: ${text.split("\n")[0].slice(0, 200)}`);
  }
  return text;
}

/** The client every merge-stack module is handed; tests inject a fake with the same shape. */
export function createGitlab({ apiBase, project, token }) {
  const ctx = { apiBase, project, token };
  const mr = (iid) => `/merge_requests/${iid}`;
  return {
    // `allowMissing`: an MR that does not exist (404) is null instead of a GitLab failure.
    getMr: async (iid, { allowMissing = false } = {}) => {
      const { status, json } = await api(ctx, "GET", mr(iid), { allow: allowMissing ? [404] : [] });
      return status === 404 ? null : json;
    },
    getApprovals: async (iid) => {
      const { json } = await api(ctx, "GET", `${mr(iid)}/approvals`);
      return { approved: Boolean(json?.approved) };
    },
    listMrs: ({ sourceBranch, state }) =>
      paged(ctx, "/merge_requests", { source_branch: sourceBranch, state }),
    getProject: async () => {
      const { json } = await api(ctx, "GET", "");
      return { squashOption: json?.squash_option };
    },
    listProtectedBranches: async () =>
      (await paged(ctx, "/protected_branches", {})).map((b) => ({
        name: b.name,
        allowForcePush: Boolean(b.allow_force_push),
      })),
    // 403: the token cannot read it; 404: the tier has no such API (GitLab Free). Unverified.
    getProjectApprovals: async () => {
      const { status, json } = await api(ctx, "GET", "/approvals", { allow: [403, 404] });
      if (status === 403 || status === 404) return null;
      return { resetOnPush: Boolean(json?.reset_approvals_on_push) };
    },
    // Merges pass the head (`sha`) and squash. A refusal comes back as its status and GitLab's
    // body, for the caller to judge; any other failure exits 2.
    merge: async (iid, { sha, squash = true }) => {
      const { status, json } = await api(ctx, "PUT", `${mr(iid)}/merge`, {
        body: { sha, squash },
        allow: [405, 406, 409, 422],
      });
      return { status, json };
    },
    retarget: async (iid, base) => {
      await api(ctx, "PUT", mr(iid), { body: { target_branch: base } });
    },
    // Out of Draft: the current title with GitLab's draft prefix removed.
    markReady: async (iid) => {
      const { json } = await api(ctx, "GET", mr(iid));
      await api(ctx, "PUT", mr(iid), { body: { title: readyTitle(json?.title ?? "") } });
    },
    listMrPipelines: async (iid) =>
      (await paged(ctx, `${mr(iid)}/pipelines`, {})).map(({ id, sha, status, created_at }) => ({
        id,
        sha,
        status,
        created_at,
      })),
    getPipelineJobs: async (id) =>
      (await paged(ctx, `/pipelines/${id}/jobs`, {})).map(
        ({ id: jobId, name, status, allow_failure }) => ({
          id: jobId,
          name,
          status,
          allow_failure: Boolean(allow_failure),
        }),
      ),
    // A job's log (its trace), as plain text.
    getJobLog: (jobId) => getText(ctx, `/jobs/${jobId}/trace`),
    // A branch pipeline for `ref` (`[skip ci]` does not apply to it). GitLab's 400 (no jobs for
    // it, an unknown ref) comes back as its status and body, for the caller to name.
    createPipeline: async (ref) => {
      const { status, json } = await api(ctx, "POST", "/pipeline", {
        query: { ref },
        allow: [400],
      });
      return { status, json };
    },
    // The token's own user. `api` is project-scoped; `/projects/../user` is `/api/v4/user`.
    getUser: async () => {
      const { json } = await api({ ...ctx, project: ".." }, "GET", "/user");
      return { id: json?.id ?? null };
    },
    listNotes: async (iid) =>
      (await paged(ctx, `${mr(iid)}/notes`, {})).map(({ id, body, author }) => ({
        id,
        body,
        authorId: author?.id ?? null,
      })),
    createNote: async (iid, body) => {
      const { json } = await api(ctx, "POST", `${mr(iid)}/notes`, { body: { body } });
      return { id: json.id };
    },
    updateNote: async (iid, id, body) => {
      await api(ctx, "PUT", `${mr(iid)}/notes/${id}`, { body: { body } });
    },
  };
}
