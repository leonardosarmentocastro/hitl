// scripts/__tests__/merge-stack/wait.test.ts — polling one MR's pipeline for one SHA, within a
// window that always ends before the tool's timeout.
import { beforeEach, describe, expect, it } from "vitest";
import { waitForPipeline, waitStep } from "../../../runtime/merge-stack/wait.mjs";
import { type FakeClient, fakeClient } from "../helpers/merge-stack/fakeClient";
import { threeSliceMrs } from "../helpers/merge-stack/threeSliceStack";

const SHA = "abc123def456";
const MINUTE = 60_000;
const START = Date.parse("2026-11-29T10:00:00Z");

let gitlab: FakeClient;
let clock: number;
let sleeps: number;

beforeEach(() => {
  gitlab = fakeClient({ mrs: threeSliceMrs() });
  clock = START;
  sleeps = 0;
});

/** A fake clock; `onSleep(n)` runs before the n-th sleep returns. */
const options = (onSleep: (n: number) => void = () => {}) => ({
  now: () => clock,
  sleep: async (ms: number) => {
    clock += ms;
    sleeps += 1;
    onSleep(sleeps);
  },
});

describe("waitForPipeline", () => {
  it("success after running", async () => {
    gitlab.setPipeline(12, SHA, "running");
    const res = await waitForPipeline(
      gitlab,
      12,
      SHA,
      options((n) => {
        if (n === 2) gitlab.setPipeline(12, SHA, "success");
      }),
    );
    expect(res.status).toBe("success");
    expect(typeof res.pipelineId).toBe("number");
    expect(sleeps).toBe(2);
  });

  for (const status of ["failed", "canceled", "skipped"])
    it(`red on ${status}`, async () => {
      const id = gitlab.setPipeline(12, SHA, status);
      expect(await waitForPipeline(gitlab, 12, SHA, options())).toEqual({
        status: "red",
        pipelineId: id,
      });
    });

  it("a missing pipeline keeps waiting, then success", async () => {
    gitlab.setPipeline(12, "another-sha", "success");
    let id = 0;
    const res = await waitForPipeline(
      gitlab,
      12,
      SHA,
      options((n) => {
        if (n === 3) id = gitlab.setPipeline(12, SHA, "success");
      }),
    );
    expect(res).toEqual({ status: "success", pipelineId: id });
    expect(sleeps).toBe(3);
  });

  it("wait returns still-running after its window", async () => {
    const id = gitlab.setPipeline(12, SHA, "running");
    const res = await waitForPipeline(gitlab, 12, SHA, options());
    expect(res).toEqual({ status: "still-running", pipelineId: id });
    // 30 s polls, and back before 9 minutes: never outlives the tool.
    expect(clock - START).toBeLessThanOrEqual(9 * MINUTE);
    expect(clock - START).toBeGreaterThanOrEqual(8 * MINUTE);
  });

  it("with no pipeline, still-running too: only next judges timeouts", async () => {
    const res = await waitForPipeline(gitlab, 12, SHA, { ...options(), windowMs: 2 * MINUTE });
    expect(res).toEqual({ status: "still-running", pipelineId: null });
    expect(clock - START).toBeLessThanOrEqual(2 * MINUTE);
  });
});

describe("waitForPipeline with createAt", () => {
  it("a skipped pipeline keeps waiting until createAt, then is red", async () => {
    const id = gitlab.setPipeline(12, SHA, "skipped");
    const res = await waitForPipeline(gitlab, 12, SHA, {
      ...options(),
      createAt: START + 2 * MINUTE,
    });
    expect(res).toEqual({ status: "red", pipelineId: id });
    expect(clock - START).toBeGreaterThanOrEqual(2 * MINUTE);
    expect(clock - START).toBeLessThan(3 * MINUTE);
  });

  it("no pipeline comes back at createAt, not at the end of the window", async () => {
    const res = await waitForPipeline(gitlab, 12, SHA, {
      ...options(),
      createAt: START + 2 * MINUTE,
    });
    expect(res).toEqual({ status: "still-running", pipelineId: null });
    expect(clock - START).toBeLessThan(3 * MINUTE);
  });

  it("a pipeline that starts before createAt is waited on as usual", async () => {
    gitlab.setPipeline(12, SHA, "skipped");
    let id = 0;
    const res = await waitForPipeline(gitlab, 12, SHA, {
      ...options((n) => {
        if (n === 1) id = gitlab.setPipeline(12, SHA, "running");
        if (n === 6) gitlab.setPipeline(12, SHA, "success");
      }),
      createAt: START + 2 * MINUTE,
    });
    expect(res.status).toBe("success");
    expect(id).toBeGreaterThan(0);
  });
});

describe("waitStep", () => {
  it("still-running says to run next", () => {
    expect(waitStep(12, SHA, { status: "still-running", pipelineId: 7 })).toEqual({
      kind: "pipeline",
      status: "still-running",
      message: "Still running on !12 (abc123de); run next.",
    });
  });

  it("names the pipeline when it settled", () => {
    expect(waitStep(12, SHA, { status: "success", pipelineId: 7 }).message).toBe(
      "Pipeline 7 on !12 (abc123de) is green; run next.",
    );
    expect(waitStep(12, SHA, { status: "red", pipelineId: 7 }).message).toBe(
      "Pipeline 7 on !12 (abc123de) did not pass; run next.",
    );
  });
});
