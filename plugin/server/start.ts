import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { execCommand } from "@getpaseo/plugin/server";
import { sbxCreateLabel, type StartInput, type StartOutput } from "../shared/sandbox";
import { runCheckout } from "./checkout";
import { createCommand, describeOutcome, watchExitCode } from "./create-terminal";
import type { RunCommand } from "./run-command";
import { randomSuffix } from "./sandbox-name";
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
  /** Creates a fresh directory for the status file. */
  makeStatusDir(): Promise<string>;
  removeDir(path: string): Promise<void>;
  /** Renames a workspace; used only on the plugin's own workspace. */
  setWorkspaceTitle(workspaceId: string, title: string): Promise<void>;
  /** Replaceable for tests. */
  watch?: typeof watchExitCode;
  /** Aborts when the plugin stops; ends the watcher. */
  signal: AbortSignal;
}

/**
 * Checks out the target like `runCheckout`, then opens a terminal in the main checkout that runs
 * `sbx env create --clone`. Returns once the terminal is open; a watcher started in the
 * background logs how it ended. The plugin never removes a sandbox. Never throws.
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
    const statusFile = join(statusDir, "exit-code");
    const terminal = await deps.createTerminal({
      workspaceId: workspace.id,
      cwd: mainCheckout,
      name: label,
      ...createCommand(statusFile, sandboxName),
    });
    // Not awaited: the RPC answers once the terminal is open. The watcher never throws.
    void watchAndLog(deps, statusDir, statusFile, sandboxName, workspace.id, terminal.id);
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

/** Watches the terminal until it ends; logs the outcome and removes the status directory. */
async function watchAndLog(
  deps: StartDeps,
  statusDir: string,
  statusFile: string,
  sandboxName: string,
  workspaceId: string,
  terminalId: string,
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
      sleep: (ms, signal) => delay(ms, undefined, { signal }),
      now: () => Date.now(),
    },
    deps.signal,
  );
  console.log(`paseo-sbx: ${describeOutcome(sandboxName, outcome)}`);
  await removeQuietly(deps, statusDir);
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
