import { basename } from "node:path";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { execCommand } from "@getpaseo/plugin/server";
import type { checkoutRpc } from "../shared/sandbox";
import { gitWrite } from "./git";
import { runPreflight } from "./preflight";
import { describeFailure, type RunCommand } from "./run-command";
import { randomSuffix, sandboxName } from "./sandbox-name";
import type { ListWorkspaces } from "./workspaces";

export type CheckoutInput = RpcInput<typeof checkoutRpc>;
export type CheckoutOutput = RpcOutput<typeof checkoutRpc>;

const STALE_MESSAGE = "The repository changed since the check. Check again.";

/**
 * Checks out the preflight's target in the main checkout, but only while a fresh preflight
 * yields the fingerprint the user saw. Nothing is forced, and nothing is undone: when a git
 * command fails, the repository stays as git left it. Never throws.
 */
export async function runCheckout(
  input: CheckoutInput,
  listWorkspaces: ListWorkspaces,
  run: RunCommand = execCommand,
  random: () => string = randomSuffix,
): Promise<CheckoutOutput> {
  const { fingerprint, ...preflightInput } = input;
  const preflight = await runPreflight(preflightInput, listWorkspaces, run);
  let result: CheckoutOutput;
  let outcome: string;
  if (preflight.status === "blocked") {
    result = { status: "stale", message: preflight.message };
    outcome = `stale/${preflight.reason}`;
  } else if (preflight.fingerprint !== fingerprint) {
    result = { status: "stale", message: STALE_MESSAGE };
    outcome = "stale";
  } else {
    const { mainCheckout, currentBranch, target, targetCommit } = preflight;
    const commands: string[][] = [];
    if (target.kind === "new") {
      // A branch derived from its remote branch tracks it; a named new branch does not.
      const track = input.branch === null ? "--track" : "--no-track";
      commands.push(["switch", track, "-c", target.branch, target.startPoint]);
    } else {
      if (currentBranch !== target.branch) {
        commands.push(["switch", target.branch]);
      }
      if (target.remote !== null && target.remote.behind > 0) {
        commands.push(["merge", "--ff-only", targetCommit]);
      }
    }
    const failure = await runInOrder(run, mainCheckout, commands);
    result =
      failure === null
        ? {
            status: "done",
            mainCheckout,
            branch: target.branch,
            sandboxName: sandboxName(basename(mainCheckout), target.branch, random),
          }
        : { status: "failed", message: failure };
    outcome = result.status;
  }
  console.log(`paseo-sbx: sandbox.checkout ${input.rootPath} -> ${outcome}`);
  return result;
}

/** Runs the git `commands` one after another; returns the failure message of the first that fails. */
async function runInOrder(
  run: RunCommand,
  cwd: string,
  commands: readonly string[][],
): Promise<string | null> {
  for (const args of commands) {
    try {
      // Each command builds on the previous one.
      // oxlint-disable-next-line no-await-in-loop
      await gitWrite(run, cwd, args);
    } catch (error) {
      return describeFailure(`git ${args.join(" ")}`, error).message;
    }
  }
  return null;
}
