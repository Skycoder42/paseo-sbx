import { defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

/**
 * A sandbox host the plugin removed from the daemon, with its sandbox (M17) or after the sandbox
 * was gone (M18). The app keeps such a host in its own
 * host list (Paseo bug #8862) until the user removes it in Settings → Hosts.
 */
export const removedHostSchema = z.object({
  sandboxName: z.string(),
  serverId: z.string(),
  removedAt: z.string(),
});
export type RemovedHost = z.infer<typeof removedHostSchema>;

/** All removed hosts the plugin remembers: once on subscribe, then after every change. */
export const removedHostsEvents = defineSubscription({
  name: "sandbox.removed-hosts",
  input: z.object({}),
  event: z.object({ hosts: z.array(removedHostSchema) }),
});

/** The plugin screen that opens the host settings; target of the notifications on a removed host. */
export const HOST_SETTINGS_SCREEN = "host-settings";

/**
 * The app's host list in the settings. Paseo links reach no single host's page, only this list
 * (`parseInternalLink` in `@getpaseo/protocol`).
 */
export const HOST_SETTINGS_LINK = "paseo://settings/hosts";

/**
 * The removed hosts that this app still lists, in the order they were removed. Each app keeps its
 * own host list, so each decides for itself.
 */
export function hostsToRemove(
  removed: readonly RemovedHost[],
  appServerIds: ReadonlySet<string>,
): RemovedHost[] {
  return removed.filter((host) => appServerIds.has(host.serverId));
}

/** The sidebar row's label for a host the app still lists. */
export function describeHostToRemove(host: RemovedHost): string {
  return `Remove host ${host.sandboxName}`;
}
