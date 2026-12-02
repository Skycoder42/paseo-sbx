import { basename } from "node:path";
import { execCommand } from "@getpaseo/plugin/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseRef } from "../../shared/preflight";
import { checkoutOutput } from "../../shared/sandbox";
import { type CheckoutOutput, runCheckout } from "../checkout";
import { type PreflightInput, runPreflight } from "../preflight";
import type { RunCommand } from "../run-command";
import { sandboxName } from "../sandbox-name";
import type { ListWorkspaces, WorkspaceEntry } from "../workspaces";
import {
  commitsOn,
  createRepo,
  GIT_TEST_ENV,
  removeTempDirs,
  setRemote,
  type TestRepo,
  tempDir,
} from "./git-repo";

const noWorkspaces: ListWorkspaces = () =>
  Promise.resolve({ entries: [], pageInfo: { nextCursor: null, hasMore: false } });

function workspacesIn(...entries: WorkspaceEntry[]): ListWorkspaces {
  return () => Promise.resolve({ entries, pageInfo: { nextCursor: null, hasMore: false } });
}

const fixed = () => "k3f9";

function inputFor(repo: TestRepo, baseName: string, branch: string | null = null): PreflightInput {
  const baseRef: BaseRef = { type: "branch", name: baseName };
  return { projectId: "project-1", rootPath: repo.path, baseRef, branch };
}

/** The fingerprint of a preflight run now, as the modal would have shown it. */
async function shownFingerprint(
  input: PreflightInput,
  listWorkspaces: ListWorkspaces = noWorkspaces,
): Promise<string> {
  const result = await runPreflight(input, listWorkspaces);
  if (result.status !== "ready") {
    throw new Error(`expected ready, got ${result.reason}: ${result.message}`);
  }
  return result.fingerprint;
}

/** Records every command and passes it on to the real `execCommand`. */
function recording(): { run: RunCommand; calls: string[][] } {
  const calls: string[][] = [];
  const run: RunCommand = (command, args, options) => {
    calls.push([command, ...args]);
    return execCommand(command, args, options);
  };
  return { run, calls };
}

async function checkout(
  input: PreflightInput,
  fingerprint: string,
  listWorkspaces: ListWorkspaces = noWorkspaces,
  run?: RunCommand,
): Promise<CheckoutOutput> {
  const result = await runCheckout({ ...input, fingerprint }, listWorkspaces, run, fixed);
  // Every result must satisfy the RPC contract.
  expect(() => checkoutOutput.parse(result)).not.toThrow();
  return result;
}

function currentBranch(repo: TestRepo): string {
  return repo.git("symbolic-ref", "--short", "HEAD").trim();
}

function done(repo: TestRepo, branch: string): CheckoutOutput {
  return {
    status: "done",
    mainCheckout: repo.path,
    branch,
    sandboxName: sandboxName(basename(repo.path), branch, fixed),
  };
}

beforeEach(() => {
  for (const [key, value] of Object.entries(GIT_TEST_ENV)) {
    vi.stubEnv(key, value);
  }
  vi.stubEnv("HOME", tempDir());
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  removeTempDirs();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("runCheckout: checks out the target", () => {
  it("switches to an existing branch", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    const input = inputFor(repo, "refs/heads/feature");

    const result = await checkout(input, await shownFingerprint(input));

    expect(result).toEqual(done(repo, "feature"));
    expect(currentBranch(repo)).toBe("feature");
  });

  it("does not switch when the target is already checked out", async () => {
    const repo = createRepo();
    const input = inputFor(repo, "refs/heads/main");
    const { run, calls } = recording();

    const result = await checkout(input, await shownFingerprint(input), noWorkspaces, run);

    expect(result).toEqual(done(repo, "main"));
    expect(calls.filter((call) => call.includes("switch"))).toEqual([]);
  });

  it("creates a named branch from the base without upstream", async () => {
    const repo = createRepo();
    const input = inputFor(repo, "refs/heads/main", "fix");

    const result = await checkout(input, await shownFingerprint(input));

    expect(result).toEqual(done(repo, "fix"));
    expect(currentBranch(repo)).toBe("fix");
    expect(repo.head("fix")).toBe(repo.head("main"));
    expect(() => repo.git("rev-parse", "--abbrev-ref", "fix@{upstream}")).toThrow(
      /no upstream configured for branch 'fix'/,
    );
  });

  it("creates the branch from its remote branch with upstream", async () => {
    const repo = createRepo();
    repo.git("remote", "add", "origin", tempDir());
    repo.git("branch", "feature");
    const tip = commitsOn(repo, "feature", 1);
    setRemote(repo, "origin/feature", tip);
    repo.git("branch", "-D", "--quiet", "feature");
    const input = inputFor(repo, "refs/remotes/origin/feature");

    const result = await checkout(input, await shownFingerprint(input));

    expect(result).toEqual(done(repo, "feature"));
    expect(currentBranch(repo)).toBe("feature");
    expect(repo.head("feature")).toBe(tip);
    expect(repo.git("rev-parse", "--abbrev-ref", "feature@{upstream}").trim()).toBe(
      "origin/feature",
    );
  });

  it("fast-forwards a branch that is behind its remote branch", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    const local = repo.head("feature");
    const remote = commitsOn(repo, "feature", 2);
    repo.git("update-ref", "refs/heads/feature", local);
    setRemote(repo, "origin/feature", remote);
    const input = inputFor(repo, "refs/remotes/origin/feature");

    const result = await checkout(input, await shownFingerprint(input));

    expect(result).toEqual(done(repo, "feature"));
    expect(currentBranch(repo)).toBe("feature");
    expect(repo.head("feature")).toBe(remote);
    expect(repo.git("status", "--porcelain")).toBe("");
  });

  it("writes without --no-optional-locks and never forces", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    const remote = commitsOn(repo, "feature", 1);
    repo.git("update-ref", "refs/heads/feature", repo.head("main"));
    setRemote(repo, "origin/feature", remote);
    const input = inputFor(repo, "refs/remotes/origin/feature");
    const { run, calls } = recording();

    await checkout(input, await shownFingerprint(input), noWorkspaces, run);

    const writes = calls.filter((call) => !call.includes("--no-optional-locks"));
    expect(writes).toEqual([
      ["git", "-C", repo.path, "switch", "feature"],
      ["git", "-C", repo.path, "merge", "--ff-only", remote],
    ]);
    for (const call of calls) {
      expect(call).not.toContain("--force");
      expect(call).not.toContain("-f");
      expect(call).not.toContain("--hard");
    }
  });
});

describe("runCheckout: drift since the preflight", () => {
  const STALE = "The repository changed since the check. Check again.";

  it("answers stale when the remote branch moved", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    setRemote(repo, "origin/feature", commitsOn(repo, "feature", 1));
    repo.git("branch", "-D", "--quiet", "feature");
    const input = inputFor(repo, "refs/remotes/origin/feature");
    const fingerprint = await shownFingerprint(input);
    setRemote(repo, "origin/feature", repo.head("main"));
    const before = repo.snapshot();

    expect(await checkout(input, fingerprint)).toEqual({ status: "stale", message: STALE });
    expect(repo.snapshot()).toEqual(before);
  });

  it("answers stale when the new branch was created meanwhile", async () => {
    const repo = createRepo();
    setRemote(repo, "origin/feature", repo.head("main"));
    const input = inputFor(repo, "refs/remotes/origin/feature");
    const fingerprint = await shownFingerprint(input);
    repo.git("branch", "feature");
    const before = repo.snapshot();

    expect(await checkout(input, fingerprint)).toEqual({ status: "stale", message: STALE });
    expect(repo.snapshot()).toEqual(before);
  });

  it("answers stale when a workspace opened in the main checkout", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    const input = inputFor(repo, "refs/heads/feature");
    const fingerprint = await shownFingerprint(input);
    const before = repo.snapshot();

    const result = await checkout(
      input,
      fingerprint,
      workspacesIn({
        id: "ws-1",
        name: "Fix login",
        workspaceDirectory: repo.path,
        archivingAt: null,
      }),
    );

    expect(result).toEqual({ status: "stale", message: STALE });
    expect(repo.snapshot()).toEqual(before);
  });

  it("answers stale with the preflight's message when the checkout became dirty", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    const input = inputFor(repo, "refs/heads/feature");
    const fingerprint = await shownFingerprint(input);
    repo.write({ "new.txt": "x" });
    const before = repo.snapshot();

    const result = await checkout(input, fingerprint);

    expect(result).toEqual({
      status: "stale",
      message: expect.stringContaining("has 1 uncommitted change (new.txt)"),
    });
    expect(repo.snapshot()).toEqual(before);
  });

  it("answers stale for a fingerprint that does not match", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    const before = repo.snapshot();

    expect(await checkout(inputFor(repo, "refs/heads/feature"), "nope")).toEqual({
      status: "stale",
      message: STALE,
    });
    expect(repo.snapshot()).toEqual(before);
  });

  it("proceeds when only the reason for unknown workspaces repeats", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failing: ListWorkspaces = () => Promise.reject(new Error("daemon gone"));
    const input = inputFor(repo, "refs/heads/feature");

    const result = await checkout(input, await shownFingerprint(input, failing), failing);

    expect(result).toEqual(done(repo, "feature"));
  });
});

describe("runCheckout: git fails", () => {
  function failingOn(word: string): RunCommand {
    return (command, args, options) =>
      args.includes(word)
        ? Promise.reject(
            Object.assign(new Error("Command failed"), {
              code: 128,
              stderr: "fatal: something broke\nhint: more\n",
            }),
          )
        : execCommand(command, args, options);
  }

  it("names the command and git's message when switching fails", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    const input = inputFor(repo, "refs/heads/feature");

    const result = await checkout(
      input,
      await shownFingerprint(input),
      noWorkspaces,
      failingOn("switch"),
    );

    expect(result).toEqual({
      status: "failed",
      message: "git switch feature failed with exit code 128: fatal: something broke",
    });
  });

  it("leaves the switched branch in place when the fast-forward fails", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    const remote = commitsOn(repo, "feature", 1);
    repo.git("update-ref", "refs/heads/feature", repo.head("main"));
    setRemote(repo, "origin/feature", remote);
    const input = inputFor(repo, "refs/remotes/origin/feature");

    const result = await checkout(
      input,
      await shownFingerprint(input),
      noWorkspaces,
      failingOn("merge"),
    );

    expect(result).toEqual({
      status: "failed",
      message: `git merge --ff-only ${remote} failed with exit code 128: fatal: something broke`,
    });
    expect(currentBranch(repo)).toBe("feature");
    expect(repo.head("feature")).toBe(repo.head("main"));
  });
});

describe("runCheckout: logging", () => {
  it("logs the main checkout and the outcome", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    const input = inputFor(repo, "refs/heads/feature");
    const fingerprint = await shownFingerprint(input);

    await checkout(input, "nope");
    await checkout(input, fingerprint);
    repo.write({ "new.txt": "x" });
    await checkout(input, fingerprint);

    expect(console.log).toHaveBeenCalledWith(`paseo-sbx: sandbox.checkout ${repo.path} -> stale`);
    expect(console.log).toHaveBeenCalledWith(`paseo-sbx: sandbox.checkout ${repo.path} -> done`);
    expect(console.log).toHaveBeenCalledWith(
      `paseo-sbx: sandbox.checkout ${repo.path} -> stale/dirty`,
    );
  });
});
