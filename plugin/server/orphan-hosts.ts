/**
 * Removes the hosts of sandboxes that no longer exist (M18). The watch classifies such a host as
 * `gone` only after a successful `sbx ls` of a running sbx daemon; this module decides which of
 * them to remove now, and how to report it.
 */

import type { SandboxState } from "./archive-watch";
import type { Notification } from "./sandbox-removal";

/** A host whose sandbox is gone, due for removal. */
export interface OrphanHost {
  sandboxName: string;
  registrationId: string;
  /** The id the app knows the host by; `null` if it never connected. */
  serverId: string | null;
}

export type OrphanOutcome = { kind: "removed" } | { kind: "failed"; reason: string };

const ONLINE = "online";

/** The sandbox names that are `gone` in a pass. */
export function goneSandboxes(result: ReadonlyMap<string, SandboxState>): Set<string> {
  const names = new Set<string>();
  for (const [name, state] of result) {
    if (state.kind === "gone") {
      names.add(name);
    }
  }
  return names;
}

/**
 * Rows 1–2 of the decision table: the hosts that are `gone` in this pass and were `gone` in the
 * previous one too, and that Paseo does not show as online. One pass alone is not enough, so that
 * a short glitch of `sbx ls` costs no host.
 */
export function selectOrphans(
  result: ReadonlyMap<string, SandboxState>,
  previouslyGone: ReadonlySet<string>,
): OrphanHost[] {
  const orphans: OrphanHost[] = [];
  for (const [sandboxName, state] of result) {
    if (state.kind !== "gone" || state.hostStatus === ONLINE || !previouslyGone.has(sandboxName)) {
      continue;
    }
    orphans.push({
      sandboxName,
      registrationId: state.registrationId,
      serverId: state.serverId,
    });
  }
  return orphans;
}

/** The log line and, for a removed host, the notification. */
export function describeOrphanRemoval(
  sandboxName: string,
  outcome: OrphanOutcome,
): { log: string; notification: Notification | null } {
  if (outcome.kind === "failed") {
    return { log: `${sandboxName}: host removal failed (${outcome.reason})`, notification: null };
  }
  return {
    log: `${sandboxName}: host removed (sandbox gone)`,
    notification: {
      title: "Sandbox host removed",
      body:
        `${sandboxName}: the sandbox no longer exists, so its host was removed. Paseo still ` +
        "lists it; remove it in Settings → Hosts (Paseo bug #8862).",
    },
  };
}
