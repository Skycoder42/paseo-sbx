/**
 * Archives the plugin's own workspace in the main checkout once the sandbox is ready and the
 * workspace is otherwise empty. Paseo 0.18.2 cannot delete a workspace, only archive it; the
 * files in the main checkout stay as they are. A workspace without the plugin's marker is never
 * touched, and any query that fails counts as "not empty".
 */

import type { Operation } from "../shared/operations";
import { isTerminalWorkspace, type WorkspaceEntry } from "./workspaces";

export interface CleanupInput {
  /** The operation that just became ready; it does not count as another one. */
  operationId: string;
  workspaceId: string;
  /** The sbx-create terminal, which closes itself on success. */
  terminalId: string;
  mainCheckout: string;
}

export interface AgentEntry {
  workspaceId: string | null;
  archivedAt: string | null;
}

/** One page of `context.paseo.agents.list`, reduced to the fields read here. */
export interface AgentPage {
  entries: readonly { agent: { workspaceId?: string | null; archivedAt?: string | null } }[];
  pageInfo: { nextCursor: string | null; hasMore: boolean };
}

/** The subset of `context.paseo.agents.list` this plugin uses. */
export type ListAgents = (options: {
  filter: { includeArchived: boolean; includeBackground: boolean; includeInternal: boolean };
  page: { limit: number; cursor?: string };
}) => Promise<AgentPage>;

/** The largest page the daemon accepts. */
const PAGE_LIMIT = 200;

/**
 * All agents that are not archived, background and internal ones included: an agent the user does
 * not see still works in its workspace. Throws if the daemon query fails.
 */
export async function listAgentEntries(list: ListAgents): Promise<AgentEntry[]> {
  const agents: AgentEntry[] = [];
  let cursor: string | undefined;
  do {
    // Pages depend on the previous cursor, so they cannot be fetched in parallel.
    // oxlint-disable-next-line no-await-in-loop
    const page = await list({
      filter: { includeArchived: false, includeBackground: true, includeInternal: true },
      page: cursor === undefined ? { limit: PAGE_LIMIT } : { limit: PAGE_LIMIT, cursor },
    });
    agents.push(
      ...page.entries.map(({ agent }) => ({
        workspaceId: agent.workspaceId ?? null,
        archivedAt: agent.archivedAt ?? null,
      })),
    );
    cursor = page.pageInfo.hasMore ? (page.pageInfo.nextCursor ?? undefined) : undefined;
  } while (cursor !== undefined);
  return agents;
}

export interface CleanupDeps {
  /** The workspace, or null when the daemon does not know it (any more). */
  getWorkspace(workspaceId: string): Promise<WorkspaceEntry | null>;
  /** The ids of the terminals that belong to the workspace. */
  listTerminalIds(workspaceId: string): Promise<string[]>;
  /** All agents of the daemon; the check filters them itself. */
  listAgents(): Promise<AgentEntry[]>;
  /** `git status --porcelain --untracked-files=normal` in the main checkout. */
  gitStatus(mainCheckout: string): Promise<string>;
  /** The plugin's operations right now. */
  operations(): Operation[];
  archive(workspaceId: string): Promise<{ error: string | null }>;
  /** Waits `ms`; rejects when `signal` aborts. */
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  now(): number;
  log(message: string): void;
}

/** Why a workspace is not empty; `null` from `isEmptyTerminalWorkspace` means it is. */
export type KeepReason =
  | "gone"
  | "unmarked"
  | "archiving"
  | "terminals"
  | "agents"
  | "git-changes"
  | "operations"
  | "query-failed";

export type CleanupOutcome =
  | { kind: "archived" }
  | { kind: "kept"; reason: KeepReason | "terminal-open" }
  | { kind: "archive-failed"; message: string }
  | { kind: "aborted" };

const POLL_MS = 1000;
const TERMINAL_TIMEOUT_MS = 30_000;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Whether another operation may still need the workspace or the main checkout. */
function blocksCleanup(operation: Operation, input: CleanupInput): boolean {
  if (operation.id === input.operationId) {
    return false;
  }
  switch (operation.phase) {
    // A checkout switches the branch of the main checkout and may open a terminal here next.
    case "checkout":
      return true;
    case "create":
    case "connect":
      return operation.terminal?.workspaceId === input.workspaceId;
    default:
      return false;
  }
}

/**
 * Checks once whether the workspace can be archived: it carries the plugin's marker, is not being
 * archived, has no terminal, no agent that is not archived, no changes in the main checkout and no
 * other operation that needs it. Returns null if so, else the first reason it is kept.
 */
export async function isEmptyTerminalWorkspace(
  deps: CleanupDeps,
  input: CleanupInput,
): Promise<KeepReason | null> {
  try {
    const workspace = await deps.getWorkspace(input.workspaceId);
    if (workspace === null) {
      return "gone";
    }
    if (!isTerminalWorkspace(workspace)) {
      return "unmarked";
    }
    if (workspace.archivingAt !== undefined && workspace.archivingAt !== null) {
      return "archiving";
    }
    if ((await deps.listTerminalIds(input.workspaceId)).length > 0) {
      return "terminals";
    }
    const agents = await deps.listAgents();
    if (
      agents.some((agent) => agent.workspaceId === input.workspaceId && agent.archivedAt === null)
    ) {
      return "agents";
    }
    if ((await deps.gitStatus(input.mainCheckout)).trim() !== "") {
      return "git-changes";
    }
    if (deps.operations().some((operation) => blocksCleanup(operation, input))) {
      return "operations";
    }
    return null;
  } catch (error) {
    deps.log(`cleanup ${input.workspaceId}: query failed: ${errorMessage(error)}`);
    return "query-failed";
  }
}

/**
 * Waits until `terminalId` is gone (every second, at most 30 s), then checks the workspace once
 * and archives it if it is empty. Logs what happened. Never throws.
 */
export async function cleanUpTerminalWorkspace(
  deps: CleanupDeps,
  input: CleanupInput,
  signal: AbortSignal,
  options: { pollMs?: number; timeoutMs?: number } = {},
): Promise<CleanupOutcome> {
  const outcome = await run(deps, input, signal, options);
  const subject = `cleanup ${input.workspaceId}`;
  switch (outcome.kind) {
    case "archived":
      deps.log(`${subject}: archived`);
      break;
    case "kept":
      deps.log(`${subject}: kept (${outcome.reason})`);
      break;
    case "archive-failed":
      deps.log(`${subject}: archiving failed: ${outcome.message}`);
      break;
    case "aborted":
      break;
  }
  return outcome;
}

async function run(
  deps: CleanupDeps,
  input: CleanupInput,
  signal: AbortSignal,
  options: { pollMs?: number; timeoutMs?: number },
): Promise<CleanupOutcome> {
  const pollMs = options.pollMs ?? POLL_MS;
  const timeoutMs = options.timeoutMs ?? TERMINAL_TIMEOUT_MS;
  const start = deps.now();
  for (;;) {
    if (signal.aborted) {
      return { kind: "aborted" };
    }
    // Each poll depends on the previous one having found the terminal.
    // oxlint-disable-next-line no-await-in-loop
    const open = await deps
      .listTerminalIds(input.workspaceId)
      .then((ids) => ids.includes(input.terminalId))
      // A failing query proves nothing; the check below asks again.
      .catch(() => true);
    if (!open) {
      break;
    }
    if (deps.now() - start >= timeoutMs) {
      return { kind: "kept", reason: "terminal-open" };
    }
    try {
      // oxlint-disable-next-line no-await-in-loop
      await deps.sleep(pollMs, signal);
    } catch {
      if (signal.aborted) {
        return { kind: "aborted" };
      }
    }
  }

  const reason = await isEmptyTerminalWorkspace(deps, input);
  if (signal.aborted) {
    return { kind: "aborted" };
  }
  if (reason !== null) {
    return { kind: "kept", reason };
  }
  try {
    const { error } = await deps.archive(input.workspaceId);
    return error === null ? { kind: "archived" } : { kind: "archive-failed", message: error };
  } catch (error) {
    return { kind: "archive-failed", message: errorMessage(error) };
  }
}
