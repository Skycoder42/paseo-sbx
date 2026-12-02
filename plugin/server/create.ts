import { execCommand } from "@getpaseo/plugin/server";
import type { CreateEvent, CreateInput } from "../shared/sandbox";
import { planFingerprint } from "./fingerprint";
import { runPlan } from "./plan";
import { type RunCommand, sbxMessage } from "./run-command";
import { listSandboxNames, removeSandbox, SBX_TIMEOUT_MS } from "./sandboxes";
import { type StreamCommand, streamCommand } from "./stream-command";

export type { CreateEvent, CreateInput };

const STALE_MESSAGE = "The plan changed since you saw it. Run the plan again.";

type Push = (event: CreateEvent) => Promise<void>;

/**
 * Creates the sandbox the user confirmed, but only while a fresh plan yields the fingerprint
 * the user saw and no sandbox has the name yet. Streams the output of sbx; ends with `done`,
 * `stale` or `failed`. A failed create removes a sandbox it left behind; an aborted one
 * only stops sbx, which cleans up itself, and pushes nothing more. Never throws.
 */
export async function runCreate(
  input: CreateInput,
  push: Push,
  signal: AbortSignal,
  run: RunCommand = execCommand,
  stream: StreamCommand = streamCommand,
): Promise<void> {
  // An event the subscriber can no longer receive is lost either way.
  const send = (event: CreateEvent) => push(event).catch(() => undefined);
  const outcome = await create(input, send, signal, run, stream);
  if (outcome.event !== null) {
    await send(outcome.event);
  }
  console.log(`paseo-sbx: sandbox.create ${input.mainCheckout} -> ${outcome.log}`);
}

interface Outcome {
  event: CreateEvent | null;
  log: string;
}

async function create(
  input: CreateInput,
  send: Push,
  signal: AbortSignal,
  run: RunCommand,
  stream: StreamCommand,
): Promise<Outcome> {
  const { mainCheckout, sandboxName: name, fingerprint } = input;
  const plan = await runPlan(input, run);
  if (plan.status === "failed") {
    return { event: { type: "stale", message: plan.message }, log: "stale" };
  }
  if (planFingerprint(plan.output) !== fingerprint) {
    return { event: { type: "stale", message: STALE_MESSAGE }, log: "stale" };
  }

  try {
    if ((await listSandboxNames(run)).has(name)) {
      return failed(`A sandbox named ${name} already exists.`, false);
    }
  } catch (error) {
    return failed(sbxMessage(error, SBX_TIMEOUT_MS), false);
  }

  try {
    // No PATH argument: sbx then reads ./sbxenv.yaml plus the user defaults in ~/.sbxenv.yaml,
    // which an explicit PATH would skip.
    await stream("sbx", ["env", "create", "--clone", "--force", "--no-input", "--name", name], {
      cwd: mainCheckout,
      signal,
      onLine: (line) => void send({ type: "output", line }),
    });
    return { event: { type: "done" }, log: "done" };
  } catch (error) {
    if (signal.aborted) {
      return { event: null, log: "aborted" };
    }
    return cleanUp(sbxMessage(error, null), name, run);
  }
}

/** After a failed create: removes the sandbox if sbx left one behind. */
async function cleanUp(message: string, name: string, run: RunCommand): Promise<Outcome> {
  let leftBehind: boolean;
  try {
    leftBehind = (await listSandboxNames(run)).has(name);
  } catch {
    return failed(
      `${message}\nIf sbx ls shows ${name}, remove it with: sbx rm --force ${name}`,
      false,
    );
  }
  if (!leftBehind) {
    return failed(message, false);
  }
  try {
    await removeSandbox(run, name);
    return failed(message, true);
  } catch {
    return failed(`${message}\nRemove it with: sbx rm --force ${name}`, false);
  }
}

function failed(message: string, removed: boolean): Outcome {
  return {
    event: { type: "failed", message, removed },
    log: removed ? "failed, removed" : "failed",
  };
}
