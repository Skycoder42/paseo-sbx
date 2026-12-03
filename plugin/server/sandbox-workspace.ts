/**
 * Creates the workspace for a sandbox on the sandbox's Paseo host.
 *
 * The clone in the sandbox sits at the same path as the main checkout, so the workspace is
 * created from that directory. No project is created beforehand: the daemon in the sandbox
 * creates it for the directory, and a project id from the Mac would not be valid there.
 */

import type { HostReport } from "./host";
import type { JsonValue } from "./workspaces";

/** The metadata that marks a workspace as the workspace of a sandbox. */
export function sandboxWorkspaceMetadata(sandboxName: string): Record<string, JsonValue> {
  return { "paseo-sbx": { role: "sandbox", sandbox: sandboxName } };
}

export interface CreateOnHostOptions {
  source: { kind: "directory"; path: string };
  metadata: Record<string, JsonValue>;
}

export type WorkspaceOutcome =
  | { kind: "created"; workspaceId: string }
  | { kind: "failed"; message: string };

export interface SandboxWorkspaceDeps {
  /** Creates the workspace on the sandbox host; closes its client afterwards. */
  createWorkspace(serverId: string, options: CreateOnHostOptions): Promise<{ id: string }>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Creates the workspace for the sandbox on its host. Never throws. */
export async function setUpSandboxWorkspace(
  input: { sandboxName: string; serverId: string; mainCheckout: string },
  deps: SandboxWorkspaceDeps,
): Promise<WorkspaceOutcome> {
  try {
    const { id } = await deps.createWorkspace(input.serverId, {
      source: { kind: "directory", path: input.mainCheckout },
      metadata: sandboxWorkspaceMetadata(input.sandboxName),
    });
    return { kind: "created", workspaceId: id };
  } catch (error) {
    return { kind: "failed", message: errorMessage(error) };
  }
}

function report(log: string, title: string, body: string): HostReport {
  return { log, terminal: body, notification: { title, body } };
}

/** The log line, the terminal text and the notification for how creating the workspace ended. */
export function describeWorkspaceOutcome(
  sandboxName: string,
  outcome: WorkspaceOutcome,
): HostReport {
  const subject = `workspace ${sandboxName}`;
  switch (outcome.kind) {
    case "created":
      return report(
        `${subject}: created ${outcome.workspaceId}`,
        "Sandbox workspace ready",
        `The workspace for ${sandboxName} is ready in the sidebar.`,
      );
    case "failed":
      return report(
        `${subject}: creating failed: ${outcome.message}`,
        "Sandbox workspace failed",
        `${sandboxName} is connected as a Paseo host, but creating its workspace failed: ` +
          `${outcome.message}. Remove the sandbox with: sbx rm --force ${sandboxName}`,
      );
  }
}

/** The subset of `context.paseo.hosts` used to reach the sandbox host. */
export interface HostClients {
  client(serverId: string): Promise<{
    workspaces: { create(options: CreateOnHostOptions): Promise<{ id: string }> };
    dispose(): Promise<void>;
  }>;
}

/** Opens a client for the host, creates the workspace and always disposes the client. */
export async function createOnHost(
  hosts: HostClients,
  serverId: string,
  options: CreateOnHostOptions,
): Promise<{ id: string }> {
  const client = await hosts.client(serverId);
  try {
    return await client.workspaces.create(options);
  } finally {
    await client.dispose();
  }
}
