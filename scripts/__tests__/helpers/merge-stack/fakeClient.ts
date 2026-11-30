// scripts/__tests__/helpers/merge-stack/fakeClient.ts — an in-process fake of the merge-stack
// GitLab client (runtime/merge-stack/gitlab.mjs), for the logic modules' tests. MRs are seeded
// in GitLab's REST shape plus `approved`; every call is recorded. Later slices add methods.
//
// Given a `bare` git repository (the tests' origin), it behaves like GitLab over it: an open MR's
// `sha` is its source branch's live head, and a merge writes a squash commit onto the target
// branch and keeps the source head as `refs/merge-requests/<iid>/head`. By default GitLab keeps
// the merged branch and the next MR's target, as it does without "delete source branch";
// `deleteSourceOnMerge` deletes the branch and retargets the MRs that targeted it. Behaviours not
// seen in a real response are marked ASSUMPTION.
import { execFileSync } from "node:child_process";
import { IDENTITY } from "./gitFixture";

export type FakeMr = {
  iid: number;
  source_branch: string;
  target_branch: string;
  state: "opened" | "merged" | "closed" | "locked";
  draft?: boolean;
  title?: string;
  sha?: string;
  web_url?: string;
  description?: string;
  approved?: boolean;
  merge_status?: string;
  detailed_merge_status?: string;
  squash_commit_sha?: string;
  merge_commit_sha?: string;
};

export type FakePipeline = { id: number; sha: string; status: string; created_at: string };

export type FakeWorld = {
  mrs: FakeMr[];
  squashOption?: string;
  protectedBranches?: { name: string; allowForcePush: boolean }[];
  /** null: the token cannot read the setting (GitLab's 403). */
  projectApprovals?: { resetOnPush: boolean } | null;
  notes?: Record<number, { id: number; body: string; authorId?: number | null }[]>;
  /** The token's own user id (GET /user); default 1. Notes the client creates are its. */
  userId?: number;
  bare?: string;
  /** Oldest first; listMrPipelines answers newest first, as GitLab does. */
  pipelines?: Record<number, FakePipeline[]>;
  deleteSourceOnMerge?: boolean;
  /** createPipeline answers this instead of creating one (GitLab's 400 body: `message`). */
  createPipelineAnswer?: { status: number; message: unknown };
  /** The status a created pipeline gets; default "created". */
  createdStatus?: string;
  /** A pipeline's jobs, by pipeline id; unset, see `getPipelineJobs`. */
  jobs?: Record<number, FakeJob[]>;
  /** A job's trace, by job id. */
  traces?: Record<number, string>;
};

export type FakeJob = { id: number; name: string; status: string; allow_failure: boolean };

export type Call = { method: string; args: unknown[] };

function gitIn(bare: string, args: string[], input?: string): string {
  return execFileSync("git", ["-C", bare, ...args], {
    encoding: "utf8",
    input,
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    env: { ...process.env, ...IDENTITY },
  }).trim();
}

const branchHead = (bare: string, branch: string) => {
  try {
    return gitIn(bare, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`]);
  } catch {
    return null;
  }
};

const isAncestor = (bare: string, ancestor: string, ref: string) => {
  try {
    gitIn(bare, ["merge-base", "--is-ancestor", ancestor, ref]);
    return true;
  } catch {
    return false;
  }
};

/**
 * The squash commit (the source's tree, merged with the target's when the target moved past the
 * source's base, less `drop`'s change) and the merge commit, written onto the target branch.
 */
function mergeInBare(bare: string, source: string, target: string, drop?: string) {
  const sourceHead = branchHead(bare, source) as string;
  const targetHead = branchHead(bare, target) as string;
  let tree = gitIn(bare, ["rev-parse", `${sourceHead}^{tree}`]);
  if (!isAncestor(bare, targetHead, sourceHead)) {
    tree = gitIn(bare, ["merge-tree", "--write-tree", targetHead, sourceHead]).split("\n")[0];
  }
  if (drop) {
    // `drop` is a top-level path: rebuild the tree with the target's entry.
    const keep = gitIn(bare, ["ls-tree", tree])
      .split("\n")
      .filter((entry) => entry && entry.split("\t")[1] !== drop);
    const theirs = gitIn(bare, ["ls-tree", targetHead, "--", drop]);
    const entries = theirs ? [...keep, theirs] : keep;
    tree = gitIn(bare, ["mktree"], `${entries.join("\n")}\n`);
  }
  const squash = gitIn(bare, ["commit-tree", tree, "-p", targetHead, "-m", `squash ${source}`]);
  const merge = gitIn(bare, [
    "commit-tree",
    tree,
    "-p",
    targetHead,
    "-p",
    squash,
    "-m",
    `Merge ${source} into ${target}`,
  ]);
  gitIn(bare, ["update-ref", `refs/heads/${target}`, merge, targetHead]);
  return { squash, merge };
}

/** GitLab's draft rule (runtime/pr/gitlab.mjs `GITLAB_DRAFT`). */
const DRAFT = /^(?:\[draft\]|\(draft\)|draft:|draft - |draft$)/i;

type MergeAnswer = { status: number; json: unknown };

export function fakeClient(world: FakeWorld) {
  const calls: Call[] = [];
  const hooks = new Map<string, () => void>(); // method -> run once, before it answers
  const log = (method: string, ...args: unknown[]) => {
    calls.push({ method, args });
    const hook = hooks.get(method);
    hooks.delete(method);
    hook?.();
  };
  const scripted = new Map<number, MergeAnswer[]>(); // iid -> answers before a real merge
  const drops = new Map<number, string>();
  const onMerged = new Map<number, () => void>();
  const lags = new Map<number, { sha: string; reads: number }>();
  const statuses = new Map<number, { status: string; reads: number }>();
  let nextId = 1;

  /** The MR as GitLab shows it: an open MR's sha is its branch's head. */
  const view = (mr: FakeMr) => {
    const shown: Record<string, unknown> = {
      draft: false,
      sha: `sha-${mr.iid}`,
      web_url: `https://gitlab.example/g/r/-/merge_requests/${mr.iid}`,
      description: "",
      ...mr,
    };
    delete shown.approved;
    if (mr.state !== "opened") return shown;
    const set = statuses.get(mr.iid);
    shown.merge_status = set && set.reads > 0 ? set.status : (mr.merge_status ?? "can_be_merged");
    shown.detailed_merge_status =
      set && set.reads > 0
        ? set.status
        : (mr.detailed_merge_status ?? ((mr.approved ?? true) ? "mergeable" : "not_approved"));
    if (!world.bare) return shown;
    const lag = lags.get(mr.iid);
    if (lag && lag.reads > 0) return { ...shown, sha: lag.sha };
    return { ...shown, sha: branchHead(world.bare, mr.source_branch) ?? shown.sha };
  };

  function merge(mr: FakeMr, sha: string): MergeAnswer {
    const queued = scripted.get(mr.iid);
    if (queued && queued.length > 0) return queued.shift() as MergeAnswer;
    const current = view(mr);
    if (mr.state !== "opened" || current.detailed_merge_status !== "mergeable") {
      return { status: 405, json: { message: "405 Method Not Allowed" } };
    }
    if (sha && sha !== current.sha) {
      return { status: 409, json: { message: "SHA does not match HEAD of source branch" } };
    }
    if (world.bare) {
      gitIn(world.bare, ["update-ref", `refs/merge-requests/${mr.iid}/head`, String(current.sha)]);
      const made = mergeInBare(world.bare, mr.source_branch, mr.target_branch, drops.get(mr.iid));
      mr.squash_commit_sha = made.squash;
      mr.merge_commit_sha = made.merge;
      if (world.deleteSourceOnMerge) {
        gitIn(world.bare, ["update-ref", "-d", `refs/heads/${mr.source_branch}`]);
        for (const other of world.mrs) {
          if (other.state === "opened" && other.target_branch === mr.source_branch) {
            other.target_branch = mr.target_branch;
          }
        }
      }
    }
    mr.sha = String(current.sha);
    mr.state = "merged";
    onMerged.get(mr.iid)?.();
    return { status: 200, json: view(mr) };
  }
  const find = (iid: number) => {
    const mr = world.mrs.find((m) => m.iid === iid);
    if (!mr) throw new Error(`fake gitlab: no MR !${iid}`);
    return mr;
  };
  let nextNote = 1000;
  return {
    calls,
    /** `allowMissing`: an MR that does not exist is null (GitLab's 404), not a failure. */
    async getMr(iid: number, { allowMissing = false }: { allowMissing?: boolean } = {}) {
      log("getMr", iid);
      if (allowMissing && !world.mrs.some((m) => m.iid === iid)) return null;
      const shown = view(find(iid));
      const lag = lags.get(iid);
      if (lag) lag.reads--;
      const set = statuses.get(iid);
      if (set) set.reads--;
      return shown;
    },
    async getApprovals(iid: number) {
      log("getApprovals", iid);
      return { approved: find(iid).approved ?? true };
    },
    async listMrs({ sourceBranch, state }: { sourceBranch: string; state: string }) {
      log("listMrs", { sourceBranch, state });
      return world.mrs
        .filter((m) => m.source_branch === sourceBranch && (state === "all" || m.state === state))
        .map((m) => view(m));
    },
    async getProject() {
      log("getProject");
      return { squashOption: world.squashOption ?? "default_off" };
    },
    async listProtectedBranches() {
      log("listProtectedBranches");
      return world.protectedBranches ?? [{ name: "main", allowForcePush: false }];
    },
    async getProjectApprovals() {
      log("getProjectApprovals");
      return world.projectApprovals === undefined ? { resetOnPush: false } : world.projectApprovals;
    },
    async getUser() {
      log("getUser");
      return { id: world.userId ?? 1 };
    },
    async listNotes(iid: number) {
      log("listNotes", iid);
      return (world.notes?.[iid] ?? []).map((n) => ({
        id: n.id,
        body: n.body,
        authorId: n.authorId === undefined ? (world.userId ?? 1) : n.authorId,
      }));
    },
    async createNote(iid: number, body: string) {
      log("createNote", iid, body);
      const id = nextNote++;
      world.notes = { ...(world.notes ?? {}) };
      world.notes[iid] = [...(world.notes[iid] ?? []), { id, body, authorId: world.userId ?? 1 }];
      return { id };
    },
    async updateNote(iid: number, id: number, body: string) {
      log("updateNote", iid, id, body);
      const note = (world.notes?.[iid] ?? []).find((n) => n.id === id);
      if (!note) throw new Error(`fake gitlab: no note ${id} on !${iid}`);
      note.body = body;
    },
    async merge(iid: number, { sha, squash }: { sha: string; squash: boolean }) {
      log("merge", iid, { sha, squash });
      return merge(find(iid), sha);
    },
    async retarget(iid: number, base: string) {
      log("retarget", iid, base);
      find(iid).target_branch = base;
    },
    /** Out of Draft: the title without GitLab's draft prefix (as the real client PUTs it). */
    async markReady(iid: number) {
      log("markReady", iid);
      const mr = find(iid);
      let title = mr.title ?? "";
      while (DRAFT.test(title)) title = title.replace(DRAFT, "").trimStart();
      mr.title = title;
      mr.draft = false;
    },
    async listMrPipelines(iid: number) {
      log("listMrPipelines", iid);
      return [...(world.pipelines?.[iid] ?? [])].reverse().map((p) => ({ ...p }));
    },

    /**
     * A branch pipeline for `ref` on its head. ASSUMPTION (not seen in a real response): it is
     * listed first among the pipelines of every open MR whose source branch is `ref`.
     */
    async createPipeline(ref: string) {
      log("createPipeline", ref);
      const answer = world.createPipelineAnswer;
      if (answer) return { status: answer.status, json: { message: answer.message } };
      const sha = (world.bare && branchHead(world.bare, ref)) || `sha-${ref}`;
      const status = world.createdStatus ?? "created";
      const created = { id: nextId++, sha, status, created_at: new Date().toISOString() };
      world.pipelines = { ...(world.pipelines ?? {}) };
      for (const mr of world.mrs) {
        if (mr.state === "opened" && mr.source_branch === ref) {
          world.pipelines[mr.iid] = [...(world.pipelines[mr.iid] ?? []), { ...created }];
        }
      }
      return { status: 201, json: { ...created, ref } };
    },

    /**
     * A pipeline's jobs. ASSUMPTION (not seen in a real response): unset, a failed pipeline has
     * one failed job `test` (id: the pipeline's id times 100), any other one job `test` with the
     * pipeline's status.
     */
    async getPipelineJobs(id: number) {
      log("getPipelineJobs", id);
      if (world.jobs?.[id]) return world.jobs[id].map((j) => ({ ...j }));
      const pipeline = Object.values(world.pipelines ?? {})
        .flat()
        .find((p) => p.id === id);
      if (!pipeline) throw new Error(`fake gitlab: no pipeline ${id}`);
      return [{ id: id * 100, name: "test", status: pipeline.status, allow_failure: false }];
    },
    async getJobLog(jobId: number) {
      log("getJobLog", jobId);
      const trace = world.traces?.[jobId];
      if (trace === undefined) throw new Error(`fake gitlab: no trace for job ${jobId}`);
      return trace;
    },

    // Test controls, not part of the client.
    /** Set pipeline `id`'s jobs. */
    setJobs(id: number, jobs: FakeJob[]) {
      world.jobs = { ...(world.jobs ?? {}), [id]: jobs };
    },
    /** A newer pipeline for `sha` on `iid`; returns its id. */
    setPipeline(
      iid: number,
      sha: string,
      status: string,
      { createdAt }: { createdAt?: string } = {},
    ) {
      const id = nextId++;
      world.pipelines = { ...(world.pipelines ?? {}) };
      world.pipelines[iid] = [
        ...(world.pipelines[iid] ?? []),
        { id, sha, status, created_at: createdAt ?? new Date().toISOString() },
      ];
      return id;
    },
    /** The next merges of `iid` answer these, one per call (ASSUMPTION: GitLab's bodies). */
    scriptMerge(iid: number, answers: { status: number; message: string }[]) {
      scripted.set(
        iid,
        answers.map(({ status, message }) => ({ status, json: { message } })),
      );
    },
    /** Make `iid`'s merge leave out the source's change to `path`. */
    dropOnMerge(iid: number, path: string) {
      drops.set(iid, path);
    },
    /** Run `callback` right after `iid` merges. */
    onMerge(iid: number, callback: () => void) {
      onMerged.set(iid, callback);
    },
    /** Run `callback` once, before the next call of `method` answers. */
    onCall(method: string, callback: () => void) {
      hooks.set(method, callback);
    },
    /** The next `reads` reads of `iid` show `sha`: GitLab updates a head a moment after a push. */
    lagSha(iid: number, sha: string, reads: number) {
      lags.set(iid, { sha, reads });
    },
    /** The next `reads` reads of `iid` show `status` as its merge_status and detailed one. */
    mergeStatus(iid: number, status: string, reads = Number.POSITIVE_INFINITY) {
      statuses.set(iid, { status, reads });
    },
    /** A note on `iid` written by another user, `authorId`; returns its id. */
    noteBy(iid: number, body: string, authorId: number) {
      const id = nextNote++;
      world.notes = { ...(world.notes ?? {}) };
      world.notes[iid] = [...(world.notes[iid] ?? []), { id, body, authorId }];
      return id;
    },
    setApproved(iid: number, approved: boolean) {
      find(iid).approved = approved;
    },
  };
}

export type FakeClient = ReturnType<typeof fakeClient>;
