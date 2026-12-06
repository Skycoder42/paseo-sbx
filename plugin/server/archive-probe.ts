/**
 * The queries behind the archive watch (M16). Each turns every failure into a value and never
 * throws, so one broken sandbox or tool does not stop the watch.
 */

import { execCommand } from "@getpaseo/plugin/server";
import {
  type HostList,
  parseRemoteOutput,
  parseSandboxList,
  type RemoteRead,
  type SandboxHost,
  type SandboxList,
  selectSandboxHosts,
} from "./archive-watch";
import { COMMAND_TIMEOUT_MS, describeFailure, exitCode, type RunCommand } from "./run-command";

/** Exit code of `REMOTE_SCRIPT` when the sandbox daemon has no workspace registry. */
const NO_REGISTRY_EXIT = 3;

/**
 * Runs in the login shell of the sandbox, as user `agent`. Prints `server-id <id>` (empty id if
 * the file is missing), then the workspace registry; exits 3 if the registry is missing. POSIX sh,
 * passed to ssh as a single argument.
 */
export const REMOTE_SCRIPT = [
  'home="${PASEO_HOME:-$HOME/.paseo}"',
  `printf 'server-id %s\\n' "$(cat "$home/server-id" 2>/dev/null)"`,
  `cat "$home/projects/workspaces.json" 2>/dev/null || exit ${NO_REGISTRY_EXIT}`,
].join("\n");

/** The Paseo hosts registered for sandboxes. */
export async function listSandboxHosts(
  hosts: HostList,
): Promise<{ ok: true; hosts: SandboxHost[] } | { ok: false; reason: string }> {
  try {
    const { hosts: entries } = await hosts.list();
    return { ok: true, hosts: selectSandboxHosts(entries) };
  } catch (error) {
    return {
      ok: false,
      reason: `host list failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/**
 * The sandboxes and their status from `sbx ls --json`. Starts a stopped sbx daemon on its own
 * (up to 8 s, spike V7), but never a sandbox.
 */
export async function listSandboxes(run: RunCommand = execCommand): Promise<SandboxList> {
  let stdout: string;
  try {
    ({ stdout } = await run("sbx", ["ls", "--json"], { timeout: COMMAND_TIMEOUT_MS }));
  } catch (error) {
    return { ok: false, reason: describeFailure("sbx ls", error).message };
  }
  const status = parseSandboxList(stdout);
  return status === null
    ? { ok: false, reason: "sbx ls returned no JSON array" }
    : { ok: true, status };
}

/**
 * Reads the daemon id and the workspace registry in a running sandbox over SSH, the way Paseo
 * itself reaches it (`ssh://<name>.sbx`). Wakes a stopped sandbox, so only call it for one that `sbx ls` shows running.
 */
export async function readSandbox(
  sandboxName: string,
  run: RunCommand = execCommand,
): Promise<RemoteRead> {
  try {
    const { stdout } = await run(
      "ssh",
      ["-o", "BatchMode=yes", "-o", "ConnectTimeout=5", `${sandboxName}.sbx`, REMOTE_SCRIPT],
      { timeout: COMMAND_TIMEOUT_MS },
    );
    return { kind: "ok", ...parseRemoteOutput(stdout) };
  } catch (error) {
    if (exitCode(error) === NO_REGISTRY_EXIT) {
      return { kind: "no-registry" };
    }
    return { kind: "failed", reason: describeFailure("ssh", error).message };
  }
}
