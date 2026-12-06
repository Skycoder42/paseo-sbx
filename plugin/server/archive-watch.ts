/**
 * Detects that the workspace of a sandbox was archived (M16).
 *
 * Archiving is a soft delete on the daemon in the sandbox: it sets `archivedAt` in that daemon's
 * workspace registry, and neither the SDK nor the CLI show archived workspaces. The Mac plugin
 * therefore reads the registry over SSH and decides from it, together with `sbx ls`, which state
 * a sandbox is in. Only a readable registry of the expected daemon with a marked entry that has
 * `archivedAt` yields `archived`.
 */

import { HOST_METADATA_KEY } from "./host";

export type SandboxState =
  | { kind: "archived"; workspaceId: string; archivedAt: string }
  | { kind: "active"; workspaceId: string }
  | { kind: "stopped"; status: string }
  | { kind: "gone" }
  | { kind: "unreachable"; reason: string }
  | { kind: "state-lost"; reason: string }
  | { kind: "creating" };

/** A Paseo host the plugin registered for a sandbox. */
export interface SandboxHost {
  sandboxName: string;
  serverId: string | null;
}

/** The fields of a `paseo.hosts.list()` entry read here. */
export interface HostEntry {
  serverId?: string | null;
  metadata?: Readonly<Record<string, string>> | null;
}

/** The subset of `context.paseo.hosts` used to list the hosts. */
export interface HostList {
  list(): Promise<{ hosts: readonly HostEntry[] }>;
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
      byName.set(sandboxName, { sandboxName, serverId });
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
 * Rows 1–4 of the decision table: the state without asking the sandbox, or `null` when the
 * sandbox runs and must be asked. Never asks for a stopped sandbox, since SSH would wake it.
 */
export function classifyLocal(input: {
  sandboxName: string;
  creating: boolean;
  list: SandboxList;
}): SandboxState | null {
  if (input.creating) {
    return { kind: "creating" };
  }
  if (!input.list.ok) {
    return { kind: "unreachable", reason: input.list.reason };
  }
  const status = input.list.status.get(input.sandboxName);
  if (status === undefined) {
    return { kind: "gone" };
  }
  if (status !== "running") {
    return { kind: "stopped", status };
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
  const [archived] = marked as [{ workspaceId: string; archivedAt: string }];
  return { kind: "archived", workspaceId: archived.workspaceId, archivedAt: archived.archivedAt };
}

/** The whole decision table; `remote` is only read when rows 1–4 do not decide. */
export function classify(input: {
  host: SandboxHost;
  creating: boolean;
  list: SandboxList;
  remote: RemoteRead;
}): SandboxState {
  return (
    classifyLocal({
      sandboxName: input.host.sandboxName,
      creating: input.creating,
      list: input.list,
    }) ?? classifyRemote(input.host, input.remote)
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

/**
 * A registry entry of the sandbox workspace for `sandboxName`, or `null` for any other entry.
 * `archivedAt` is `null` while the workspace is active.
 */
function markedEntry(
  entry: unknown,
  sandboxName: string,
): { workspaceId: string; archivedAt: string | null } | null {
  if (!isRecord(entry) || typeof entry.workspaceId !== "string" || !isRecord(entry.metadata)) {
    return null;
  }
  const marker = entry.metadata[WORKSPACE_METADATA_KEY];
  if (!isRecord(marker) || marker.role !== "sandbox" || marker.sandbox !== sandboxName) {
    return null;
  }
  const archivedAt = typeof entry.archivedAt === "string" ? nonEmpty(entry.archivedAt) : null;
  return { workspaceId: entry.workspaceId, archivedAt };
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
