// scripts/__tests__/helpers/merge-stack/fakeClient.ts — an in-process fake of the merge-stack
// GitLab client (runtime/merge-stack/gitlab.mjs), for the logic modules' tests. MRs are seeded
// in GitLab's REST shape plus `approved`; every call is recorded. Later slices add methods.

export type FakeMr = {
  iid: number;
  source_branch: string;
  target_branch: string;
  state: "opened" | "merged" | "closed" | "locked";
  draft?: boolean;
  sha?: string;
  web_url?: string;
  description?: string;
  approved?: boolean;
};

export type FakeWorld = {
  mrs: FakeMr[];
  squashOption?: string;
  protectedBranches?: { name: string; allowForcePush: boolean }[];
  /** null: the token cannot read the setting (GitLab's 403). */
  projectApprovals?: { resetOnPush: boolean } | null;
  notes?: Record<number, { id: number; body: string }[]>;
};

export type Call = { method: string; args: unknown[] };

export function fakeClient(world: FakeWorld) {
  const calls: Call[] = [];
  const log = (method: string, ...args: unknown[]) => calls.push({ method, args });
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
      const { approved: _approved, ...raw } = find(iid);
      return {
        draft: false,
        sha: `sha-${iid}`,
        web_url: `https://gitlab.example/g/r/-/merge_requests/${iid}`,
        description: "",
        ...raw,
      };
    },
    async getApprovals(iid: number) {
      log("getApprovals", iid);
      return { approved: find(iid).approved ?? true };
    },
    async listMrs({ sourceBranch, state }: { sourceBranch: string; state: string }) {
      log("listMrs", { sourceBranch, state });
      return world.mrs
        .filter((m) => m.source_branch === sourceBranch && (state === "all" || m.state === state))
        .map((m) => ({ draft: false, sha: `sha-${m.iid}`, ...m }));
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
    async listNotes(iid: number) {
      log("listNotes", iid);
      return world.notes?.[iid] ?? [];
    },
    async createNote(iid: number, body: string) {
      log("createNote", iid, body);
      const id = nextNote++;
      world.notes = { ...(world.notes ?? {}) };
      world.notes[iid] = [...(world.notes[iid] ?? []), { id, body }];
      return { id };
    },
    async updateNote(iid: number, id: number, body: string) {
      log("updateNote", iid, id, body);
      const note = (world.notes?.[iid] ?? []).find((n) => n.id === id);
      if (!note) throw new Error(`fake gitlab: no note ${id} on !${iid}`);
      note.body = body;
    },
  };
}
