import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseRef } from "../../shared/preflight";
import { type StartOutput, startRpc } from "../../shared/sandbox";
import type { CleanupDeps, cleanUpTerminalWorkspace } from "../cleanup";
import {
  createCommand,
  describeOutcome,
  HOST_OK_FILE,
  HOST_RESULT_FILE,
  STATUS_FILE,
  type WatchOutcome,
  type watchExitCode,
} from "../create-terminal";
import { type connectHost, describeHostOutcome, type HostDeps, type HostOutcome } from "../host";
import { createOperationStore } from "../operations";
import { type PreflightInput, runPreflight } from "../preflight";
import { sandboxName } from "../sandbox-name";
import {
  describeWorkspaceOutcome,
  type setUpSandboxWorkspace,
  type WorkspaceOutcome,
} from "../sandbox-workspace";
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

/**
 * Fakes for every dependency; `watch` resolves with `outcome` unless a promise is given,
 * `connectHost` with `hostOutcome` and `setUpWorkspace` with `workspaceOutcome`. `cleanUp` archives.
 */
function fakeDeps(
  overrides: Partial<StartDeps> = {},
  outcome: WatchOutcome | Promise<WatchOutcome> = { kind: "exited", code: 0 },
  hostOutcome: HostOutcome = { kind: "online", serverId: "srv_1" },
  workspaceOutcome: WorkspaceOutcome = { kind: "created", workspaceId: "ws_1" },
) {
  const watch = vi.fn<typeof watchExitCode>(() => Promise.resolve(outcome));
  const connect = vi.fn<typeof connectHost>(() => Promise.resolve(hostOutcome));
  const setUpWorkspace = vi.fn<typeof setUpSandboxWorkspace>(() =>
    Promise.resolve(workspaceOutcome),
  );
  const deps = {
    listWorkspaces: workspacesIn(),
    createWorkspace: vi.fn<CreateWorkspace>(() => Promise.resolve({ id: "ws-new" })),
    createTerminal: vi.fn<StartDeps["createTerminal"]>(() => Promise.resolve({ id: "term-1" })),
    terminalExists: vi.fn<StartDeps["terminalExists"]>(() => Promise.resolve(true)),
    makeStatusDir: vi.fn<StartDeps["makeStatusDir"]>(() => Promise.resolve(STATUS_DIR)),
    removeDir: vi.fn<StartDeps["removeDir"]>(() => Promise.resolve()),
    setWorkspaceTitle: vi.fn<StartDeps["setWorkspaceTitle"]>(() => Promise.resolve()),
    watch,
    host: {
      probeDaemon: vi.fn<HostDeps["probeDaemon"]>(() => Promise.resolve(true)),
      addHost: vi.fn<HostDeps["addHost"]>(() => Promise.resolve({ registrationId: "hst_1" })),
      hostStatus: vi.fn<HostDeps["hostStatus"]>(() =>
        Promise.resolve({ status: "online", error: null, serverId: "srv_1" }),
      ),
    },
    notify: vi.fn<StartDeps["notify"]>(() =>
      Promise.resolve({ status: "sent", notificationId: "n-1" }),
    ),
    connectHost: connect,
    workspace: {
      createWorkspace: vi.fn<StartDeps["workspace"]["createWorkspace"]>(() =>
        Promise.reject(new Error("replaced by setUpWorkspace")),
      ),
    },
    setUpWorkspace,
    operations: createOperationStore(() => "op-1"),
    cleanup: {
      getWorkspace: vi.fn<CleanupDeps["getWorkspace"]>(() => Promise.resolve(null)),
      listTerminalIds: vi.fn<CleanupDeps["listTerminalIds"]>(() => Promise.resolve([])),
      listAgents: vi.fn<CleanupDeps["listAgents"]>(() => Promise.resolve([])),
      gitStatus: vi.fn<CleanupDeps["gitStatus"]>(() => Promise.resolve("")),
      archive: vi.fn<CleanupDeps["archive"]>(() => Promise.resolve({ error: null })),
    },
    cleanUp: vi.fn<typeof cleanUpTerminalWorkspace>(() => Promise.resolve({ kind: "archived" })),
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
      ...createCommand(STATUS_DIR, name),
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
    const deps = fakeDeps({}, { kind: "exited", code: 1 });
    const name = sandboxName(basename(repo.path), "main", fixed);

    await start(repo, deps);

    await vi.waitFor(() => expect(deps.removeDir).toHaveBeenCalledWith(STATUS_DIR));
    expect(logSpy).toHaveBeenCalledWith(`paseo-sbx: sbx env create ${name} exited with 1`);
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
    writeFileSync(join(dir, STATUS_FILE), "0\n");
    expect(await watchDeps?.readStatus()).toBe("0\n");
    expect(watchDeps?.now()).toBeGreaterThan(0);
    await expect(watchDeps?.sleep(1, new AbortController().signal)).resolves.toBeUndefined();
    await expect(watchDeps?.sleep(1000, AbortSignal.abort())).rejects.toThrow("aborted");
  });

  it("passes other read errors of the status file on to the watcher", async () => {
    const repo = createRepo();
    const dir = tempDir();
    mkdirSync(join(dir, STATUS_FILE));
    const deps = fakeDeps({ makeStatusDir: () => Promise.resolve(dir) });

    await start(repo, deps);

    const watchDeps = vi.mocked(deps.watch).mock.calls[0]?.[0];
    await expect(watchDeps?.readStatus()).rejects.toThrow("EISDIR");
  });

  it("logs and swallows a failing removal of the status directory", async () => {
    const repo = createRepo();
    const error = new Error("busy");
    const deps = fakeDeps({ removeDir: () => Promise.reject(error) }, { kind: "exited", code: 1 });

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

describe("connecting the host and the workspace", () => {
  it("creates the workspace once the host is online and reports it", async () => {
    const repo = createRepo();
    const dir = tempDir();
    const deps = fakeDeps({ makeStatusDir: () => Promise.resolve(dir) });

    const result = await start(repo, deps);
    if (result.status !== "done") {
      throw new Error(`expected done, got ${result.status}`);
    }
    const name = result.sandboxName;

    await vi.waitFor(() => expect(deps.notify).toHaveBeenCalled());
    expect(deps.setUpWorkspace).toHaveBeenCalledExactlyOnceWith(
      { sandboxName: name, serverId: "srv_1", mainCheckout: result.mainCheckout },
      deps.workspace,
    );
    expect(readFileSync(join(dir, HOST_RESULT_FILE), "utf8")).toBe(
      `The workspace for ${name} is ready in the sidebar.\n`,
    );
    expect(existsSync(join(dir, `${HOST_RESULT_FILE}.tmp`))).toBe(false);
    expect(deps.notify).toHaveBeenCalledExactlyOnceWith({
      title: "Sandbox workspace ready",
      body: `The workspace for ${name} is ready in the sidebar.`,
      key: `host-${name}`,
      open: { type: "workspace", workspaceId: "ws_1" },
    });
    expect(logSpy).toHaveBeenCalledWith(`paseo-sbx: host ${name}: online`);
    expect(logSpy).toHaveBeenCalledWith(`paseo-sbx: workspace ${name}: created ws_1`);
    expect(deps.removeDir).not.toHaveBeenCalled();
  });

  it("reports a failing workspace without an open target", async () => {
    const repo = createRepo();
    const dir = tempDir();
    const deps = fakeDeps(
      { makeStatusDir: () => Promise.resolve(dir) },
      { kind: "exited", code: 0 },
      { kind: "online", serverId: "srv_1" },
      { kind: "failed", message: "project not found" },
    );

    const result = await start(repo, deps);
    const name = result.status === "done" ? result.sandboxName : "";

    await vi.waitFor(() => expect(deps.notify).toHaveBeenCalled());
    const body =
      `${name} is connected as a Paseo host, but creating its workspace failed: ` +
      `project not found. Remove the sandbox with: sbx rm --force ${name}`;
    expect(readFileSync(join(dir, HOST_RESULT_FILE), "utf8")).toBe(`${body}\n`);
    expect(deps.notify).toHaveBeenCalledExactlyOnceWith({
      title: "Sandbox workspace failed",
      body,
      key: `host-${name}`,
    });
  });

  it("does not create the workspace when the host is not online", async () => {
    const repo = createRepo();
    const dir = tempDir();
    const deps = fakeDeps(
      { makeStatusDir: () => Promise.resolve(dir) },
      { kind: "exited", code: 0 },
      { kind: "daemon-timeout" },
    );

    const result = await start(repo, deps);
    const name = result.status === "done" ? result.sandboxName : "";

    await vi.waitFor(() => expect(deps.notify).toHaveBeenCalled());
    expect(deps.setUpWorkspace).not.toHaveBeenCalled();
    const body =
      `The Paseo daemon in ${name} did not answer within 120 s. ` +
      `Remove the sandbox with: sbx rm --force ${name}`;
    expect(readFileSync(join(dir, HOST_RESULT_FILE), "utf8")).toBe(`${body}\n`);
    expect(deps.notify).toHaveBeenCalledExactlyOnceWith({
      title: "Sandbox host failed",
      body,
      key: `host-${name}`,
    });
  });

  it("stops before the workspace when the plugin stopped after connecting", async () => {
    const repo = createRepo();
    const dir = tempDir();
    const controller = new AbortController();
    const deps = fakeDeps({
      makeStatusDir: () => Promise.resolve(dir),
      signal: controller.signal,
      connectHost: vi.fn<typeof connectHost>(() => {
        controller.abort();
        return Promise.resolve({ kind: "online", serverId: "srv_1" });
      }),
    });

    const result = await start(repo, deps);
    const name = result.status === "done" ? result.sandboxName : "";

    await vi.waitFor(() => expect(existsSync(join(dir, HOST_RESULT_FILE))).toBe(true));
    expect(readFileSync(join(dir, HOST_RESULT_FILE), "utf8")).toBe(
      `paseo-sbx stopped before ${name} was connected as a host.\n`,
    );
    expect(deps.setUpWorkspace).not.toHaveBeenCalled();
    expect(deps.notify).not.toHaveBeenCalled();
  });

  it("gives connectHost the host dependencies, a real clock and the plugin's signal", async () => {
    const repo = createRepo();
    const deps = fakeDeps({ makeStatusDir: () => Promise.resolve(tempDir()) });
    const name = sandboxName(basename(repo.path), "main", fixed);

    await start(repo, deps);

    await vi.waitFor(() => expect(deps.connectHost).toHaveBeenCalled());
    const [calledName, hostDeps, signal] = vi.mocked(deps.connectHost).mock.calls[0] ?? [];
    expect(calledName).toBe(name);
    expect(signal).toBe(deps.signal);
    expect(hostDeps?.probeDaemon).toBe(deps.host.probeDaemon);
    expect(hostDeps?.addHost).toBe(deps.host.addHost);
    expect(hostDeps?.hostStatus).toBe(deps.host.hostStatus);
    expect(hostDeps?.now()).toBeGreaterThan(0);
    await expect(hostDeps?.sleep(1000, AbortSignal.abort())).rejects.toThrow("aborted");
  });

  it("writes the terminal text but sends no notification when the plugin stopped", async () => {
    const repo = createRepo();
    const dir = tempDir();
    const deps = fakeDeps(
      { makeStatusDir: () => Promise.resolve(dir) },
      { kind: "exited", code: 0 },
      { kind: "aborted" },
    );

    await start(repo, deps);

    await vi.waitFor(() => expect(existsSync(join(dir, HOST_RESULT_FILE))).toBe(true));
    expect(readFileSync(join(dir, HOST_RESULT_FILE), "utf8")).toContain("paseo-sbx stopped");
    expect(deps.notify).not.toHaveBeenCalled();
  });

  it.each<WatchOutcome>([
    { kind: "exited", code: 1 },
    { kind: "terminal-closed" },
    { kind: "timed-out" },
    { kind: "aborted" },
  ])("does not connect a host when the watcher reports %j", async (outcome) => {
    const repo = createRepo();
    const deps = fakeDeps({}, outcome);

    await start(repo, deps);

    await vi.waitFor(() => expect(deps.removeDir).toHaveBeenCalledWith(STATUS_DIR));
    expect(deps.connectHost).not.toHaveBeenCalled();
    expect(deps.notify).not.toHaveBeenCalled();
    expect(deps.cleanUp).not.toHaveBeenCalled();
  });

  it("logs a host result that cannot be written", async () => {
    const repo = createRepo();
    const missing = join(tempDir(), "gone");
    const deps = fakeDeps({ makeStatusDir: () => Promise.resolve(missing) });

    await start(repo, deps);

    await vi.waitFor(() => expect(deps.notify).toHaveBeenCalled());
    expect(console.error).toHaveBeenCalledWith(
      `paseo-sbx: writing the host result to ${missing} failed`,
      expect.objectContaining({ code: "ENOENT" }),
    );
    expect(deps.removeDir).not.toHaveBeenCalled();
  });

  it.each(["rate_limited", "deduplicated"] as const)(
    "logs a notification that was not shown (%s)",
    async (status) => {
      const repo = createRepo();
      const deps = fakeDeps({
        makeStatusDir: () => Promise.resolve(tempDir()),
        notify: () => Promise.resolve({ status }),
      });

      const result = await start(repo, deps);
      const name = result.status === "done" ? result.sandboxName : "";

      await vi.waitFor(() =>
        expect(console.error).toHaveBeenCalledWith(
          `paseo-sbx: notification for ${name} not shown: ${status}`,
        ),
      );
    },
  );

  it("logs a failing notification", async () => {
    const repo = createRepo();
    const dir = tempDir();
    const error = new Error("rate limited");
    const deps = fakeDeps({
      makeStatusDir: () => Promise.resolve(dir),
      notify: () => Promise.reject(error),
    });

    const result = await start(repo, deps);
    const name = result.status === "done" ? result.sandboxName : "";

    await vi.waitFor(() =>
      expect(console.error).toHaveBeenCalledWith(
        `paseo-sbx: sending the notification for ${name} failed`,
        error,
      ),
    );
    expect(existsSync(join(dir, HOST_RESULT_FILE))).toBe(true);
  });
});

describe("closing the terminal and archiving the workspace", () => {
  it("writes the ready file and archives the plugin's own workspace once ready", async () => {
    const repo = createRepo();
    const dir = tempDir();
    const deps = fakeDeps({ makeStatusDir: () => Promise.resolve(dir) });

    await start(repo, deps);

    await vi.waitFor(() => expect(deps.cleanUp).toHaveBeenCalled());
    expect(readFileSync(join(dir, HOST_OK_FILE), "utf8")).toBe("");
    expect(existsSync(join(dir, HOST_RESULT_FILE))).toBe(true);
    const [cleanupDeps, input, signal] = vi.mocked(deps.cleanUp).mock.calls[0] ?? [];
    expect(input).toEqual({
      operationId: "op-1",
      workspaceId: "ws-new",
      terminalId: "term-1",
      mainCheckout: repo.path,
    });
    expect(signal).toBe(deps.signal);
    expect(cleanupDeps?.getWorkspace).toBe(deps.cleanup.getWorkspace);
    expect(cleanupDeps?.archive).toBe(deps.cleanup.archive);
    expect(cleanupDeps?.operations()).toEqual(deps.operations.snapshot());
    expect(cleanupDeps?.now()).toBeGreaterThan(0);
    await expect(cleanupDeps?.sleep(1000, AbortSignal.abort())).rejects.toThrow("aborted");
    cleanupDeps?.log("cleanup ws-new: archived");
    expect(logSpy).toHaveBeenCalledWith("paseo-sbx: cleanup ws-new: archived");
  });

  it("closes the terminal but keeps a workspace the user created", async () => {
    const repo = createRepo();
    const dir = tempDir();
    const deps = fakeDeps({
      makeStatusDir: () => Promise.resolve(dir),
      listWorkspaces: workspacesIn({ id: "ws-mine", name: "Mine", workspaceDirectory: repo.path }),
    });

    await start(repo, deps);

    await vi.waitFor(() => expect(deps.notify).toHaveBeenCalled());
    expect(existsSync(join(dir, HOST_OK_FILE))).toBe(true);
    expect(deps.cleanUp).not.toHaveBeenCalled();
  });

  it("neither closes the terminal nor archives when the workspace cannot be created", async () => {
    const repo = createRepo();
    const dir = tempDir();
    const deps = fakeDeps(
      { makeStatusDir: () => Promise.resolve(dir) },
      { kind: "exited", code: 0 },
      { kind: "online", serverId: "srv_1" },
      { kind: "failed", message: "project not found" },
    );

    await start(repo, deps);

    await vi.waitFor(() => expect(deps.notify).toHaveBeenCalled());
    expect(existsSync(join(dir, HOST_RESULT_FILE))).toBe(true);
    expect(existsSync(join(dir, HOST_OK_FILE))).toBe(false);
    expect(deps.cleanUp).not.toHaveBeenCalled();
  });

  it("neither closes the terminal nor archives when the host is not online", async () => {
    const repo = createRepo();
    const dir = tempDir();
    const deps = fakeDeps(
      { makeStatusDir: () => Promise.resolve(dir) },
      { kind: "exited", code: 0 },
      { kind: "daemon-timeout" },
    );

    await start(repo, deps);

    await vi.waitFor(() => expect(deps.notify).toHaveBeenCalled());
    expect(existsSync(join(dir, HOST_OK_FILE))).toBe(false);
    expect(deps.cleanUp).not.toHaveBeenCalled();
  });

  it("does not archive when the plugin stopped while the workspace was created", async () => {
    const repo = createRepo();
    const dir = tempDir();
    const controller = new AbortController();
    const deps = fakeDeps({
      makeStatusDir: () => Promise.resolve(dir),
      signal: controller.signal,
      setUpWorkspace: vi.fn<typeof setUpSandboxWorkspace>(() => {
        controller.abort();
        return Promise.resolve({ kind: "created", workspaceId: "ws_1" });
      }),
    });

    await start(repo, deps);

    await vi.waitFor(() => expect(existsSync(join(dir, HOST_RESULT_FILE))).toBe(true));
    expect(deps.cleanUp).not.toHaveBeenCalled();
  });

  it("logs a ready file that cannot be written and still archives", async () => {
    const repo = createRepo();
    const missing = join(tempDir(), "gone");
    const deps = fakeDeps({ makeStatusDir: () => Promise.resolve(missing) });

    await start(repo, deps);

    await vi.waitFor(() => expect(deps.cleanUp).toHaveBeenCalled());
    expect(console.error).toHaveBeenCalledWith(
      `paseo-sbx: writing the ready file to ${missing} failed`,
      expect.objectContaining({ code: "ENOENT" }),
    );
  });
});

describe("reporting the operation", () => {
  const TERMINAL = { workspaceId: "ws-new", terminalId: "term-1" };

  /** The single operation of the store, or null when there is none. */
  function current(deps: StartDeps) {
    const store = deps.operations as ReturnType<typeof createOperationStore>;
    const operations = store.snapshot();
    expect(operations.length).toBeLessThanOrEqual(1);
    return operations[0] ?? null;
  }

  it("begins in checkout with the branch from the input before the checkout runs", async () => {
    const repo = createRepo();
    const deps = fakeDeps({}, new Promise<WatchOutcome>(() => undefined));
    let atCheckout: unknown;
    const listWorkspaces = workspacesIn();
    deps.listWorkspaces = (options) => {
      atCheckout ??= current(deps);
      return listWorkspaces(options);
    };
    const input = inputFor(repo, "feature/x");

    await runStart(
      { ...input, fingerprint: await shownFingerprint(input) },
      deps,
      undefined,
      fixed,
    );

    expect(atCheckout).toMatchObject({
      id: "op-1",
      phase: "checkout",
      branch: "feature/x",
      sandboxName: null,
      terminal: null,
    });
  });

  it("drops the operation when the checkout answers stale", async () => {
    const repo = createRepo();
    const deps = fakeDeps();

    await start(repo, deps, "other");

    expect(current(deps)).toBeNull();
  });

  it("drops the operation when the terminal cannot be opened", async () => {
    const repo = createRepo();
    const deps = fakeDeps({ createTerminal: () => Promise.reject(new Error("no pty")) });

    await start(repo, deps);

    expect(current(deps)).toBeNull();
  });

  it("moves to create once the terminal is open", async () => {
    const repo = createRepo();
    const deps = fakeDeps({}, new Promise<WatchOutcome>(() => undefined));
    const name = sandboxName(basename(repo.path), "main", fixed);

    await start(repo, deps);

    expect(current(deps)).toMatchObject({
      phase: "create",
      branch: "main",
      sandboxName: name,
      terminal: TERMINAL,
      workspace: null,
      message: null,
    });
  });

  it("moves to connect after exit code 0", async () => {
    const repo = createRepo();
    let release: (outcome: HostOutcome) => void = () => undefined;
    const deps = fakeDeps({
      makeStatusDir: () => Promise.resolve(tempDir()),
      connectHost: vi.fn<typeof connectHost>(
        () => new Promise<HostOutcome>((resolve) => (release = resolve)),
      ),
    });

    await start(repo, deps);

    await vi.waitFor(() => expect(deps.connectHost).toHaveBeenCalled());
    expect(current(deps)).toMatchObject({ phase: "connect", terminal: TERMINAL });
    release({ kind: "aborted" });
  });

  it.each<WatchOutcome>([
    { kind: "exited", code: 1 },
    { kind: "terminal-closed" },
    { kind: "timed-out" },
  ])("fails with the log text when the watcher reports %j", async (outcome) => {
    const repo = createRepo();
    const deps = fakeDeps({}, outcome);
    const name = sandboxName(basename(repo.path), "main", fixed);

    await start(repo, deps);

    await vi.waitFor(() => expect(current(deps)?.phase).toBe("failed"));
    expect(current(deps)).toMatchObject({
      sandboxName: name,
      terminal: TERMINAL,
      message: describeOutcome(name, outcome),
    });
  });

  it.each<HostOutcome>([
    { kind: "not-online", status: "offline", error: "refused" },
    { kind: "daemon-timeout" },
    { kind: "add-failed", message: "bad" },
  ])("fails with the terminal text when connecting reports %j", async (hostOutcome) => {
    const repo = createRepo();
    const deps = fakeDeps(
      { makeStatusDir: () => Promise.resolve(tempDir()) },
      { kind: "exited", code: 0 },
      hostOutcome,
    );
    const name = sandboxName(basename(repo.path), "main", fixed);

    await start(repo, deps);

    await vi.waitFor(() => expect(current(deps)?.phase).toBe("failed"));
    expect(current(deps)?.message).toBe(describeHostOutcome(name, hostOutcome).terminal);
  });

  it("fails with the terminal text when the workspace cannot be created", async () => {
    const repo = createRepo();
    const failed: WorkspaceOutcome = { kind: "failed", message: "boom" };
    const deps = fakeDeps(
      { makeStatusDir: () => Promise.resolve(tempDir()) },
      { kind: "exited", code: 0 },
      { kind: "online", serverId: "srv_1" },
      failed,
    );
    const name = sandboxName(basename(repo.path), "main", fixed);

    await start(repo, deps);

    await vi.waitFor(() => expect(current(deps)?.phase).toBe("failed"));
    expect(current(deps)).toMatchObject({
      workspace: null,
      message: describeWorkspaceOutcome(name, failed).terminal,
    });
  });

  it("is ready with the sandbox workspace once it was created", async () => {
    const repo = createRepo();
    const deps = fakeDeps({ makeStatusDir: () => Promise.resolve(tempDir()) });

    await start(repo, deps);

    await vi.waitFor(() => expect(current(deps)?.phase).toBe("ready"));
    expect(current(deps)).toMatchObject({
      terminal: TERMINAL,
      workspace: { workspaceId: "ws_1", serverId: "srv_1" },
      message: null,
    });
    expect(current(deps)?.finishedSeq).not.toBeNull();
  });

  it("changes nothing after the watcher was aborted", async () => {
    const repo = createRepo();
    const deps = fakeDeps({}, { kind: "aborted" });

    await start(repo, deps);

    await vi.waitFor(() => expect(deps.removeDir).toHaveBeenCalledWith(STATUS_DIR));
    expect(current(deps)?.phase).toBe("create");
  });

  it("changes nothing after connecting was aborted", async () => {
    const repo = createRepo();
    const dir = tempDir();
    const deps = fakeDeps(
      { makeStatusDir: () => Promise.resolve(dir) },
      { kind: "exited", code: 0 },
      { kind: "aborted" },
    );

    await start(repo, deps);

    await vi.waitFor(() => expect(existsSync(join(dir, HOST_RESULT_FILE))).toBe(true));
    expect(current(deps)?.phase).toBe("connect");
  });

  it("changes nothing when the plugin stopped while the workspace was created", async () => {
    const repo = createRepo();
    const dir = tempDir();
    const controller = new AbortController();
    const deps = fakeDeps({
      makeStatusDir: () => Promise.resolve(dir),
      signal: controller.signal,
      setUpWorkspace: vi.fn<typeof setUpSandboxWorkspace>(() => {
        controller.abort();
        return Promise.resolve({ kind: "created", workspaceId: "ws_1" });
      }),
    });

    await start(repo, deps);

    await vi.waitFor(() => expect(existsSync(join(dir, HOST_RESULT_FILE))).toBe(true));
    expect(current(deps)?.phase).toBe("connect");
  });
});
