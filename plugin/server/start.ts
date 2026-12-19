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
import { type CleanupDeps, cleanUpTerminalWorkspace } from "./cleanup";
import {
  createCommand,
  describeOutcome,
  HOST_OK_FILE,
  HOST_RESULT_FILE,
  STATUS_FILE,
  watchExitCode,
} from "./create-terminal";
import { connectHost, describeHostOutcome, type HostDeps, type HostReport } from "./host";
import type { OperationPatch, OperationStore } from "./operations";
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
  /** Where the steps of each start show up for the sidebar row. */
  operations: Pick<OperationStore, "begin" | "update" | "drop" | "snapshot">;
  /** Archives the plugin's own workspace once the sandbox is ready, if nothing else uses it. */
  cleanup: Omit<CleanupDeps, "operations" | "sleep" | "now" | "log">;
  /** Replaceable for tests, like `watch`. */
  cleanUp?: typeof cleanUpTerminalWorkspace;
  /** Aborts when the plugin stops; ends the watcher. */
  signal: AbortSignal;
}

/**
 * Checks out the target like `runCheckout`, then opens a terminal in the main checkout that runs
 * `sbx env create --clone`. Returns once the terminal is open; a watcher started in the
 * background logs how it ended and, after exit code 0, adds the sandbox as a host and creates its
 * workspace. Once the sandbox is ready, the terminal closes itself and the plugin archives its own
 * workspace in the main checkout if nothing else uses it. Starting never removes a sandbox; only
 * the archive watch does, after its workspace was archived (M17).
 * Never throws.
 *
 * Reports each step to `deps.operations`. A start that ends before the terminal is open leaves no
 * operation behind, because the modal is still open and shows the result itself.
 */
export async function runStart(
  input: StartInput,
  deps: StartDeps,
  run: RunCommand = execCommand,
  random: () => string = randomSuffix,
): Promise<StartOutput> {
  const id = deps.operations.begin({ branch: input.branch });
  const checkout = await runCheckout(input, deps.listWorkspaces, run, random);
  if (checkout.status !== "done") {
    deps.operations.drop(id);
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
    deps.operations.update(id, {
      phase: "create",
      branch,
      sandboxName,
      terminal: { workspaceId: workspace.id, terminalId: terminal.id },
    });
    // Not awaited: the RPC answers once the terminal is open. The watcher never throws.
    void watchAndLog(deps, {
      id,
      statusDir,
      statusFile,
      sandboxName,
      mainCheckout,
      workspaceId: workspace.id,
      terminalId: terminal.id,
      marked: workspace.marked,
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
    deps.operations.drop(id);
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

/** Waits `ms`; rejects when `signal` aborts. */
export const sleep = (ms: number, signal: AbortSignal) => delay(ms, undefined, { signal });
const now = () => Date.now();
const log = (message: string) => console.log(`paseo-sbx: ${message}`);

/**
 * Watches the terminal until it ends and logs the outcome. After exit code 0 it adds the sandbox
 * as a host, creates its workspace and reports the result to the wrapper and as a notification;
 * the wrapper then removes the status directory. Once the sandbox is ready and the terminal ran
 * in the plugin's own workspace, it archives that workspace if nothing else uses it. After any
 * other outcome it removes the status directory itself.
 */
async function watchAndLog(
  deps: StartDeps,
  {
    id,
    statusDir,
    statusFile,
    sandboxName,
    mainCheckout,
    workspaceId,
    terminalId,
    marked,
  }: {
    /** The operation in `deps.operations`. */
    id: string;
    statusDir: string;
    statusFile: string;
    sandboxName: string;
    mainCheckout: string;
    workspaceId: string;
    terminalId: string;
    /** Whether the terminal runs in the plugin's own workspace; only that one is archived. */
    marked: boolean;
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
  const described = describeOutcome(sandboxName, outcome);
  console.log(`paseo-sbx: ${described}`);
  if (outcome.kind === "exited" && outcome.code === 0) {
    updateUnlessStopped(deps, id, { phase: "connect" });
    const ready = await connectAndReport(deps, id, statusDir, sandboxName, mainCheckout);
    if (ready && marked && !deps.signal.aborted) {
      const cleanUp = deps.cleanUp ?? cleanUpTerminalWorkspace;
      await cleanUp(
        { ...deps.cleanup, operations: () => deps.operations.snapshot(), sleep, now, log },
        { operationId: id, workspaceId, terminalId, mainCheckout },
        deps.signal,
      );
    }
  } else {
    // Once the plugin stopped, its operations are gone; an aborted watcher reports nothing.
    if (outcome.kind !== "aborted") {
      updateUnlessStopped(deps, id, { phase: "failed", message: described });
    }
    await removeQuietly(deps, statusDir);
  }
}

/**
 * Adds the sandbox as a host and, once it is online, creates its workspace; then logs, writes and
 * sends the result. Returns whether the sandbox is ready. Never throws.
 */
async function connectAndReport(
  deps: StartDeps,
  id: string,
  statusDir: string,
  sandboxName: string,
  mainCheckout: string,
): Promise<boolean> {
  const { report, open, outcome } = await connectAndCreate(deps, sandboxName, mainCheckout);
  if (outcome !== null) {
    updateUnlessStopped(deps, id, outcome);
  }
  const ready = outcome?.phase === "ready";
  if (ready) {
    try {
      // Before the result: the wrapper looks for it once it sees the result, then closes the tab.
      await writeFile(join(statusDir, HOST_OK_FILE), "");
    } catch (error) {
      console.error(`paseo-sbx: writing the ready file to ${statusDir} failed`, error);
    }
  }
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
  return ready;
}

interface ConnectResult {
  report: HostReport;
  open?: PluginNotificationSendInput["open"];
  /** How the operation ends, with the terminal's text; null when the plugin stopped. */
  outcome: OperationPatch | null;
}

/** Connects the host, then creates the workspace; logs each step and returns the final report. */
async function connectAndCreate(
  deps: StartDeps,
  sandboxName: string,
  mainCheckout: string,
): Promise<ConnectResult> {
  const connect = deps.connectHost ?? connectHost;
  const outcome = await connect(sandboxName, { ...deps.host, sleep, now }, deps.signal);
  const hostReport = describeHostOutcome(sandboxName, outcome);
  console.log(`paseo-sbx: ${hostReport.log}`);
  if (outcome.kind === "aborted") {
    return { report: hostReport, outcome: null };
  }
  if (outcome.kind !== "online") {
    return { report: hostReport, outcome: { phase: "failed", message: hostReport.terminal } };
  }
  if (deps.signal.aborted) {
    const stopped = describeHostOutcome(sandboxName, { kind: "aborted" });
    console.log(`paseo-sbx: ${stopped.log}`);
    return { report: stopped, outcome: null };
  }
  const setUp = deps.setUpWorkspace ?? setUpSandboxWorkspace;
  const created = await setUp(
    { sandboxName, serverId: outcome.serverId, mainCheckout },
    deps.workspace,
  );
  const report = describeWorkspaceOutcome(sandboxName, created);
  console.log(`paseo-sbx: ${report.log}`);
  if (created.kind !== "created") {
    return { report, outcome: { phase: "failed", message: report.terminal } };
  }
  return {
    report,
    open: { type: "workspace", workspaceId: created.workspaceId },
    outcome: {
      phase: "ready",
      workspace: { workspaceId: created.workspaceId, serverId: outcome.serverId },
    },
  };
}

/** Changes the operation unless the plugin stopped; a stopped plugin's operations are gone. */
function updateUnlessStopped(deps: StartDeps, id: string, patch: OperationPatch): void {
  if (!deps.signal.aborted) {
    deps.operations.update(id, patch);
  }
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
