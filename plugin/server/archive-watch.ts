/**
 * Detects that the workspace of a sandbox was archived (M16).
 *
 * Archiving is a soft delete on the daemon in the sandbox: it sets `archivedAt` in that daemon's
 * workspace registry, and neither the SDK nor the CLI show archived workspaces. The Mac plugin
 * therefore reads the registry over SSH and decides from it, together with `sbx ls`, which state
 * a sandbox is in. Only a readable registry of the expected daemon with a marked entry that has
 * `archivedAt` yields `archived`.
 */

import type { PluginNotificationOpenTarget } from "@getpaseo/plugin/server";
import { HOST_SETTINGS_SCREEN } from "../shared/removed-hosts";
import { HOST_METADATA_KEY } from "./host";
import {
  describeOrphanRemoval,
  goneSandboxes,
  type OrphanHost,
  type OrphanOutcome,
  selectOrphans,
} from "./orphan-hosts";
import {
  describeRemoval,
  type Notification,
  type RemovalDeps,
  type RemovalOutcome,
  removeArchivedSandbox,
} from "./sandbox-removal";

export type SandboxState =
  | {
      kind: "archived";
      workspaceId: string;
      archivedAt: string;
      /** The main checkout on the Mac, shared by all marked workspaces; `null` if unclear. */
      cwd: string | null;
      /** The host to remove together with the sandbox (M17). */
      registrationId: string;
      /** The id the app knows the host by; `null` if it never connected. */
      serverId: string | null;
    }
  | { kind: "active"; workspaceId: string }
  | { kind: "stopped"; status: string }
  | {
      kind: "gone";
      /** The host to remove once the sandbox stays gone (M18). */
      registrationId: string;
      serverId: string | null;
      hostStatus: string;
    }
  | { kind: "unreachable"; reason: string }
  | { kind: "state-lost"; reason: string }
  | { kind: "creating" };

/** A Paseo host the plugin registered for a sandbox. */
export interface SandboxHost {
  sandboxName: string;
  registrationId: string;
  serverId: string | null;
  /** Paseo's connection status of the host (`online`, `connecting`, …); `unknown` if missing. */
  hostStatus: string;
}

/** The fields of a `paseo.hosts.list()` entry read here. */
export interface HostEntry {
  registrationId: string;
  serverId?: string | null;
  status?: string | null;
  metadata?: Readonly<Record<string, string>> | null;
}

/** The subset of `context.paseo.hosts` used to list and remove the hosts. */
export interface HostList {
  list(): Promise<{ hosts: readonly HostEntry[] }>;
  remove(registrationId: string): Promise<void>;
}

/** The sandboxes from `sbx ls`, name → status; `ok: false` when it failed. */
export type SandboxList = { ok: true; status: Map<string, string> } | { ok: false; reason: string };

/** The answer of the SSH query in a sandbox. */
export type RemoteRead =
  | { kind: "ok"; serverId: string | null; registry: string }
  | { kind: "no-registry" }
  | { kind: "failed"; reason: string };

const WORKSPACE_METADATA_KEY = "paseo-sbx";
const SERVER_ID_PREFIX = "server-id";
const ONLINE = "online";

/**
 * The hosts marked as sandbox hosts, one per sandbox name. Of several hosts for the same name
 * the first one with a `serverId` wins, else the first one.
 */
export function selectSandboxHosts(entries: readonly HostEntry[]): SandboxHost[] {
  const byName = new Map<string, SandboxHost>();
  for (const entry of entries) {
    const sandboxName = entry.metadata?.[HOST_METADATA_KEY];
    if (typeof sandboxName !== "string" || sandboxName.length === 0) {
      continue;
    }
    const serverId = nonEmpty(entry.serverId);
    const known = byName.get(sandboxName);
    if (known === undefined || (known.serverId === null && serverId !== null)) {
      byName.set(sandboxName, {
        sandboxName,
        registrationId: entry.registrationId,
        serverId,
        hostStatus: entry.status || "unknown",
      });
    }
  }
  return [...byName.values()];
}

/** Parses `sbx ls --json` into name → status, or `null` if it is not an array. */
export function parseSandboxList(json: string): Map<string, string> | null {
  const document = parseJson(json);
  if (!Array.isArray(document)) {
    return null;
  }
  const status = new Map<string, string>();
  for (const entry of document) {
    if (isRecord(entry) && typeof entry.name === "string" && typeof entry.status === "string") {
      status.set(entry.name, entry.status);
    }
  }
  return status;
}

/** The state of the sbx daemon from `sbx daemon status --json`. */
export type DaemonStatus = { running: true } | { running: false; status: string };

/**
 * Parses `sbx daemon status --json` (`{"status": "running" | "stopped", …}`), or `null` if it
 * has no string `status`. Any status other than `running` counts as not running.
 */
export function parseDaemonStatus(json: string): DaemonStatus | null {
  const document = parseJson(json);
  if (!isRecord(document) || typeof document.status !== "string") {
    return null;
  }
  return document.status === "running"
    ? { running: true }
    : { running: false, status: document.status };
}

/**
 * Splits the output of the remote query: the first line is `server-id <id>` (empty id when the
 * file is missing), the rest is the registry.
 */
export function parseRemoteOutput(stdout: string): { serverId: string | null; registry: string } {
  const newline = stdout.indexOf("\n");
  const first = newline === -1 ? stdout : stdout.slice(0, newline);
  const registry = newline === -1 ? "" : stdout.slice(newline + 1);
  const serverId = first.startsWith(SERVER_ID_PREFIX)
    ? nonEmpty(first.slice(SERVER_ID_PREFIX.length).trim())
    : null;
  return { serverId, registry };
}

/**
 * Rows 1–4a of the decision table: the state without asking the sandbox, or `null` when the
 * sandbox runs and must be asked. Never asks for a stopped sandbox, since SSH would wake it, nor
 * for one whose host Paseo cannot reach right now, since SSH would only compete with Paseo's
 * reconnect for the same sbx proxy.
 */
export function classifyLocal(input: {
  host: SandboxHost;
  creating: boolean;
  list: SandboxList;
}): SandboxState | null {
  if (input.creating) {
    return { kind: "creating" };
  }
  if (!input.list.ok) {
    return { kind: "unreachable", reason: input.list.reason };
  }
  const status = input.list.status.get(input.host.sandboxName);
  if (status === undefined) {
    return {
      kind: "gone",
      registrationId: input.host.registrationId,
      serverId: input.host.serverId,
      hostStatus: input.host.hostStatus,
    };
  }
  if (status !== "running") {
    return { kind: "stopped", status };
  }
  if (input.host.hostStatus !== ONLINE) {
    return { kind: "unreachable", reason: `host ${input.host.hostStatus}` };
  }
  return null;
}

/** Rows 5–11 of the decision table: the state from the answer of a running sandbox. */
export function classifyRemote(host: SandboxHost, remote: RemoteRead): SandboxState {
  if (remote.kind === "failed") {
    return { kind: "unreachable", reason: remote.reason };
  }
  if (remote.kind === "no-registry") {
    return { kind: "state-lost", reason: "no workspace registry" };
  }
  const registry = parseJson(remote.registry);
  if (!Array.isArray(registry)) {
    return { kind: "unreachable", reason: "workspace registry not readable" };
  }
  if (remote.serverId !== null && host.serverId !== null && remote.serverId !== host.serverId) {
    return {
      kind: "state-lost",
      reason: `daemon id ${remote.serverId} != host ${host.serverId}`,
    };
  }
  const marked = registry.flatMap((entry: unknown) => {
    const record = markedEntry(entry, host.sandboxName);
    return record === null ? [] : [record];
  });
  if (marked.length === 0) {
    return { kind: "state-lost", reason: "no workspace marked for this sandbox" };
  }
  const active = marked.find((record) => record.archivedAt === null);
  if (active !== undefined) {
    return { kind: "active", workspaceId: active.workspaceId };
  }
  const [archived] = marked as [MarkedEntry & { archivedAt: string }];
  const cwds = new Set(marked.map((record) => record.cwd));
  return {
    kind: "archived",
    workspaceId: archived.workspaceId,
    archivedAt: archived.archivedAt,
    cwd: cwds.size === 1 ? archived.cwd : null,
    registrationId: host.registrationId,
    serverId: host.serverId,
  };
}

/** The whole decision table; `remote` is only read when rows 1–4a do not decide. */
export function classify(input: {
  host: SandboxHost;
  creating: boolean;
  list: SandboxList;
  remote: RemoteRead;
}): SandboxState {
  return (
    classifyLocal({ host: input.host, creating: input.creating, list: input.list }) ??
    classifyRemote(input.host, input.remote)
  );
}

/** One log line for a sandbox, e.g. `my-app-main-k3f9: archived (wks_1, 2026-12-06T13:56:29Z)`. */
export function describeState(sandboxName: string, state: SandboxState): string {
  const detail = stateDetail(state);
  return `${sandboxName}: ${state.kind}${detail === null ? "" : ` (${detail})`}`;
}

function stateDetail(state: SandboxState): string | null {
  switch (state.kind) {
    case "archived":
      return `${state.workspaceId}, ${state.archivedAt}`;
    case "active":
      return state.workspaceId;
    case "stopped":
      return state.status;
    case "unreachable":
    case "state-lost":
      return state.reason;
    case "gone":
    case "creating":
      return null;
  }
}

interface MarkedEntry {
  workspaceId: string;
  /** `null` while the workspace is active. */
  archivedAt: string | null;
  /** The path of the clone, the same as the main checkout on the Mac; `null` if missing. */
  cwd: string | null;
}

/** A registry entry of the sandbox workspace for `sandboxName`, or `null` for any other entry. */
function markedEntry(entry: unknown, sandboxName: string): MarkedEntry | null {
  if (!isRecord(entry) || typeof entry.workspaceId !== "string" || !isRecord(entry.metadata)) {
    return null;
  }
  const marker = entry.metadata[WORKSPACE_METADATA_KEY];
  if (!isRecord(marker) || marker.role !== "sandbox" || marker.sandbox !== sandboxName) {
    return null;
  }
  const archivedAt = typeof entry.archivedAt === "string" ? nonEmpty(entry.archivedAt) : null;
  const cwd = typeof entry.cwd === "string" ? nonEmpty(entry.cwd) : null;
  return { workspaceId: entry.workspaceId, archivedAt, cwd };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function nonEmpty(value: string | null | undefined): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const INTERVAL_MS = 60_000;

/** A tap opens the host list, where the user removes a host the app keeps (Paseo bug #8862). */
const HOST_SETTINGS: PluginNotificationOpenTarget = {
  type: "screen",
  screenId: HOST_SETTINGS_SCREEN,
};

/** What the watch needs from the outside; the queries never throw (see `archive-probe.ts`). */
export interface ArchiveWatchDeps {
  listSandboxHosts(
    hosts: HostList,
  ): Promise<{ ok: true; hosts: SandboxHost[] } | { ok: false; reason: string }>;
  listSandboxes(): Promise<SandboxList>;
  readSandbox(name: string): Promise<RemoteRead>;
  /** Sandbox names with an operation in checkout, create or connect. */
  busySandboxes(): Set<string>;
  /** The commands that remove an archived sandbox (M17). */
  removal: RemovalDeps;
  notify(
    notification: Notification & { key: string; open?: PluginNotificationOpenTarget },
  ): Promise<{ status: string }>;
  /**
   * Remembers a host removed from the daemon, with its sandbox (M17) or after it (M18), which the
   * app keeps until the user removes it (Paseo bug #8862).
   */
  hostRemoved(host: { sandboxName: string; serverId: string }): Promise<void>;
  log(message: string): void;
  /** Waits `ms`; rejects when `signal` aborts. */
  sleep(ms: number, signal: AbortSignal): Promise<void>;
}

/** The result of one pass: the state per sandbox name, or why the pass failed as a whole. */
export type ReconcileResult = Map<string, SandboxState> | { failed: string };

/**
 * One pass over all sandbox hosts. Runs `sbx ls` once and asks over SSH only the sandboxes that
 * run, have no operation in progress and an online host. The SSH queries run one after the other,
 * so a pass adds at most one sbx proxy at a time; after `signal` aborts no further one starts.
 * Without hosts it runs nothing.
 */
export async function reconcile(
  deps: ArchiveWatchDeps,
  hosts: HostList,
  signal?: AbortSignal,
): Promise<ReconcileResult> {
  const listed = await deps.listSandboxHosts(hosts);
  if (!listed.ok) {
    return { failed: listed.reason };
  }
  if (listed.hosts.length === 0) {
    return new Map();
  }
  const list = await deps.listSandboxes();
  const busy = deps.busySandboxes();
  const states = new Map<string, SandboxState>();
  for (const host of listed.hosts) {
    const local = classifyLocal({ host, creating: busy.has(host.sandboxName), list });
    if (local !== null) {
      states.set(host.sandboxName, local);
      continue;
    }
    if (signal?.aborted === true) {
      break;
    }
    // One query at a time, to spread the load on the sbx proxy.
    // oxlint-disable-next-line no-await-in-loop
    states.set(host.sandboxName, classifyRemote(host, await deps.readSandbox(host.sandboxName)));
  }
  return states;
}

export interface ArchiveWatch {
  /**
   * Registers a client until its `signal` aborts. The first one starts the loop, the last one to
   * leave ends it. Each pass uses the `hosts` of the most recently attached client still open.
   */
  attach(hosts: HostList, signal: AbortSignal): void;
  /** Resolves once the current loop, if any, has ended. */
  idle(): Promise<void>;
}

/**
 * Watches the sandbox hosts while at least one client is attached: a pass right away, then one
 * `intervalMs` after the end of the previous, never overlapping. Logs a sandbox only when its
 * state changed since the last pass. After the log, removes every archived sandbox, one after the
 * other (M17), then the hosts whose sandbox was gone in this and the previous pass (M18), and
 * reports each outcome only when it changed. The memory outlives a loop, so a client that
 * reconnects does not repeat known states. After `stopped` aborts no further step starts.
 */
export function createArchiveWatch(
  deps: ArchiveWatchDeps,
  stopped: AbortSignal,
  options: { intervalMs?: number } = {},
): ArchiveWatch {
  const intervalMs = options.intervalMs ?? INTERVAL_MS;
  const clients: { hosts: HostList; signal: AbortSignal }[] = [];
  const known = new Map<string, string>();
  /** The log line of the last removal outcome per sandbox. */
  const removals = new Map<string, string>();
  /** The sandboxes that were `gone` in the last pass that listed the hosts. */
  let previouslyGone = new Set<string>();
  /** The log line of the last outcome of removing an orphaned host, per sandbox. */
  const orphanRemovals = new Map<string, string>();
  let lastFailure: string | null = null;
  let current: { controller: AbortController; done: Promise<void> } | null = null;

  function latestHosts(): HostList | null {
    const open = clients.findLast((client) => !client.signal.aborted);
    return open === undefined ? null : open.hosts;
  }

  function report(result: ReconcileResult): void {
    if (!(result instanceof Map)) {
      if (result.failed !== lastFailure) {
        lastFailure = result.failed;
        deps.log(`run failed: ${result.failed}`);
      }
      return;
    }
    lastFailure = null;
    for (const name of known.keys()) {
      if (!result.has(name)) {
        known.delete(name);
      }
    }
    for (const [name, state] of result) {
      const line = describeState(name, state);
      if (known.get(name) !== line) {
        known.set(name, line);
        deps.log(line);
      }
    }
  }

  async function reportRemoval(
    name: string,
    state: Extract<SandboxState, { kind: "archived" }>,
    outcome: RemovalOutcome,
  ): Promise<void> {
    const { log, notification } = describeRemoval(name, outcome);
    if (removals.get(name) === log) {
      return;
    }
    removals.set(name, log);
    deps.log(log);
    const removed = outcome.kind === "removed";
    if (removed && state.serverId !== null) {
      await rememberRemovedHost(name, state.serverId);
    }
    await send(name, {
      ...notification,
      key: `removal-${name}`,
      ...(removed ? { open: HOST_SETTINGS } : {}),
    });
  }

  /** Remembers a removed host for the warning in the sidebar; a failure is only logged. */
  async function rememberRemovedHost(name: string, serverId: string): Promise<void> {
    try {
      await deps.hostRemoved({ sandboxName: name, serverId });
    } catch (error) {
      deps.log(`remembering the removed host of ${name} failed: ${errorMessage(error)}`);
    }
  }

  /** Sends a notification; a failure is only logged. */
  async function send(
    name: string,
    notification: Notification & { key: string; open?: PluginNotificationOpenTarget },
  ): Promise<void> {
    try {
      const sent = await deps.notify(notification);
      if (sent.status !== "sent") {
        deps.log(`notification for ${name} not shown: ${sent.status}`);
      }
    } catch (error) {
      deps.log(`notification for ${name} failed: ${errorMessage(error)}`);
    }
  }

  async function reportOrphan(orphan: OrphanHost, outcome: OrphanOutcome): Promise<void> {
    const name = orphan.sandboxName;
    const { log, notification } = describeOrphanRemoval(name, outcome);
    if (orphanRemovals.get(name) === log) {
      return;
    }
    orphanRemovals.set(name, log);
    deps.log(log);
    // Without a server id the app never knew the host, so there is nothing for the user to do.
    if (notification === null || orphan.serverId === null) {
      return;
    }
    await rememberRemovedHost(name, orphan.serverId);
    await send(name, { ...notification, key: `orphan-${name}`, open: HOST_SETTINGS });
  }

  /**
   * Removes the hosts whose sandbox was gone in this and the previous pass, one after the other
   * (M18). The sandbox no longer exists, so removing its host loses nothing.
   */
  async function removeOrphans(
    result: Map<string, SandboxState>,
    hosts: HostList,
    signal: AbortSignal,
  ): Promise<void> {
    const orphans = selectOrphans(result, previouslyGone);
    previouslyGone = goneSandboxes(result);
    for (const name of orphanRemovals.keys()) {
      if (!result.has(name)) {
        orphanRemovals.delete(name);
      }
    }
    for (const orphan of orphans) {
      if (signal.aborted) {
        return;
      }
      let outcome: OrphanOutcome;
      try {
        // One host at a time, like the rest of the pass.
        // oxlint-disable-next-line no-await-in-loop
        await hosts.remove(orphan.registrationId);
        outcome = { kind: "removed" };
      } catch (error) {
        outcome = { kind: "failed", reason: errorMessage(error) };
      }
      // oxlint-disable-next-line no-await-in-loop
      await reportOrphan(orphan, outcome);
    }
  }

  /** Removes the archived sandboxes of a pass one after the other. */
  async function removeArchived(
    result: Map<string, SandboxState>,
    hosts: HostList,
    signal: AbortSignal,
  ): Promise<void> {
    for (const name of removals.keys()) {
      if (!result.has(name)) {
        removals.delete(name);
      }
    }
    for (const [name, state] of result) {
      if (state.kind !== "archived") {
        continue;
      }
      if (signal.aborted) {
        return;
      }
      let outcome: RemovalOutcome | null;
      try {
        // At most one sbx or SSH process at a time, like the queries.
        // oxlint-disable-next-line no-await-in-loop
        outcome = await removeArchivedSandbox(deps.removal, hosts, name, state, signal);
      } catch (error) {
        outcome = { kind: "failed", step: "unexpected", reason: errorMessage(error) };
      }
      if (outcome !== null) {
        // oxlint-disable-next-line no-await-in-loop
        await reportRemoval(name, state, outcome);
      }
    }
  }

  async function loop(signal: AbortSignal, previous: Promise<void>): Promise<void> {
    // A new loop waits for the end of an aborted one, so passes never overlap.
    await previous;
    for (;;) {
      const hosts = latestHosts();
      if (signal.aborted || hosts === null) {
        return;
      }
      let result: ReconcileResult;
      try {
        // Each pass depends on the previous one having ended.
        // oxlint-disable-next-line no-await-in-loop
        result = await reconcile(deps, hosts, signal);
      } catch (error) {
        result = { failed: errorMessage(error) };
      }
      if (signal.aborted) {
        return;
      }
      report(result);
      if (result instanceof Map) {
        // oxlint-disable-next-line no-await-in-loop
        await removeArchived(result, hosts, signal);
        // oxlint-disable-next-line no-await-in-loop
        await removeOrphans(result, hosts, signal);
      }
      try {
        // oxlint-disable-next-line no-await-in-loop
        await deps.sleep(intervalMs, signal);
      } catch {
        if (signal.aborted) {
          return;
        }
      }
    }
  }

  function start(): void {
    const controller = new AbortController();
    const abort = () => controller.abort();
    stopped.addEventListener("abort", abort, { once: true });
    const previous = current?.done ?? Promise.resolve();
    const done = loop(controller.signal, previous).finally(() => {
      stopped.removeEventListener("abort", abort);
      if (current?.controller === controller) {
        current = null;
      }
    });
    current = { controller, done };
  }

  return {
    attach(hosts, signal) {
      if (stopped.aborted || signal.aborted) {
        return;
      }
      const client = { hosts, signal };
      clients.push(client);
      signal.addEventListener(
        "abort",
        () => {
          clients.splice(clients.indexOf(client), 1);
          if (clients.length === 0) {
            current?.controller.abort();
          }
        },
        { once: true },
      );
      if (current === null || current.controller.signal.aborted) {
        start();
      }
    },
    idle() {
      return current?.done ?? Promise.resolve();
    },
  };
}
