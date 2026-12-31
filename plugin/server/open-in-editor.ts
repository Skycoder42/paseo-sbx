/**
 * Opens a sandbox workspace in VS Code on the Mac (M19). The action comes from the plugin in the
 * sandbox and is not trusted: the workspace must be on a host marked as a sandbox host, the
 * sandbox name and the directory come from Paseo, not from the action, and `code` runs without a
 * shell.
 */

import { posix } from "node:path";
import type { OpenInEditorAction, SandboxActionOutput } from "../shared/sandbox-actions";
import { type HostEntry, selectSandboxHosts } from "./archive-watch";
import { COMMAND_TIMEOUT_MS, describeFailure, type RunCommand } from "./run-command";

/** What `paseo.hosts.client(serverId).workspaces.ref(id).refresh()` returns, as read here. */
export interface WorkspaceDescriptor {
  workspaceDirectory?: string | null;
  projectRootPath: string | null;
}

export interface OpenInEditorDeps {
  listHosts(): Promise<{ hosts: readonly HostEntry[] }>;
  /** The workspace on the host, or `null` when the host does not have it. */
  findWorkspace(serverId: string, workspaceId: string): Promise<WorkspaceDescriptor | null>;
  run: RunCommand;
  log(message: string): void;
}

/** The subset of `context.paseo.hosts` used to look up a workspace on a host. */
export interface WorkspaceClients {
  client(serverId: string): Promise<{
    workspaces: { ref(workspaceId: string): { refresh(): Promise<WorkspaceDescriptor | null> } };
    dispose(): Promise<void>;
  }>;
}

const ONLINE = "online";
/** What `sbx` allows in a sandbox name; the name becomes the SSH host `<name>.sbx`. */
const SANDBOX_NAME = /^[A-Za-z0-9][A-Za-z0-9.-]*$/;
// oxlint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Opens a client for the host, reads the workspace and always disposes the client. */
export async function findWorkspaceOnHost(
  hosts: WorkspaceClients,
  serverId: string,
  workspaceId: string,
): Promise<WorkspaceDescriptor | null> {
  const client = await hosts.client(serverId);
  try {
    return await client.workspaces.ref(workspaceId).refresh();
  } finally {
    await client.dispose();
  }
}

/** The SSH host of a sandbox, as `sbx setup ssh` configures it. */
export function sshHost(sandboxName: string): string {
  return `${sandboxName}.sbx`;
}

/** The URL that opens the directory in VS Code over Remote-SSH, for when `code` is missing. */
export function vscodeUrl(sandboxName: string, directory: string): string {
  return `vscode://vscode-remote/ssh-remote+${sshHost(sandboxName)}${encodeURI(directory)}`;
}

/** Why the directory must not go to `code`, or `null` when it is fine. */
export function checkDirectory(directory: string): string | null {
  if (!posix.isAbsolute(directory)) {
    return "is not absolute";
  }
  if (directory.split("/").includes("..")) {
    return "contains ..";
  }
  if (CONTROL_CHARACTERS.test(directory)) {
    return "contains control characters";
  }
  return null;
}

type Located =
  | { kind: "found"; sandboxName: string; directory: string | null }
  | { kind: "missing"; reason: string };

/** Asks every online sandbox host for the workspace; the first host in the list that has it wins. */
async function locate(workspaceId: string, deps: OpenInEditorDeps): Promise<Located> {
  let entries: readonly HostEntry[];
  try {
    ({ hosts: entries } = await deps.listHosts());
  } catch (error) {
    return { kind: "missing", reason: `host list failed: ${errorMessage(error)}` };
  }
  const answers = await Promise.all(
    selectSandboxHosts(entries).map(async ({ sandboxName, serverId, hostStatus }) => {
      if (serverId === null || hostStatus !== ONLINE) {
        return { sandboxName, workspace: null, error: null };
      }
      try {
        const workspace = await deps.findWorkspace(serverId, workspaceId);
        return { sandboxName, workspace, error: null };
      } catch (error) {
        return { sandboxName, workspace: null, error: `${sandboxName}: ${errorMessage(error)}` };
      }
    }),
  );
  const errors: string[] = [];
  for (const { sandboxName, workspace, error } of answers) {
    if (workspace !== null) {
      return {
        kind: "found",
        sandboxName,
        directory: workspace.workspaceDirectory || workspace.projectRootPath || null,
      };
    }
    if (error !== null) {
      errors.push(error);
    }
  }
  const detail = errors.length === 0 ? "" : ` (${errors.join("; ")})`;
  return { kind: "missing", reason: `not on an online sandbox host${detail}` };
}

/**
 * Runs `code --remote ssh-remote+<name>.sbx <directory>`. When `code` is missing, answers with
 * the `vscode://` URL for the client to open; any other failure of `code` is an error.
 */
export async function openInEditor(
  action: OpenInEditorAction,
  deps: OpenInEditorDeps,
): Promise<SandboxActionOutput> {
  const located = await locate(action.workspaceId, deps);
  if (located.kind === "missing") {
    deps.log(`editor: workspace ${action.workspaceId} failed (${located.reason})`);
    return {
      status: "failed",
      message: `The workspace is not in a running sandbox: ${located.reason}`,
    };
  }
  const { sandboxName, directory } = located;
  const subject = `editor ${sandboxName}`;
  const badName = SANDBOX_NAME.test(sandboxName) ? null : "invalid sandbox name";
  const badDirectory = directory === null ? "is unknown" : checkDirectory(directory);
  const invalid = badName ?? (badDirectory === null ? null : `directory ${badDirectory}`);
  if (invalid !== null || directory === null) {
    const reason = invalid ?? "directory is unknown";
    deps.log(`${subject}: failed (${reason})`);
    return { status: "failed", message: `Cannot open the workspace: ${reason}` };
  }
  try {
    await deps.run("code", ["--remote", `ssh-remote+${sshHost(sandboxName)}`, directory], {
      timeout: COMMAND_TIMEOUT_MS,
    });
    deps.log(`${subject}: opened with code`);
    return { status: "done" };
  } catch (error) {
    const failure = describeFailure("code", error);
    if (failure.status === "missing") {
      deps.log(`${subject}: opened via URL`);
      return { status: "url", url: vscodeUrl(sandboxName, directory) };
    }
    deps.log(`${subject}: failed (${failure.message})`);
    return { status: "failed", message: failure.message };
  }
}
