import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { execCommand } from "@getpaseo/plugin/server";
import type { planRpc } from "../shared/sandbox";
import { git, tryGit } from "./git";
import { describeFailure, type RunCommand } from "./run-command";

export type PlanInput = RpcInput<typeof planRpc>;
export type PlanOutput = RpcOutput<typeof planRpc>;

export const PLAN_TIMEOUT_MS = 60_000;

/**
 * Runs `sbx env plan` for the sandbox about to be created, but only while the main checkout is
 * still on `branch` and clean, so the plan never describes another state. The output is passed
 * on as text, never interpreted. Never throws.
 */
export async function runPlan(
  input: PlanInput,
  run: RunCommand = execCommand,
): Promise<PlanOutput> {
  let result: PlanOutput;
  try {
    result = await plan(input, run);
  } catch (error) {
    result = { status: "failed", message: describeFailure("git", error).message };
  }
  console.log(`paseo-sbx: sandbox.plan ${input.mainCheckout} -> ${result.status}`);
  return result;
}

async function plan(input: PlanInput, run: RunCommand): Promise<PlanOutput> {
  const { mainCheckout, branch, sandboxName } = input;
  const head = await tryGit(run, mainCheckout, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const current = head?.trim() ?? null;
  if (current !== branch) {
    return {
      status: "failed",
      message: `${mainCheckout} is no longer on ${branch} (now ${current ?? "a detached HEAD"}). Switch back to ${branch} and run the plan again.`,
    };
  }
  const status = await git(run, mainCheckout, [
    "status",
    "--porcelain",
    "--untracked-files=normal",
  ]);
  if (status.trim().length > 0) {
    return {
      status: "failed",
      message: `${mainCheckout} has uncommitted changes. Commit or stash them and run the plan again.`,
    };
  }
  try {
    // No PATH argument: sbx then reads ./sbxenv.yaml plus the user defaults in ~/.sbxenv.yaml,
    // which an explicit PATH would skip.
    const { stdout } = await run(
      "sbx",
      ["env", "plan", "--clone", "--no-input", "--name", sandboxName],
      { cwd: mainCheckout, timeout: PLAN_TIMEOUT_MS },
    );
    return { status: "ok", output: stdout };
  } catch (error) {
    return { status: "failed", message: sbxMessage(error) };
  }
}

/** sbx prints `error: …` on stderr, followed by a `try: …` hint that only fits a terminal. */
function sbxMessage(error: unknown): string {
  const raw = typeof error === "object" && error !== null ? field(error, "stderr") : undefined;
  const stderr = typeof raw === "string" ? raw : "";
  const message = stderr
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("try:"))
    .join("\n")
    .trim();
  if (message.length > 0) {
    return message;
  }
  // Keeps the try line, which describeFailure would show as the first line of stderr, out.
  const withoutStderr =
    typeof error === "object" && error !== null
      ? {
          code: field(error, "code"),
          killed: field(error, "killed"),
          signal: field(error, "signal"),
          message: field(error, "message"),
        }
      : error;
  return describeFailure("sbx", withoutStderr, PLAN_TIMEOUT_MS).message;
}

function field(value: object, key: string): unknown {
  return (value as Record<string, unknown>)[key];
}
