import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseRef } from "../../shared/preflight";
import { type StartOutput, startRpc } from "../../shared/sandbox";
import { createCommand, type WatchOutcome, type watchExitCode } from "../create-terminal";
import { type PreflightInput, runPreflight } from "../preflight";
import { sandboxName } from "../sandbox-name";
import { runStart, type StartDeps } from "../start";
import type { CreateWorkspace, ListWorkspaces, WorkspaceEntry } from "../workspaces";
import { createRepo, removeTempDirs, type TestRepo, tempDir } from "./git-repo";

const PROJECT_ID = "project-1";
const STATUS_DIR = "/tmp/paseo-sbx-test";
const fixed = () => "k3f9";

function workspacesIn(...entries: WorkspaceEntry[]): ListWorkspaces {
  return () => Promise.resolve({ entries, pageInfo: { nextCursor: null, hasMore: false } });
}

function inputFor(repo: TestRepo, branch: string | null = null): PreflightInput {
  const baseRef: BaseRef = { type: "branch", name: "main" };
  return { projectId: PROJECT_ID, rootPath: repo.path, baseRef, branch };
}

async function shownFingerprint(
  input: PreflightInput,
  listWorkspaces: ListWorkspaces = workspacesIn(),
): Promise<string> {
  const result = await runPreflight(input, listWorkspaces);
  if (result.status !== "ready") {
    throw new Error(`expected ready, got ${result.reason}`);
  }
  return result.fingerprint;
}

/** Fakes for every dependency; `watch` resolves with `outcome` unless a promise is given. */
function fakeDeps(
  overrides: Partial<StartDeps> = {},
  outcome: WatchOutcome | Promise<WatchOutcome> = { kind: "exited", code: 0 },
) {
  const watch = vi.fn<typeof watchExitCode>(() => Promise.resolve(outcome));
  const deps = {
    listWorkspaces: workspacesIn(),
    createWorkspace: vi.fn<CreateWorkspace>(() => Promise.resolve({ id: "ws-new" })),
    createTerminal: vi.fn<StartDeps["createTerminal"]>(() => Promise.resolve({ id: "term-1" })),
    terminalExists: vi.fn<StartDeps["terminalExists"]>(() => Promise.resolve(true)),
    makeStatusDir: vi.fn<StartDeps["makeStatusDir"]>(() => Promise.resolve(STATUS_DIR)),
    removeDir: vi.fn<StartDeps["removeDir"]>(() => Promise.resolve()),
    setWorkspaceTitle: vi.fn<StartDeps["setWorkspaceTitle"]>(() => Promise.resolve()),
    watch,
    signal: new AbortController().signal,
    ...overrides,
  } satisfies StartDeps;
  return deps;
}

async function start(repo: TestRepo, deps: StartDeps, fingerprint?: string): Promise<StartOutput> {
  const input = inputFor(repo);
  const result = await runStart(
    { ...input, fingerprint: fingerprint ?? (await shownFingerprint(input, deps.listWorkspaces)) },
    deps,
    undefined,
    fixed,
  );
  // Every result must satisfy the RPC contract.
  expect(() => startRpc.output.parse(result)).not.toThrow();
  return result;
}

function currentBranch(repo: TestRepo): string {
  return repo.git("symbolic-ref", "--short", "HEAD").trim();
}

let logSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  removeTempDirs();
  vi.restoreAllMocks();
});

describe("runStart", () => {
  it("checks out, creates a marked workspace and opens the sbx terminal", async () => {
    const repo = createRepo();
    const deps = fakeDeps();
    const name = sandboxName(basename(repo.path), "main", fixed);

    expect(await start(repo, deps)).toEqual({
      status: "done",
      mainCheckout: repo.path,
      branch: "main",
      sandboxName: name,
      workspaceId: "ws-new",
      terminalId: "term-1",
      workspaceCreated: true,
    });
    expect(deps.createWorkspace).toHaveBeenCalledWith({
      source: { kind: "directory", path: repo.path, projectId: PROJECT_ID },
      title: `[sbx-create] ${name}`,
      metadata: { "paseo-sbx": { role: "terminal" } },
    });
    expect(deps.setWorkspaceTitle).not.toHaveBeenCalled();
    expect(deps.createTerminal).toHaveBeenCalledWith({
      workspaceId: "ws-new",
      cwd: repo.path,
      name: `[sbx-create] ${name}`,
      ...createCommand(join(STATUS_DIR, "exit-code"), name),
    });
  });

  it("reuses a workspace that already works in the main checkout", async () => {
    const repo = createRepo();
    const deps = fakeDeps({
      listWorkspaces: workspacesIn({ id: "ws-mine", name: "Mine", workspaceDirectory: repo.path }),
    });

    expect(await start(repo, deps)).toMatchObject({
      status: "done",
      workspaceId: "ws-mine",
      workspaceCreated: false,
    });
    expect(deps.createWorkspace).not.toHaveBeenCalled();
    expect(deps.setWorkspaceTitle).not.toHaveBeenCalled();
    expect(deps.createTerminal).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: "ws-mine" }),
    );
  });

  it("renames the plugin's own workspace to the new sandbox when reusing it", async () => {
    const repo = createRepo();
    const deps = fakeDeps({
      listWorkspaces: workspacesIn({
        id: "ws-terminal",
        name: "[sbx-create] old-sandbox",
        workspaceDirectory: repo.path,
        metadata: { "paseo-sbx": { role: "terminal" } },
      }),
    });
    const name = sandboxName(basename(repo.path), "main", fixed);

    expect(await start(repo, deps)).toMatchObject({
      status: "done",
      workspaceId: "ws-terminal",
      workspaceCreated: false,
    });
    expect(deps.setWorkspaceTitle).toHaveBeenCalledWith("ws-terminal", `[sbx-create] ${name}`);
  });

  it("opens the terminal even when renaming the workspace fails", async () => {
    const repo = createRepo();
    const error = new Error("rename failed");
    const deps = fakeDeps({
      listWorkspaces: workspacesIn({
        id: "ws-terminal",
        name: "[sbx-create] old-sandbox",
        workspaceDirectory: repo.path,
        metadata: { "paseo-sbx": { role: "terminal" } },
      }),
      setWorkspaceTitle: () => Promise.reject(error),
    });

    expect(await start(repo, deps)).toMatchObject({ status: "done", terminalId: "term-1" });
    expect(console.error).toHaveBeenCalledWith(
      "paseo-sbx: renaming workspace ws-terminal failed",
      error,
    );
  });

  it("answers stale without workspace, terminal or status directory", async () => {
    const repo = createRepo();
    const deps = fakeDeps();

    expect(await start(repo, deps, "other")).toMatchObject({ status: "stale" });
    expect(deps.createWorkspace).not.toHaveBeenCalled();
    expect(deps.createTerminal).not.toHaveBeenCalled();
    expect(deps.makeStatusDir).not.toHaveBeenCalled();
  });

  it("reports a failing workspace creation after the checkout", async () => {
    const repo = createRepo();
    repo.git("branch", "feature");
    const deps = fakeDeps({ createWorkspace: () => Promise.reject(new Error("boom")) });
    const input = { ...inputFor(repo), baseRef: { type: "branch", name: "feature" } as BaseRef };

    const result = await runStart(
      { ...input, fingerprint: await shownFingerprint(input) },
      deps,
      undefined,
      fixed,
    );

    expect(result).toEqual({
      status: "failed",
      message: "Checked out feature, but could not open the terminal: boom",
    });
    expect(currentBranch(repo)).toBe("feature");
    expect(deps.createTerminal).not.toHaveBeenCalled();
  });

  it("removes the status directory when the terminal cannot be opened", async () => {
    const repo = createRepo();
    const deps = fakeDeps({ createTerminal: () => Promise.reject(new Error("no pty")) });

    expect(await start(repo, deps)).toEqual({
      status: "failed",
      message: "Checked out main, but could not open the terminal: no pty",
    });
    expect(deps.removeDir).toHaveBeenCalledWith(STATUS_DIR);
    expect(deps.watch).not.toHaveBeenCalled();
  });

  it("logs the outcome and removes the status directory once the watcher ends", async () => {
    const repo = createRepo();
    const deps = fakeDeps();
    const name = sandboxName(basename(repo.path), "main", fixed);

    await start(repo, deps);

    await vi.waitFor(() => expect(deps.removeDir).toHaveBeenCalledWith(STATUS_DIR));
    expect(logSpy).toHaveBeenCalledWith(`paseo-sbx: sbx env create ${name} exited with 0`);
    expect(deps.watch).toHaveBeenCalledWith(expect.anything(), deps.signal);
  });

  it("watches the terminal it opened and the status file", async () => {
    const repo = createRepo();
    const deps = fakeDeps();

    await start(repo, deps);

    const watchDeps = vi.mocked(deps.watch).mock.calls[0]?.[0];
    await watchDeps?.terminalExists();
    expect(deps.terminalExists).toHaveBeenCalledWith("ws-new", "term-1");
    expect(await watchDeps?.readStatus()).toBeNull();
  });

  it("gives the watcher the status file, a real clock and an abortable sleep", async () => {
    const repo = createRepo();
    const dir = tempDir();
    const deps = fakeDeps({ makeStatusDir: () => Promise.resolve(dir) });

    await start(repo, deps);

    const watchDeps = vi.mocked(deps.watch).mock.calls[0]?.[0];
    writeFileSync(join(dir, "exit-code"), "0\n");
    expect(await watchDeps?.readStatus()).toBe("0\n");
    expect(watchDeps?.now()).toBeGreaterThan(0);
    await expect(watchDeps?.sleep(1, new AbortController().signal)).resolves.toBeUndefined();
    await expect(watchDeps?.sleep(1000, AbortSignal.abort())).rejects.toThrow("aborted");
  });

  it("passes other read errors of the status file on to the watcher", async () => {
    const repo = createRepo();
    const dir = tempDir();
    mkdirSync(join(dir, "exit-code"));
    const deps = fakeDeps({ makeStatusDir: () => Promise.resolve(dir) });

    await start(repo, deps);

    const watchDeps = vi.mocked(deps.watch).mock.calls[0]?.[0];
    await expect(watchDeps?.readStatus()).rejects.toThrow("EISDIR");
  });

  it("logs and swallows a failing removal of the status directory", async () => {
    const repo = createRepo();
    const error = new Error("busy");
    const deps = fakeDeps({ removeDir: () => Promise.reject(error) });

    await start(repo, deps);

    await vi.waitFor(() =>
      expect(console.error).toHaveBeenCalledWith(`paseo-sbx: removing ${STATUS_DIR} failed`, error),
    );
  });

  it("returns before the watcher ends", async () => {
    const repo = createRepo();
    const deps = fakeDeps({}, new Promise<WatchOutcome>(() => undefined));

    expect(await start(repo, deps)).toMatchObject({ status: "done" });
    expect(deps.watch).toHaveBeenCalled();
    expect(deps.removeDir).not.toHaveBeenCalled();
  });
});
