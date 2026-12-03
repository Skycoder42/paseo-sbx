import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  execCommand,
  type PluginNotificationSendInput,
  type PluginNotificationSendResult,
} from "@getpaseo/plugin/server";
import { sbxCreateLabel, type StartInput, type StartOutput } from "../shared/sandbox";
import { runCheckout } from "./checkout";
import {
  createCommand,
  describeOutcome,
  HOST_RESULT_FILE,
  STATUS_FILE,
  watchExitCode,
} from "./create-terminal";
import { connectHost, describeHostOutcome, type HostDeps, type HostReport } from "./host";
import type { RunCommand } from "./run-command";
import { randomSuffix } from "./sandbox-name";
import {
  describeWorkspaceOutcome,
  type SandboxWorkspaceDeps,
  setUpSandboxWorkspace,
} from "./sandbox-workspace";
import { type CreateWorkspace, ensureCheckoutWorkspace, type ListWorkspaces } from "./workspaces";

export interface StartDeps {
  listWorkspaces: ListWorkspaces;
  createWorkspace: CreateWorkspace;
  createTerminal(options: {
    workspaceId: string;
    cwd: string;
    name: string;
    command: string;
    args: string[];
  }): Promise<{ id: string }>;
  terminalExists(workspaceId: string, terminalId: string): Promise<boolean>;
  /** Creates a fresh directory for the status files. */
  makeStatusDir(): Promise<string>;
  removeDir(path: string): Promise<void>;
  /** Renames a workspace; used only on the plugin's own workspace. */
  setWorkspaceTitle(workspaceId: string, title: string): Promise<void>;
  /** Replaceable for tests. */
  watch?: typeof watchExitCode;
  /** Adds the sandbox as a host after `sbx env create` succeeded. */
  host: Omit<HostDeps, "sleep" | "now">;
  notify(
    notification: Pick<PluginNotificationSendInput, "title" | "body" | "open"> & { key: string },
  ): Promise<PluginNotificationSendResult>;
  /** Replaceable for tests, like `watch`. */
  connectHost?: typeof connectHost;
  /** Creates the sandbox's workspace on its host once the host is online. */
  workspace: SandboxWorkspaceDeps;
  /** Replaceable for tests, like `watch`. */
  setUpWorkspace?: typeof setUpSandboxWorkspace;
  /** Aborts when the plugin stops; ends the watcher. */
  signal: AbortSignal;
}

/**
 * Checks out the target like `runCheckout`, then opens a terminal in the main checkout that runs
 * `sbx env create --clone`. Returns once the terminal is open; a watcher started in the
 * background logs how it ended and, after exit code 0, adds the sandbox as a host and creates its
 * workspace. The plugin never removes a sandbox. Never throws.
 */
export async function runStart(
  input: StartInput,
  deps: StartDeps,
  run: RunCommand = execCommand,
  random: () => string = randomSuffix,
): Promise<StartOutput> {
  const checkout = await runCheckout(input, deps.listWorkspaces, run, random);
  if (checkout.status !== "done") {
    return checkout;
  }
  const { mainCheckout, branch, sandboxName } = checkout;
  const label = sbxCreateLabel(sandboxName);
  let statusDir: string | null = null;
  try {
    const workspace = await ensureCheckoutWorkspace(
      deps.listWorkspaces,
      deps.createWorkspace,
      input.projectId,
      mainCheckout,
      label,
    );
    if (workspace.marked && !workspace.created) {
      // The plugin's own workspace still carries the previous sandbox's name.
      await renameQuietly(deps, workspace.id, label);
    }
    statusDir = await deps.makeStatusDir();
    const statusFile = join(statusDir, STATUS_FILE);
    const terminal = await deps.createTerminal({
      workspaceId: workspace.id,
      cwd: mainCheckout,
      name: label,
      ...createCommand(statusDir, sandboxName),
    });
    // Not awaited: the RPC answers once the terminal is open. The watcher never throws.
    void watchAndLog(deps, {
      statusDir,
      statusFile,
      sandboxName,
      mainCheckout,
      workspaceId: workspace.id,
      terminalId: terminal.id,
    });
    console.log(
      `paseo-sbx: sandbox.start ${input.rootPath} -> terminal ${terminal.id} in workspace ${workspace.id}`,
    );
    return {
      ...checkout,
      workspaceId: workspace.id,
      terminalId: terminal.id,
      workspaceCreated: workspace.created,
    };
  } catch (error) {
    console.error(`paseo-sbx: opening the terminal for ${sandboxName} failed`, error);
    if (statusDir !== null) {
      await removeQuietly(deps, statusDir);
    }
    const reason = error instanceof Error ? error.message : String(error);
    return {
      status: "failed",
      message: `Checked out ${branch}, but could not open the terminal: ${reason}`,
    };
  }
}

const sleep = (ms: number, signal: AbortSignal) => delay(ms, undefined, { signal });
const now = () => Date.now();

/**
 * Watches the terminal until it ends and logs the outcome. After exit code 0 it adds the sandbox
 * as a host, creates its workspace and reports the result to the wrapper and as a notification;
 * the wrapper then removes the status directory. After any other outcome it removes the status
 * directory itself.
 */
async function watchAndLog(
  deps: StartDeps,
  {
    statusDir,
    statusFile,
    sandboxName,
    mainCheckout,
    workspaceId,
    terminalId,
  }: {
    statusDir: string;
    statusFile: string;
    sandboxName: string;
    mainCheckout: string;
    workspaceId: string;
    terminalId: string;
  },
): Promise<void> {
  const watch = deps.watch ?? watchExitCode;
  const outcome = await watch(
    {
      readStatus: () =>
        readFile(statusFile, "utf8").catch((error: unknown) => {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return null;
          }
          throw error;
        }),
      terminalExists: () => deps.terminalExists(workspaceId, terminalId),
      sleep,
      now,
    },
    deps.signal,
  );
  console.log(`paseo-sbx: ${describeOutcome(sandboxName, outcome)}`);
  if (outcome.kind === "exited" && outcome.code === 0) {
    await connectAndReport(deps, statusDir, sandboxName, mainCheckout);
  } else {
    await removeQuietly(deps, statusDir);
  }
}

/**
 * Adds the sandbox as a host and, once it is online, creates its workspace; then logs, writes and
 * sends the result. Never throws.
 */
async function connectAndReport(
  deps: StartDeps,
  statusDir: string,
  sandboxName: string,
  mainCheckout: string,
): Promise<void> {
  const { report, open } = await connectAndCreate(deps, sandboxName, mainCheckout);
  const resultFile = join(statusDir, HOST_RESULT_FILE);
  try {
    // Atomic, so the wrapper never prints half a result.
    await writeFile(`${resultFile}.tmp`, `${report.terminal}\n`);
    await rename(`${resultFile}.tmp`, resultFile);
  } catch (error) {
    console.error(`paseo-sbx: writing the host result to ${statusDir} failed`, error);
  }
  if (report.notification !== null) {
    try {
      const sent = await deps.notify({
        ...report.notification,
        key: `host-${sandboxName}`,
        ...(open === undefined ? {} : { open }),
      });
      if (sent.status !== "sent") {
        console.error(`paseo-sbx: notification for ${sandboxName} not shown: ${sent.status}`);
      }
    } catch (error) {
      console.error(`paseo-sbx: sending the notification for ${sandboxName} failed`, error);
    }
  }
}

/** Connects the host, then creates the workspace; logs each step and returns the final report. */
async function connectAndCreate(
  deps: StartDeps,
  sandboxName: string,
  mainCheckout: string,
): Promise<{ report: HostReport; open?: PluginNotificationSendInput["open"] }> {
  const connect = deps.connectHost ?? connectHost;
  const outcome = await connect(sandboxName, { ...deps.host, sleep, now }, deps.signal);
  const hostReport = describeHostOutcome(sandboxName, outcome);
  console.log(`paseo-sbx: ${hostReport.log}`);
  if (outcome.kind !== "online") {
    return { report: hostReport };
  }
  if (deps.signal.aborted) {
    const stopped = describeHostOutcome(sandboxName, { kind: "aborted" });
    console.log(`paseo-sbx: ${stopped.log}`);
    return { report: stopped };
  }
  const setUp = deps.setUpWorkspace ?? setUpSandboxWorkspace;
  const created = await setUp(
    { sandboxName, serverId: outcome.serverId, mainCheckout },
    deps.workspace,
  );
  const report = describeWorkspaceOutcome(sandboxName, created);
  console.log(`paseo-sbx: ${report.log}`);
  return created.kind === "created"
    ? { report, open: { type: "workspace", workspaceId: created.workspaceId } }
    : { report };
}

/** A wrong title is cosmetic, so a failing rename does not stop the sandbox. */
async function renameQuietly(deps: StartDeps, workspaceId: string, title: string): Promise<void> {
  try {
    await deps.setWorkspaceTitle(workspaceId, title);
  } catch (error) {
    console.error(`paseo-sbx: renaming workspace ${workspaceId} failed`, error);
  }
}

async function removeQuietly(deps: StartDeps, dir: string): Promise<void> {
  try {
    await deps.removeDir(dir);
  } catch (error) {
    console.error(`paseo-sbx: removing ${dir} failed`, error);
  }
}
