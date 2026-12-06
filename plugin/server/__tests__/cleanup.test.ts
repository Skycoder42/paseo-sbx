import { describe, expect, it } from "vitest";
import type { Operation } from "../../shared/operations";
import {
  type AgentEntry,
  type CleanupDeps,
  type CleanupInput,
  cleanUpTerminalWorkspace,
  isEmptyTerminalWorkspace,
  type ListAgents,
  listAgentEntries,
} from "../cleanup";
import { TERMINAL_WORKSPACE_METADATA, type WorkspaceEntry } from "../workspaces";

const POLL_MS = 1000;
const TIMEOUT_MS = 30_000;
const INPUT: CleanupInput = {
  operationId: "op_1",
  workspaceId: "ws_1",
  terminalId: "term_1",
  mainCheckout: "/repo",
};

const MARKED: WorkspaceEntry = {
  id: "ws_1",
  name: "[sbx-create] my-app-main-k3f9",
  workspaceDirectory: "/repo",
  archivingAt: null,
  metadata: TERMINAL_WORKSPACE_METADATA,
};

function operation(patch: Partial<Operation>): Operation {
  return {
    id: "op_2",
    seq: 1,
    finishedSeq: null,
    phase: "create",
    branch: "main",
    sandboxName: "other",
    terminal: null,
    workspace: null,
    message: null,
    ...patch,
  };
}

const OWN_READY = operation({
  id: "op_1",
  phase: "ready",
  terminal: { workspaceId: "ws_1", terminalId: "term_1" },
});

function settle<T>(value: T | Error): Promise<T> {
  return value instanceof Error ? Promise.reject(value) : Promise.resolve(value);
}

interface FakeOptions {
  workspace?: WorkspaceEntry | null | Error;
  /** Terminal lists in order; the last one repeats. An Error is thrown. */
  terminals?: (string[] | Error)[];
  agents?: AgentEntry[] | Error;
  status?: string | Error;
  operations?: Operation[];
  archive?: { error: string | null } | Error;
  /** Aborts this controller during the given sleep (1-based). */
  abortOnSleep?: { controller: AbortController; sleep: number };
  /** Aborts this controller while the workspace is read. */
  abortOnCheck?: AbortController;
}

function fakeDeps({
  workspace = MARKED,
  terminals = [[]],
  agents = [],
  status = "",
  operations = [OWN_READY],
  archive = { error: null },
  abortOnSleep,
  abortOnCheck,
}: FakeOptions = {}) {
  let clock = 0;
  let terminalCount = 0;
  let sleeps = 0;
  const archived: string[] = [];
  const logs: string[] = [];
  const deps: CleanupDeps = {
    getWorkspace: () => {
      abortOnCheck?.abort();
      return settle(workspace);
    },
    listTerminalIds: () =>
      settle(terminals[Math.min(terminalCount++, terminals.length - 1)] as string[] | Error),
    listAgents: () => settle(agents),
    gitStatus: () => settle(status),
    operations: () => operations,
    archive: (id) => {
      archived.push(id);
      return settle(archive);
    },
    sleep: (ms, signal) => {
      sleeps += 1;
      if (abortOnSleep?.sleep === sleeps) {
        abortOnSleep.controller.abort();
      }
      if (signal.aborted) {
        return Promise.reject(new Error("aborted"));
      }
      clock += ms;
      return Promise.resolve();
    },
    now: () => clock,
    log: (message) => logs.push(message),
  };
  return { deps, archived, logs, sleeps: () => sleeps };
}

function cleanUp(deps: CleanupDeps, signal = new AbortController().signal) {
  return cleanUpTerminalWorkspace(deps, INPUT, signal, {
    pollMs: POLL_MS,
    timeoutMs: TIMEOUT_MS,
  });
}

describe("isEmptyTerminalWorkspace", () => {
  it("is empty when marked and nothing else uses it", async () => {
    expect(await isEmptyTerminalWorkspace(fakeDeps().deps, INPUT)).toBeNull();
  });

  it.each<[string, FakeOptions, string]>([
    ["the workspace is gone", { workspace: null }, "gone"],
    ["the workspace has no marker", { workspace: { ...MARKED, metadata: null } }, "unmarked"],
    [
      "the marker has another role",
      { workspace: { ...MARKED, metadata: { "paseo-sbx": { role: "other" } } } },
      "unmarked",
    ],
    [
      "the workspace is being archived",
      { workspace: { ...MARKED, archivingAt: "2026-12-06T10:00:00Z" } },
      "archiving",
    ],
    ["another terminal is open", { terminals: [["term_2"]] }, "terminals"],
    ["an agent works in it", { agents: [{ workspaceId: "ws_1", archivedAt: null }] }, "agents"],
    ["the main checkout has changes", { status: "?? notes.txt\n" }, "git-changes"],
    [
      "another operation checks out",
      { operations: [OWN_READY, operation({ phase: "checkout" })] },
      "operations",
    ],
    [
      "another operation creates a sandbox in it",
      {
        operations: [
          OWN_READY,
          operation({ phase: "create", terminal: { workspaceId: "ws_1", terminalId: "term_2" } }),
        ],
      },
      "operations",
    ],
    [
      "another operation connects a sandbox from it",
      {
        operations: [
          OWN_READY,
          operation({ phase: "connect", terminal: { workspaceId: "ws_1", terminalId: "term_2" } }),
        ],
      },
      "operations",
    ],
  ])("keeps the workspace when %s", async (_case, options, reason) => {
    expect(await isEmptyTerminalWorkspace(fakeDeps(options).deps, INPUT)).toBe(reason);
  });

  it("ignores archived agents and agents of other workspaces", async () => {
    const { deps } = fakeDeps({
      agents: [
        { workspaceId: "ws_1", archivedAt: "2026-12-06T10:00:00Z" },
        { workspaceId: "ws_2", archivedAt: null },
        { workspaceId: null, archivedAt: null },
      ],
    });
    expect(await isEmptyTerminalWorkspace(deps, INPUT)).toBeNull();
  });

  it("ignores finished operations and running ones in other workspaces", async () => {
    const { deps } = fakeDeps({
      operations: [
        OWN_READY,
        operation({ phase: "ready", terminal: { workspaceId: "ws_1", terminalId: "term_2" } }),
        operation({ phase: "failed", terminal: { workspaceId: "ws_1", terminalId: "term_3" } }),
        operation({ phase: "create", terminal: { workspaceId: "ws_2", terminalId: "term_4" } }),
        operation({ phase: "connect", terminal: null }),
      ],
    });
    expect(await isEmptyTerminalWorkspace(deps, INPUT)).toBeNull();
  });

  it("does not count its own operation", async () => {
    const { deps } = fakeDeps({ operations: [{ ...OWN_READY, phase: "connect" }] });
    expect(await isEmptyTerminalWorkspace(deps, INPUT)).toBeNull();
  });

  it.each<[string, FakeOptions]>([
    ["reading the workspace", { workspace: new Error("boom") }],
    ["listing terminals", { terminals: [new Error("boom")] }],
    ["listing agents", { agents: new Error("boom") }],
    ["git status", { status: new Error("boom") }],
  ])("counts a failure in %s as not empty and logs it", async (_case, options) => {
    const fake = fakeDeps(options);
    expect(await isEmptyTerminalWorkspace(fake.deps, INPUT)).toBe("query-failed");
    expect(fake.logs).toEqual(["cleanup ws_1: query failed: boom"]);
  });
});

describe("cleanUpTerminalWorkspace", () => {
  it("archives the workspace once the terminal closed", async () => {
    const fake = fakeDeps({ terminals: [["term_1"], ["term_1"], []] });

    expect(await cleanUp(fake.deps)).toEqual({ kind: "archived" });
    expect(fake.archived).toEqual(["ws_1"]);
    expect(fake.sleeps()).toBe(2);
    expect(fake.logs).toEqual(["cleanup ws_1: archived"]);
  });

  it("archives at once when the terminal is already gone", async () => {
    const fake = fakeDeps();

    expect(await cleanUp(fake.deps)).toEqual({ kind: "archived" });
    expect(fake.sleeps()).toBe(0);
  });

  it("keeps an unmarked workspace", async () => {
    const fake = fakeDeps({ workspace: { ...MARKED, metadata: null } });

    expect(await cleanUp(fake.deps)).toEqual({ kind: "kept", reason: "unmarked" });
    expect(fake.archived).toEqual([]);
    expect(fake.logs).toEqual(["cleanup ws_1: kept (unmarked)"]);
  });

  it("keeps a workspace that is not empty", async () => {
    const fake = fakeDeps({ status: " M README.md\n" });

    expect(await cleanUp(fake.deps)).toEqual({ kind: "kept", reason: "git-changes" });
    expect(fake.archived).toEqual([]);
  });

  it("keeps the workspace when the terminal is still open after 30 s", async () => {
    const fake = fakeDeps({ terminals: [["term_1"]] });

    expect(await cleanUp(fake.deps)).toEqual({ kind: "kept", reason: "terminal-open" });
    expect(fake.sleeps()).toBe(TIMEOUT_MS / POLL_MS);
    expect(fake.archived).toEqual([]);
    expect(fake.logs).toEqual(["cleanup ws_1: kept (terminal-open)"]);
  });

  it("keeps polling while listing terminals fails", async () => {
    const fake = fakeDeps({ terminals: [new Error("boom"), []] });

    expect(await cleanUp(fake.deps)).toEqual({ kind: "archived" });
    expect(fake.sleeps()).toBe(1);
  });

  it("keeps the workspace when a query of the check fails", async () => {
    const fake = fakeDeps({ agents: new Error("boom") });

    expect(await cleanUp(fake.deps)).toEqual({ kind: "kept", reason: "query-failed" });
    expect(fake.archived).toEqual([]);
    expect(fake.logs).toEqual([
      "cleanup ws_1: query failed: boom",
      "cleanup ws_1: kept (query-failed)",
    ]);
  });

  it("logs an archive error without throwing", async () => {
    const fake = fakeDeps({ archive: { error: "workspace busy" } });

    expect(await cleanUp(fake.deps)).toEqual({
      kind: "archive-failed",
      message: "workspace busy",
    });
    expect(fake.logs).toEqual(["cleanup ws_1: archiving failed: workspace busy"]);
  });

  it("logs a throwing archive without throwing", async () => {
    const fake = fakeDeps({ archive: new Error("connection closed") });

    expect(await cleanUp(fake.deps)).toEqual({
      kind: "archive-failed",
      message: "connection closed",
    });
    expect(fake.logs).toEqual(["cleanup ws_1: archiving failed: connection closed"]);
  });

  it("does nothing when aborted before it starts", async () => {
    const controller = new AbortController();
    controller.abort();
    const fake = fakeDeps();

    expect(await cleanUp(fake.deps, controller.signal)).toEqual({ kind: "aborted" });
    expect(fake.archived).toEqual([]);
    expect(fake.logs).toEqual([]);
  });

  it("does nothing when aborted while waiting for the terminal", async () => {
    const controller = new AbortController();
    const fake = fakeDeps({ terminals: [["term_1"]], abortOnSleep: { controller, sleep: 2 } });

    expect(await cleanUp(fake.deps, controller.signal)).toEqual({ kind: "aborted" });
    expect(fake.archived).toEqual([]);
    expect(fake.logs).toEqual([]);
  });

  it("does not archive when aborted during the check", async () => {
    const controller = new AbortController();
    const fake = fakeDeps({ abortOnCheck: controller });

    expect(await cleanUp(fake.deps, controller.signal)).toEqual({ kind: "aborted" });
    expect(fake.archived).toEqual([]);
  });
});

describe("listAgentEntries", () => {
  it("reads every page, background and internal agents included", async () => {
    const calls: Parameters<ListAgents>[0][] = [];
    const list: ListAgents = (options) => {
      calls.push(options);
      return Promise.resolve(
        options.page.cursor === undefined
          ? {
              entries: [{ agent: { workspaceId: "ws_1", archivedAt: null } }],
              pageInfo: { nextCursor: "c2", hasMore: true },
            }
          : {
              entries: [{ agent: {} }, { agent: { workspaceId: "ws_2", archivedAt: "2026" } }],
              pageInfo: { nextCursor: null, hasMore: false },
            },
      );
    };

    expect(await listAgentEntries(list)).toEqual([
      { workspaceId: "ws_1", archivedAt: null },
      { workspaceId: null, archivedAt: null },
      { workspaceId: "ws_2", archivedAt: "2026" },
    ]);
    const filter = { includeArchived: false, includeBackground: true, includeInternal: true };
    expect(calls).toEqual([
      { filter, page: { limit: 200 } },
      { filter, page: { limit: 200, cursor: "c2" } },
    ]);
  });

  it("stops when a page has more but no cursor", async () => {
    const list: ListAgents = () =>
      Promise.resolve({ entries: [], pageInfo: { nextCursor: null, hasMore: true } });

    expect(await listAgentEntries(list)).toEqual([]);
  });

  it("passes a failing query on", async () => {
    await expect(listAgentEntries(() => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
  });
});
