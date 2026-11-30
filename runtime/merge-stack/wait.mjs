// /hitl:merge-stack — `wait`: poll one MR's pipeline for one SHA until it settles, or until its
// window ends. The command runs it in the background, so hours of polling never fill the
// session, and the window (9 minutes by default) always ends before the tool's timeout. It never
// judges: whatever it returns, the command calls `next`, which decides what it means (including
// every timeout).

const SETTLED_RED = new Set(["failed", "canceled", "skipped"]);

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * `createAt` (ms): when `next` creates a pipeline for a rebased head that has none or a skipped
 * one. Until then a skipped pipeline is still waited on; from then, none or a skipped one comes
 * back, so `next` creates it.
 * @param {{ intervalMs?: number; windowMs?: number; now?: () => number;
 *   sleep?: (ms: number) => Promise<void>; createAt?: number }} [options]
 * @returns {Promise<{ status: "success" | "red" | "still-running"; pipelineId: number | null }>}
 */
export async function waitForPipeline(gitlab, iid, sha, options = {}) {
  const { intervalMs = 30_000, windowMs = 540_000, now = Date.now, sleep = defaultSleep } = options;
  const { createAt } = options;
  const start = now();
  for (;;) {
    // Newest first: the first one for `sha` is its latest pipeline.
    const pipeline = (await gitlab.listMrPipelines(iid)).find((p) => p.sha === sha);
    const pipelineId = pipeline?.id ?? null;
    const beforeCreate = createAt !== undefined && now() < createAt;
    if (pipeline?.status === "success") return { status: "success", pipelineId };
    if (SETTLED_RED.has(pipeline?.status) && !(pipeline.status === "skipped" && beforeCreate)) {
      return { status: "red", pipelineId };
    }
    if (createAt !== undefined && !beforeCreate && !pipeline) {
      return { status: "still-running", pipelineId };
    }
    if (now() - start + intervalMs > windowMs) return { status: "still-running", pipelineId };
    await sleep(intervalMs);
  }
}

/** The CLI's step for a wait's outcome. */
export function waitStep(iid, sha, { status, pipelineId }) {
  const on = `on !${iid} (${sha.slice(0, 8)})`;
  const message =
    status === "still-running"
      ? `Still running ${on}; run next.`
      : `Pipeline ${pipelineId} ${on} ${status === "success" ? "is green" : "did not pass"}; run next.`;
  return { kind: "pipeline", status, message };
}
