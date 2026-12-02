import { execCommand } from "@getpaseo/plugin/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { planRpc } from "../../shared/sandbox";
import { planFingerprint } from "../fingerprint";
import { type PlanInput, type PlanOutput, PLAN_TIMEOUT_MS, runPlan } from "../plan";
import type { RunCommand } from "../run-command";
import { createRepo, GIT_TEST_ENV, removeTempDirs, type TestRepo, tempDir } from "./git-repo";

const PLAN_OUTPUT =
  "ENVIRONMENT\n  …\n\n2 to add · 0 to change · 0 to destroy · 1 needs approval\n";

type FakeSbx = (args: string[], options: { timeout: number; cwd?: string }) => Promise<string>;

/** Passes git on to the real `execCommand` and hands sbx to `sbx`. */
function withSbx(sbx: FakeSbx) {
  const fake = vi.fn<FakeSbx>(sbx);
  const run: RunCommand = async (command, args, options) =>
    command === "sbx"
      ? { stdout: await fake(args, options), stderr: "" }
      : execCommand(command, args, options);
  return { run, sbx: fake };
}

const succeeding = () => withSbx(() => Promise.resolve(PLAN_OUTPUT));

function failure(fields: Record<string, unknown>): Error {
  return Object.assign(new Error("Command failed: sbx env plan"), fields);
}

function inputFor(repo: TestRepo, branch = "main"): PlanInput {
  return { mainCheckout: repo.path, branch, sandboxName: "repo-main-k3f9" };
}

async function plan(input: PlanInput, run: RunCommand): Promise<PlanOutput> {
  const result = await runPlan(input, run);
  // Every result must satisfy the RPC contract.
  expect(() => planRpc.output.parse(result)).not.toThrow();
  return result;
}

beforeEach(() => {
  for (const [key, value] of Object.entries(GIT_TEST_ENV)) {
    vi.stubEnv(key, value);
  }
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  removeTempDirs();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("runPlan: success", () => {
  it("returns the output of sbx env plan", async () => {
    const repo = createRepo();
    const { run } = succeeding();

    expect(await plan(inputFor(repo), run)).toEqual({
      status: "ok",
      output: PLAN_OUTPUT,
      fingerprint: planFingerprint(PLAN_OUTPUT),
    });
  });

  it("runs sbx env plan in the main checkout, without prompts and with the sandbox name", async () => {
    const repo = createRepo();
    const { run, sbx } = succeeding();

    await plan(inputFor(repo), run);

    // No PATH argument: an explicit PATH would skip the user defaults in ~/.sbxenv.yaml.
    expect(sbx).toHaveBeenCalledExactlyOnceWith(
      ["env", "plan", "--clone", "--no-input", "--name", "repo-main-k3f9"],
      { cwd: repo.path, timeout: PLAN_TIMEOUT_MS },
    );
    expect(PLAN_TIMEOUT_MS).toBe(60_000);
  });
});

describe("runPlan: sbx fails", () => {
  it("shows sbx's message without the try line", async () => {
    const repo = createRepo();
    const { run } = withSbx(() =>
      Promise.reject(
        failure({
          code: 1,
          stderr:
            "error: --clone requires a workspace to clone from; set 'workspace:' in sbxenv.yaml\ntry: sbx env plan --help\n",
        }),
      ),
    );

    expect(await plan(inputFor(repo), run)).toEqual({
      status: "failed",
      message: "error: --clone requires a workspace to clone from; set 'workspace:' in sbxenv.yaml",
    });
  });

  it("keeps every line of sbx's message except try lines", async () => {
    const repo = createRepo();
    const { run } = withSbx(() =>
      Promise.reject(failure({ code: 1, stderr: "error: first\n  detail\n\ntry: this\n" })),
    );

    expect(await plan(inputFor(repo), run)).toEqual({
      status: "failed",
      message: "error: first\n  detail",
    });
  });

  it("describes the exit when sbx says nothing", async () => {
    const repo = createRepo();
    const { run } = withSbx(() => Promise.reject(failure({ code: 2, stderr: "try: x\n" })));

    expect(await plan(inputFor(repo), run)).toEqual({
      status: "failed",
      message: "sbx failed with exit code 2: Command failed: sbx env plan",
    });
  });

  it("says so when sbx is missing", async () => {
    const repo = createRepo();
    const { run } = withSbx(() => Promise.reject(failure({ code: "ENOENT" })));

    expect(await plan(inputFor(repo), run)).toEqual({
      status: "failed",
      message: expect.stringMatching(/^sbx was not found on PATH/),
    });
  });

  it("names the plan's timeout when sbx does not answer", async () => {
    const repo = createRepo();
    const { run } = withSbx(() =>
      Promise.reject(failure({ killed: true, signal: "SIGTERM", stderr: "" })),
    );

    expect(await plan(inputFor(repo), run)).toEqual({
      status: "failed",
      message: "sbx did not answer within 60 s",
    });
  });
});

describe("runPlan: wrong state of the main checkout", () => {
  it("refuses when another branch is checked out", async () => {
    const repo = createRepo();
    const { run, sbx } = succeeding();

    expect(await plan(inputFor(repo, "feature"), run)).toEqual({
      status: "failed",
      message: `${repo.path} is no longer on feature (now main). Switch back to feature and run the plan again.`,
    });
    expect(sbx).not.toHaveBeenCalled();
  });

  it("refuses on a detached HEAD", async () => {
    const repo = createRepo();
    repo.git("checkout", "--quiet", "--detach");
    const { run, sbx } = succeeding();

    expect(await plan(inputFor(repo), run)).toEqual({
      status: "failed",
      message: `${repo.path} is no longer on main (now a detached HEAD). Switch back to main and run the plan again.`,
    });
    expect(sbx).not.toHaveBeenCalled();
  });

  it("refuses when the main checkout has uncommitted changes", async () => {
    const repo = createRepo();
    repo.write({ "new.txt": "x" });
    const { run, sbx } = succeeding();

    expect(await plan(inputFor(repo), run)).toEqual({
      status: "failed",
      message: `${repo.path} has uncommitted changes. Commit or stash them and run the plan again.`,
    });
    expect(sbx).not.toHaveBeenCalled();
  });

  it("reports a failing git without calling sbx", async () => {
    const { run, sbx } = succeeding();
    const missing = `${tempDir()}/gone`;

    const result = await plan(
      { mainCheckout: missing, branch: "main", sandboxName: "x-k3f9" },
      run,
    );

    expect(result).toEqual({ status: "failed", message: expect.stringMatching(/^git failed/) });
    expect(sbx).not.toHaveBeenCalled();
  });
});

describe("runPlan: logging", () => {
  it("logs the main checkout and the outcome", async () => {
    const repo = createRepo();

    await plan(inputFor(repo), succeeding().run);
    await plan(inputFor(repo, "feature"), succeeding().run);

    expect(console.log).toHaveBeenCalledWith(`paseo-sbx: sandbox.plan ${repo.path} -> ok`);
    expect(console.log).toHaveBeenCalledWith(`paseo-sbx: sandbox.plan ${repo.path} -> failed`);
  });
});
