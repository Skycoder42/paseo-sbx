import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type BaseRef, preflightRpc } from "../../shared/preflight";
import { preflightFingerprint } from "../fingerprint";
import { parseWorktreeList } from "../git";
import { type PreflightOutput, runPreflight } from "../preflight";
import type { RunCommand } from "../run-command";
import type { ListWorkspaces, WorkspaceEntry } from "../workspaces";
import {
  commitsOn,
  createRepo,
  GIT_TEST_ENV,
  removeTempDirs,
  runGit,
  SBXENV_WITH_KIT,
  setRemote,
  type TestRepo,
  tempDir,
} from "./git-repo";

const PROJECT_ID = "project-1";

/** A daemon without workspaces in any project. */
const noWorkspaces: ListWorkspaces = () =>
  Promise.resolve({ entries: [], pageInfo: { nextCursor: null, hasMore: false } });

function workspacesIn(...entries: WorkspaceEntry[]): ListWorkspaces {
  return () => Promise.resolve({ entries, pageInfo: { nextCursor: null, hasMore: false } });
}

function localWorkspace(name: string, directory: string): WorkspaceEntry {
  return { id: `id-${name}`, name, workspaceDirectory: directory, archivingAt: null };
}

function base(name: string): BaseRef {
  return { type: "branch", name };
}

async function preflight(
  rootPath: string,
  baseRef: BaseRef,
  branch: string | null = null,
  run?: RunCommand,
  listWorkspaces: ListWorkspaces = noWorkspaces,
): Promise<PreflightOutput> {
  const result = await runPreflight(
    { projectId: PROJECT_ID, rootPath, baseRef, branch },
    listWorkspaces,
    run,
  );
  // Every result must satisfy the RPC contract.
  expect(() => preflightRpc.output.parse(result)).not.toThrow();
  return result;
}

function reasonOf(result: PreflightOutput): string {
  return result.status === "blocked" ? result.reason : result.status;
}

function expectBlocked(result: PreflightOutput, reason: string): string {
  expect(result).toMatchObject({ status: "blocked", reason });
  return result.status === "blocked" ? result.message : "";
}

beforeEach(() => {
  for (const [key, value] of Object.entries(GIT_TEST_ENV)) {
    vi.stubEnv(key, value);
  }
  // Keeps the machine's ~/.sbxenv.yaml out of the tests.
  vi.stubEnv("HOME", tempDir());
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  removeTempDirs();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("runPreflight: ready", () => {
  it("targets an existing local branch", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");

    const result = await preflight(repo.path, base("refs/heads/feature"));

    expect(result).toEqual({
      status: "ready",
      mainCheckout: repo.path,
      currentBranch: "main",
      target: { kind: "existing", branch: "feature", remote: null },
      targetCommit: repo.head("feature"),
      warnings: [],
      fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it("carries the fingerprint of its input and the state it found", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    const input = {
      projectId: PROJECT_ID,
      rootPath: repo.path,
      baseRef: base("refs/heads/feature"),
      branch: null,
    };

    const result = await runPreflight(input, noWorkspaces);

    if (result.status !== "ready") {
      throw new Error(`expected ready, got ${result.reason}`);
    }
    expect(result.fingerprint).toBe(preflightFingerprint(input, result));
  });

  it("targets a new branch from the base when a name is set", async () => {
    const repo = createRepo();

    const result = await preflight(repo.path, base("refs/heads/main"), "fix");

    expect(result).toMatchObject({
      status: "ready",
      target: { kind: "new", branch: "fix", startPoint: "refs/heads/main" },
      targetCommit: repo.head("main"),
    });
  });

  it("resolves short base names like Paseo does", async () => {
    const repo = createRepo();
    setRemote(repo, "origin/feature", repo.head());

    expect(await preflight(repo.path, base("main"))).toMatchObject({
      target: { kind: "existing", branch: "main", remote: null },
    });
    expect(await preflight(repo.path, base("origin/feature"))).toMatchObject({
      target: { kind: "new", branch: "feature", startPoint: "refs/remotes/origin/feature" },
    });
  });

  it("accepts the branch that is checked out in the main checkout itself", async () => {
    const repo = createRepo();

    expect(await preflight(repo.path, base("refs/heads/main"))).toMatchObject({
      status: "ready",
      target: { kind: "existing", branch: "main" },
    });
  });

  it("reports a detached HEAD as no current branch", async () => {
    const repo = createRepo();
    repo.git("checkout", "--quiet", "--detach");

    expect(await preflight(repo.path, base("refs/heads/main"))).toMatchObject({
      status: "ready",
      currentBranch: null,
    });
  });

  it("ignores ignored files", async () => {
    const repo = createRepo();
    repo.commit("ignore logs", { ".gitignore": "*.log\n" });
    repo.write({ "debug.log": "noise\n" });

    expect((await preflight(repo.path, base("main"))).status).toBe("ready");
  });

  it("finds the main checkout from a linked worktree", async () => {
    const repo = createRepo();
    const worktree = join(tempDir(), "wt");
    repo.git("worktree", "add", "--quiet", "-b", "side", worktree);

    expect(await preflight(worktree, base("main"))).toMatchObject({
      status: "ready",
      mainCheckout: repo.path,
      currentBranch: "main",
    });
  });
});

describe("runPreflight: remote base", () => {
  it("creates the local branch when only the remote branch exists", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    const tip = commitsOn(repo, "feature", 1);
    setRemote(repo, "origin/feature", tip);
    repo.git("branch", "-D", "--quiet", "feature");

    expect(await preflight(repo.path, base("refs/remotes/origin/feature"))).toMatchObject({
      status: "ready",
      target: { kind: "new", branch: "feature", startPoint: "refs/remotes/origin/feature" },
      targetCommit: tip,
    });
  });

  it("uses the local branch when it equals the remote branch", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    setRemote(repo, "origin/feature", repo.head("feature"));

    expect(await preflight(repo.path, base("refs/remotes/origin/feature"))).toMatchObject({
      status: "ready",
      target: {
        kind: "existing",
        branch: "feature",
        remote: { ref: "refs/remotes/origin/feature", ahead: 0, behind: 0 },
      },
      targetCommit: repo.head("feature"),
    });
  });

  it("uses the local state when the local branch is ahead", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    setRemote(repo, "origin/feature", repo.head("feature"));
    const local = commitsOn(repo, "feature", 2);

    expect(await preflight(repo.path, base("refs/remotes/origin/feature"))).toMatchObject({
      status: "ready",
      target: { kind: "existing", remote: { ahead: 2, behind: 0 } },
      targetCommit: local,
    });
  });

  it("targets the remote state when the local branch is behind", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    const old = repo.head("feature");
    const remote = commitsOn(repo, "feature", 3);
    setRemote(repo, "origin/feature", remote);
    repo.git("branch", "--force", "feature", old);

    expect(await preflight(repo.path, base("refs/remotes/origin/feature"))).toMatchObject({
      status: "ready",
      target: { kind: "existing", remote: { ahead: 0, behind: 3 } },
      targetCommit: remote,
    });
  });

  it("blocks when local and remote branch have diverged", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    const old = repo.head("feature");
    setRemote(repo, "origin/feature", commitsOn(repo, "feature", 3, "remote"));
    repo.git("branch", "--force", "feature", old);
    commitsOn(repo, "feature", 2, "local");

    const message = expectBlocked(
      await preflight(repo.path, base("refs/remotes/origin/feature")),
      "diverged-from-remote",
    );
    expect(message).toContain("2 ahead, 3 behind");
    expect(message).toContain("pick feature as base");
  });

  it("does not compare with the remote when the local branch is the base", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    setRemote(repo, "origin/feature", commitsOn(repo, "feature", 1));
    repo.git("branch", "--force", "feature", "main");

    expect(await preflight(repo.path, base("refs/heads/feature"))).toMatchObject({
      target: { kind: "existing", remote: null },
      targetCommit: repo.head("main"),
    });
  });

  it("checks sbxenv.yaml in the remote state when the local branch is behind", async () => {
    const repo = createRepo();
    repo.git("checkout", "--quiet", "-b", "feature");
    repo.git("rm", "--quiet", "sbxenv.yaml");
    repo.commit("drop sbxenv");
    const local = repo.head();
    repo.commit("restore sbxenv", { "sbxenv.yaml": SBXENV_WITH_KIT });
    setRemote(repo, "origin/feature", repo.head());
    repo.git("checkout", "--quiet", "main");
    repo.git("branch", "--force", "feature", local);

    expect((await preflight(repo.path, base("refs/remotes/origin/feature"))).status).toBe("ready");
  });

  it("splits the branch name after a remote with a slash in its name", async () => {
    const repo = createRepo();
    repo.git("remote", "add", "team/one", "https://example.invalid/one.git");
    setRemote(repo, "team/one/feature/login", repo.head());

    expect(await preflight(repo.path, base("refs/remotes/team/one/feature/login"))).toMatchObject({
      target: { kind: "new", branch: "feature/login" },
    });
  });
});

describe("runPreflight: blocked", () => {
  it("blocks on a change request without running git", async () => {
    const run = vi.fn<RunCommand>();

    const message = expectBlocked(
      await preflight("/does/not/matter", { type: "change-request", number: 42 }, null, run),
      "change-request-unsupported",
    );
    expect(message).toContain("#42");
    expect(run).not.toHaveBeenCalled();
  });

  it("blocks on a path without Git", async () => {
    const dir = tempDir();

    expect(expectBlocked(await preflight(dir, base("main")), "not-a-repository")).toContain(dir);
    expect(reasonOf(await preflight(join(dir, "missing"), base("main")))).toBe("not-a-repository");
  });

  it("blocks on a bare repository", async () => {
    const repo = createRepo();
    const bare = join(tempDir(), "bare.git");
    runGit(repo.path, ["clone", "--quiet", "--bare", repo.path, bare]);

    expect(reasonOf(await preflight(bare, base("main")))).toBe("not-main-checkout");
  });

  it.each([["bare.git"], ["hidden/.git"]])(
    "blocks on a worktree of a bare repository at %s",
    async (location) => {
      const repo = createRepo();
      const root = tempDir();
      const bare = join(root, location);
      runGit(repo.path, ["clone", "--quiet", "--bare", repo.path, bare]);
      const worktree = join(root, "wt");
      runGit(bare, ["worktree", "add", "--quiet", worktree, "main"]);

      expect(reasonOf(await preflight(worktree, base("main")))).toBe("not-main-checkout");
    },
  );

  it("blocks on a modified file", async () => {
    const repo = createRepo();
    repo.write({ "README.md": "changed\n" });

    const message = expectBlocked(await preflight(repo.path, base("main")), "dirty");
    expect(message).toBe(
      `${repo.path} has 1 uncommitted change (README.md). Commit or stash them first.`,
    );
  });

  it("blocks on untracked files and lists at most three", async () => {
    const repo = createRepo();
    repo.write({ "a.txt": "a", "b.txt": "b", "c.txt": "c", "d.txt": "d" });

    const message = expectBlocked(await preflight(repo.path, base("main")), "dirty");
    expect(message).toContain("4 uncommitted changes (a.txt, b.txt, c.txt, …)");
  });

  it("blocks on a branch that is checked out in another worktree", async () => {
    const repo = createRepo();
    const worktree = join(tempDir(), "wt");
    repo.git("worktree", "add", "--quiet", "-b", "feature", worktree);

    const message = expectBlocked(
      await preflight(repo.path, base("refs/heads/feature")),
      "checked-out-elsewhere",
    );
    expect(message).toContain(worktree);
  });

  it("blocks on a branch held by a worktree whose directory is gone", async () => {
    const repo = createRepo();
    const worktree = join(tempDir(), "wt");
    repo.git("worktree", "add", "--quiet", "-b", "feature", worktree);
    rmSync(worktree, { recursive: true });

    expect(reasonOf(await preflight(repo.path, base("refs/heads/feature")))).toBe(
      "checked-out-elsewhere",
    );
  });

  it("checks sbxenv.yaml in the target commit, not in the working tree", async () => {
    const repo = createRepo();
    repo.git("checkout", "--quiet", "-b", "plain");
    repo.git("rm", "--quiet", "sbxenv.yaml");
    repo.commit("drop sbxenv");
    repo.git("checkout", "--quiet", "main");

    expect(expectBlocked(await preflight(repo.path, base("refs/heads/plain")), "no-sbxenv")).toBe(
      "There is no sbxenv.yaml in the root of plain.",
    );
    expect(
      expectBlocked(await preflight(repo.path, base("refs/heads/plain"), "fix"), "no-sbxenv"),
    ).toBe("There is no sbxenv.yaml in the root of plain, the start of the new branch fix.");
  });

  it("blocks on a new branch name that already exists", async () => {
    const repo = createRepo();
    repo.git("branch", "fix");

    expect(
      expectBlocked(await preflight(repo.path, base("main"), "fix"), "branch-exists"),
    ).toContain("pick fix as base");
  });

  it("blocks on an invalid new branch name", async () => {
    const repo = createRepo();

    expect(reasonOf(await preflight(repo.path, base("main"), "a..b"))).toBe("invalid-branch-name");
  });

  it("blocks on a base that is not a branch", async () => {
    const repo = createRepo();
    repo.git("tag", "v1");

    expect(reasonOf(await preflight(repo.path, base("nope")))).toBe("base-not-found");
    expect(reasonOf(await preflight(repo.path, base("nope"), "fix"))).toBe("base-not-found");
    expect(reasonOf(await preflight(repo.path, base("refs/tags/v1")))).toBe("base-not-found");
    expect(reasonOf(await preflight(repo.path, base(repo.head()), "fix"))).toBe("base-not-found");
  });

  it("reports a missing git with the searched PATH", async () => {
    const run = vi.fn<RunCommand>(() =>
      Promise.reject(Object.assign(new Error("spawn git ENOENT"), { code: "ENOENT" })),
    );

    const message = expectBlocked(await preflight("/repo", base("main"), null, run), "git-failed");
    expect(message).toContain("git was not found on PATH");
  });

  it("reports an unexpected git failure", async () => {
    const run = vi.fn<RunCommand>(() =>
      Promise.reject(Object.assign(new Error("boom"), { code: 2, stderr: "fatal: broken\n" })),
    );

    expect(expectBlocked(await preflight("/repo", base("main"), null, run), "git-failed")).toBe(
      "git failed with exit code 2: fatal: broken",
    );
  });
});

describe("runPreflight: read-only", () => {
  const cases: [string, (repo: TestRepo) => BaseRef][] = [
    ["ready", () => base("main")],
    [
      "ready with a remote ahead",
      (repo) => {
        repo.git("branch", "feature");
        setRemote(repo, "origin/feature", repo.head());
        commitsOn(repo, "feature", 2);
        return base("refs/remotes/origin/feature");
      },
    ],
    [
      "dirty",
      (repo) => {
        repo.write({ "new.txt": "x" });
        return base("main");
      },
    ],
    [
      "checked out elsewhere",
      (repo) => {
        repo.git("worktree", "add", "--quiet", "-b", "feature", join(tempDir(), "wt"));
        return base("refs/heads/feature");
      },
    ],
  ];

  it.each(cases)("leaves the repository unchanged (%s)", async (_name, prepare) => {
    const repo = createRepo();
    const baseRef = prepare(repo);
    // Same content, new mtime: a plain `git status` would refresh and rewrite the index.
    repo.write({ "README.md": "test\n" });
    const before = repo.snapshot();

    await preflight(repo.path, baseRef);

    expect(repo.snapshot()).toEqual(before);
  });
});

describe("runPreflight: Paseo kit", () => {
  function warningsOf(result: PreflightOutput): unknown {
    return result.status === "ready" ? result.warnings : result;
  }

  it("warns when the target's sbxenv.yaml lacks the Paseo kit", async () => {
    const repo = createRepo();
    repo.git("checkout", "--quiet", "-b", "nokit");
    repo.commit("drop kit", { "sbxenv.yaml": "agent: shell\n" });
    repo.git("checkout", "--quiet", "main");

    const result = await preflight(repo.path, base("nokit"));

    expect(warningsOf(result)).toEqual([
      {
        reason: "no-paseo-kit",
        message: expect.stringContaining(
          "The sbxenv.yaml of nokit does not include the Paseo kit (docker.io/skycoder42/sbx-kit-paseo).",
        ),
      },
    ]);
  });

  it("names the start point for a new branch", async () => {
    const repo = createRepo();
    repo.commit("drop kit", { "sbxenv.yaml": "agent: shell\n" });

    const result = await preflight(repo.path, base("main"), "fix");

    expect(warningsOf(result)).toEqual([
      expect.objectContaining({
        message: expect.stringContaining(
          "The sbxenv.yaml of main, the start of the new branch fix, does not include",
        ),
      }),
    ]);
  });

  it("checks the target commit, not the working tree", async () => {
    const repo = createRepo();
    repo.git("checkout", "--quiet", "-b", "nokit");
    repo.commit("drop kit", { "sbxenv.yaml": "agent: shell\n" });
    repo.git("checkout", "--quiet", "main");

    expect(warningsOf(await preflight(repo.path, base("main")))).toEqual([]);
    expect(warningsOf(await preflight(repo.path, base("nokit")))).toHaveLength(1);
  });

  it("accepts the kit from the user defaults in ~/.sbxenv.yaml", async () => {
    const repo = createRepo();
    repo.commit("drop kit", { "sbxenv.yaml": "agent: shell\n" });
    writeFileSync(join(process.env.HOME ?? "", ".sbxenv.yaml"), SBXENV_WITH_KIT);

    expect(warningsOf(await preflight(repo.path, base("main")))).toEqual([]);
  });

  it("mentions ~/.sbxenv.yaml when it exists without the kit", async () => {
    const repo = createRepo();
    repo.commit("drop kit", { "sbxenv.yaml": "agent: shell\n" });
    const userFile = join(process.env.HOME ?? "", ".sbxenv.yaml");
    writeFileSync(userFile, "env: {}\n");

    const [warning] = warningsOf(await preflight(repo.path, base("main"))) as { message: string }[];

    expect(warning?.message).toContain(`, and neither does ${userFile}.`);
  });
});

describe("runPreflight: workspaces on the main checkout", () => {
  function warningsOf(result: PreflightOutput): unknown {
    return result.status === "ready" ? result.warnings : result;
  }

  it("warns about a workspace that works in the main checkout", async () => {
    const repo = createRepo();
    const list = vi.fn<ListWorkspaces>(workspacesIn(localWorkspace("Fix login", repo.path)));

    const result = await preflight(repo.path, base("main"), null, undefined, list);

    expect(warningsOf(result)).toEqual([
      {
        reason: "workspace-on-checkout",
        message: `Workspace “Fix login” works in ${repo.path}. Continuing switches its branch and changes the files there.`,
      },
    ]);
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ filter: { projectId: PROJECT_ID } }),
    );
  });

  it("does not warn about the workspace the plugin created for the terminal", async () => {
    const repo = createRepo();
    const list = workspacesIn({
      ...localWorkspace("Terminal", repo.path),
      metadata: { "paseo-sbx": { role: "terminal" } },
    });

    const result = await preflight(repo.path, base("main"), null, undefined, list);

    expect(result.status).toBe("ready");
    expect(warningsOf(result)).toEqual([]);
  });

  it("names all workspaces in a single warning", async () => {
    const repo = createRepo();
    const list = workspacesIn(
      localWorkspace("A", repo.path),
      localWorkspace("B", repo.path),
      localWorkspace("C", repo.path),
    );

    const result = await preflight(repo.path, base("main"), null, undefined, list);

    expect(warningsOf(result)).toEqual([
      {
        reason: "workspace-on-checkout",
        message: expect.stringMatching(/^Workspaces “A”, “B” and “C” work in /),
      },
    ]);
  });

  it("finds the main checkout's workspaces when started from a linked worktree", async () => {
    const repo = createRepo();
    const worktree = join(tempDir(), "wt");
    repo.git("worktree", "add", "--quiet", "-b", "feature", worktree);
    const list = workspacesIn(
      localWorkspace("Main", repo.path),
      localWorkspace("Feature", worktree),
    );

    const result = await preflight(worktree, base("main"), "fix", undefined, list);

    expect(warningsOf(result)).toEqual([
      expect.objectContaining({ message: expect.stringContaining("Workspace “Main” works") }),
    ]);
  });

  it("stays ready and warns when the workspaces cannot be listed", async () => {
    const repo = createRepo();
    const error = new Error("daemon gone");
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const result = await preflight(repo.path, base("main"), null, undefined, () =>
      Promise.reject(error),
    );

    expect(result.status).toBe("ready");
    expect(warningsOf(result)).toEqual([
      {
        reason: "workspaces-unknown",
        message: `Could not check whether open workspaces work in ${repo.path}. If one does, continuing changes its files.`,
      },
    ]);
    expect(console.error).toHaveBeenCalledWith(
      `paseo-sbx: listing the workspaces of ${PROJECT_ID} failed`,
      error,
    );
  });

  it("lists the workspaces only once the repository is ready", async () => {
    const repo = createRepo();
    repo.write({ "new.txt": "x" });
    const list = vi.fn<ListWorkspaces>(noWorkspaces);

    expectBlocked(await preflight(repo.path, base("main"), null, undefined, list), "dirty");
    expect(list).not.toHaveBeenCalled();
  });
});

describe("runPreflight: logging", () => {
  it("logs the path and the outcome", async () => {
    const repo = createRepo();

    await preflight(repo.path, base("main"));
    await preflight(repo.path, base("nope"));

    expect(console.log).toHaveBeenCalledWith(`paseo-sbx: repo.preflight ${repo.path} -> ready`);
    expect(console.log).toHaveBeenCalledWith(
      `paseo-sbx: repo.preflight ${repo.path} -> blocked/base-not-found`,
    );
  });
});

describe("parseWorktreeList", () => {
  it("reads paths and branches and skips incomplete blocks", () => {
    const porcelain = [
      "worktree /repo\nHEAD abc\nbranch refs/heads/main",
      "worktree /wt\nHEAD def\ndetached",
      "HEAD only",
      "",
    ].join("\n\n");

    expect(parseWorktreeList(porcelain)).toEqual([
      { path: "/repo", branch: "refs/heads/main" },
      { path: "/wt", branch: null },
    ]);
  });
});
