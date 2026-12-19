/**
 * Adds a newly created sandbox as a Paseo host.
 *
 * The daemon in the sandbox is probed first and the host is added only once it answers: a host
 * added earlier would stay "connecting" or "offline" in the host list, and if the daemon never
 * comes up, the user would be left with a host that is never online. Adding never removes a
 * sandbox or a host; on failure it names the command that removes the sandbox. Only the archive
 * watch removes both, after the workspace was archived (M17).
 */

import { execCommand } from "@getpaseo/plugin/server";
import { COMMAND_TIMEOUT_MS, type RunCommand } from "./run-command";

/** The fields of `HostAdd` from `@getpaseo/client`, which is no direct dependency of the plugin. */
export interface HostAdd {
  connection: string;
  label?: string;
  metadata?: Record<string, string>;
}

/** `HostSummary["status"]` from `@getpaseo/client`. */
export type HostStatus = "error" | "connecting" | "online" | "offline" | "disabled";

/** The metadata key that marks a host as belonging to a sandbox. */
export const HOST_METADATA_KEY = "sbx-sandbox";

/** The connection of the host for the daemon in the sandbox. */
export function hostConnection(sandboxName: string): string {
  return `ssh://${sandboxName}.sbx`;
}

export type HostOutcome =
  | { kind: "online"; serverId: string }
  | { kind: "not-online"; status: HostStatus; error: string | null }
  | { kind: "daemon-timeout" }
  | { kind: "add-failed"; message: string }
  | { kind: "aborted" };

export interface HostDeps {
  /** true when the daemon in the sandbox answered; false on any failure. */
  probeDaemon(sandboxName: string): Promise<boolean>;
  addHost(input: HostAdd): Promise<{ registrationId: string }>;
  /** null when the host is not in the list. `serverId` is null until the host connected once. */
  hostStatus(
    registrationId: string,
  ): Promise<{ status: HostStatus; error: string | null; serverId: string | null } | null>;
  /** Waits `ms`; rejects when `signal` aborts. */
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  now(): number;
}

const POLL_MS = 2000;
const DAEMON_TIMEOUT_MS = 120_000;
const ONLINE_TIMEOUT_MS = 30_000;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Calls `step` every `pollMs` until it returns a value, `timeoutMs` passed (null) or `signal`
 * aborts ("aborted"). A throwing step counts as no value yet.
 */
async function poll<T>(
  step: () => Promise<T | undefined>,
  deps: HostDeps,
  signal: AbortSignal,
  pollMs: number,
  timeoutMs: number,
): Promise<T | null | "aborted"> {
  const start = deps.now();
  for (;;) {
    if (signal.aborted) {
      return "aborted";
    }
    // Each poll depends on the previous one having found nothing.
    // oxlint-disable-next-line no-await-in-loop
    const value = await step().catch(() => undefined);
    if (value !== undefined) {
      return value;
    }
    if (deps.now() - start >= timeoutMs) {
      return null;
    }
    try {
      // oxlint-disable-next-line no-await-in-loop
      await deps.sleep(pollMs, signal);
    } catch {
      if (signal.aborted) {
        return "aborted";
      }
    }
  }
}

/**
 * Waits until the daemon in the sandbox answers, adds the sandbox as a host and waits until the
 * host is online. A host that was added stays, whatever happens after. Never throws.
 */
export async function connectHost(
  sandboxName: string,
  deps: HostDeps,
  signal: AbortSignal,
  options: { pollMs?: number; daemonTimeoutMs?: number; onlineTimeoutMs?: number } = {},
): Promise<HostOutcome> {
  const pollMs = options.pollMs ?? POLL_MS;
  const answered = await poll(
    async () => ((await deps.probeDaemon(sandboxName)) ? true : undefined),
    deps,
    signal,
    pollMs,
    options.daemonTimeoutMs ?? DAEMON_TIMEOUT_MS,
  );
  if (answered === "aborted") {
    return { kind: "aborted" };
  }
  if (answered === null) {
    return { kind: "daemon-timeout" };
  }
  if (signal.aborted) {
    return { kind: "aborted" };
  }

  let registrationId: string;
  try {
    ({ registrationId } = await deps.addHost({
      connection: hostConnection(sandboxName),
      label: sandboxName,
      metadata: { [HOST_METADATA_KEY]: sandboxName },
    }));
  } catch (error) {
    // Stopping the plugin breaks the SDK call; whether the host was added is not known then.
    return signal.aborted
      ? { kind: "aborted" }
      : { kind: "add-failed", message: errorMessage(error) };
  }

  // A freshly added host reports "connecting"; it stays the answer while nothing else is known.
  let last: { status: HostStatus; error: string | null } = { status: "connecting", error: null };
  const online = await poll(
    async () => {
      const current = await deps.hostStatus(registrationId);
      if (current === null) {
        return undefined;
      }
      last = { status: current.status, error: current.error };
      // Without a server id there is no client for the host yet, so it does not count as online.
      return current.status === "online" && current.serverId !== null
        ? current.serverId
        : undefined;
    },
    deps,
    signal,
    pollMs,
    options.onlineTimeoutMs ?? ONLINE_TIMEOUT_MS,
  );
  if (online === "aborted") {
    return { kind: "aborted" };
  }
  if (online === null) {
    return { kind: "not-online", ...last };
  }
  return { kind: "online", serverId: online };
}

export interface HostReport {
  log: string;
  terminal: string;
  notification: { title: string; body: string } | null;
}

function report(log: string, title: string, body: string): HostReport {
  return { log, terminal: body, notification: { title, body } };
}

/** The log line, the terminal text and the notification for how connecting the host ended. */
export function describeHostOutcome(sandboxName: string, outcome: HostOutcome): HostReport {
  const subject = `host ${sandboxName}`;
  const remove = `Remove the sandbox with: sbx rm --force ${sandboxName}`;
  switch (outcome.kind) {
    case "online":
      return report(
        `${subject}: online`,
        "Sandbox host ready",
        `${sandboxName} is connected as a Paseo host.`,
      );
    case "not-online": {
      const state = outcome.error === null ? outcome.status : `${outcome.status}: ${outcome.error}`;
      return report(
        `${subject}: added, still ${outcome.status}`,
        "Sandbox host not online",
        `${sandboxName} was added as a Paseo host but is not online yet (${state}).`,
      );
    }
    case "daemon-timeout":
      return report(
        `${subject}: daemon did not answer within 120 s`,
        "Sandbox host failed",
        `The Paseo daemon in ${sandboxName} did not answer within 120 s. ${remove}`,
      );
    case "add-failed":
      return report(
        `${subject}: adding failed: ${outcome.message}`,
        "Sandbox host failed",
        `Could not add ${sandboxName} as a Paseo host: ${outcome.message}. ${remove}`,
      );
    case "aborted":
      return {
        log: `${subject}: plugin stopped, stopped connecting`,
        terminal: `paseo-sbx stopped before ${sandboxName} was connected as a host.`,
        notification: null,
      };
  }
}

function parseJson(json: string): unknown {
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Whether `paseo daemon status --json` reports `connectedDaemon: "reachable"`; false on bad JSON. */
export function daemonReachable(statusJson: string): boolean {
  const status = parseJson(statusJson);
  return isRecord(status) && status["connectedDaemon"] === "reachable";
}

/** Where the Paseo kit starts the daemon inside the sandbox. */
const SANDBOX_DAEMON = "127.0.0.1:6767";

/**
 * Asks the daemon in the sandbox for its status via `sbx exec`, which needs no `paseo` on the
 * host's PATH. true only when the command succeeds and reports the daemon reachable.
 */
export async function probeSandboxDaemon(
  sandboxName: string,
  run: RunCommand = execCommand,
): Promise<boolean> {
  try {
    const { stdout } = await run(
      "sbx",
      ["exec", sandboxName, "paseo", "daemon", "status", "--host", SANDBOX_DAEMON, "--json"],
      { timeout: COMMAND_TIMEOUT_MS },
    );
    return daemonReachable(stdout);
  } catch {
    return false;
  }
}
