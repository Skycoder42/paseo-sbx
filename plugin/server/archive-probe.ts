/**
 * The queries behind the archive watch (M16). Each turns every failure into a value and never
 * throws, so one broken sandbox or tool does not stop the watch.
 */

import { execCommand } from "@getpaseo/plugin/server";
import {
  type HostList,
  parseDaemonStatus,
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
 * Prints the records of Paseo's workspace registry, the `workspaces` table of `paseo.db`, as one
 * JSON array; exits 3 without that table. `archived_at` is the column Paseo reads, so it wins over
 * the copy in the record. Runs with the Node the Paseo kit installs; contains no single quote.
 */
const SQLITE_REGISTRY_SCRIPT = [
  'const { DatabaseSync } = require("node:sqlite");',
  "const db = new DatabaseSync(process.argv[1], { readOnly: true });",
  'const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type = ? AND name = ?").get("table", "workspaces");',
  `if (table === undefined) process.exit(${NO_REGISTRY_EXIT});`,
  'const rows = db.prepare("SELECT json_set(record_json, ?, archived_at) AS record FROM workspaces").all("$.archivedAt");',
  'process.stdout.write("[" + rows.map((row) => row.record).join(",") + "]\\n");',
].join(" ");

/**
 * Runs in the login shell of the sandbox, as user `agent`. Prints `server-id <id>` (empty id if
 * the file is missing), then the workspace registry from `paseo.db`. Exits 3 without registry.
 * POSIX sh, passed to ssh as a single argument.
 */
export const REMOTE_SCRIPT = [
  'home="${PASEO_HOME:-$HOME/.paseo}"',
  `printf 'server-id %s\\n' "$(cat "$home/server-id" 2>/dev/null)"`,
  `[ -f "$home/paseo.db" ] || exit ${NO_REGISTRY_EXIT}`,
  'node=/opt/paseo/node/bin/node; [ -x "$node" ] || node=node',
  `exec "$node" --no-warnings -e '${SQLITE_REGISTRY_SCRIPT}' "$home/paseo.db"`,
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
 * Why the sbx daemon cannot be trusted for a list right now, or `null` when it runs. Unlike
 * `sbx ls`, `sbx daemon status` does not start a stopped daemon (M18, Task 1).
 */
async function daemonNotRunning(run: RunCommand): Promise<string | null> {
  let stdout: string;
  try {
    ({ stdout } = await run("sbx", ["daemon", "status", "--json"], {
      timeout: COMMAND_TIMEOUT_MS,
    }));
  } catch (error) {
    return describeFailure("sbx daemon status", error).message;
  }
  const status = parseDaemonStatus(stdout);
  if (status === null) {
    return "sbx daemon status returned no readable status";
  }
  return status.running ? null : `sbx daemon ${status.status}`;
}

/**
 * The sandboxes and their status from `sbx ls --json`, only while the sbx daemon runs: `sbx ls`
 * would start a stopped daemon (spike V7), and a list from a daemon that just started must not
 * decide that a sandbox is gone (M18). Never starts a sandbox.
 */
export async function listSandboxes(run: RunCommand = execCommand): Promise<SandboxList> {
  const notRunning = await daemonNotRunning(run);
  if (notRunning !== null) {
    return { ok: false, reason: notRunning };
  }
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
