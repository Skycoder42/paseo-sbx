import { defineRpc, type RpcInput, type RpcOutput } from "@getpaseo/plugin";
import { z } from "zod";
import { preflightRpc } from "./preflight";

/** The preflight input plus the fingerprint of the preflight the user saw. */
const sandboxInput = preflightRpc.input.extend({ fingerprint: z.string() });

const checkedOut = z.object({
  status: z.literal("done"),
  mainCheckout: z.string(),
  branch: z.string(),
  sandboxName: z.string(),
});
const stale = z.object({ status: z.literal("stale"), message: z.string() });
const failed = z.object({ status: z.literal("failed"), message: z.string() });

/** The result of checking out the target, the first half of `sandbox.start`. */
export const checkoutOutput = z.discriminatedUnion("status", [checkedOut, stale, failed]);

/**
 * Checks out the target branch in the main checkout and opens a terminal there that runs
 * `sbx env create --clone`. Answers `stale` without changing anything when a fresh preflight is
 * blocked or yields another fingerprint. Returns once the terminal is open, not when sbx ends.
 */
export const startRpc = defineRpc({
  name: "sandbox.start",
  input: sandboxInput,
  output: z.discriminatedUnion("status", [
    checkedOut.extend({
      workspaceId: z.string(),
      terminalId: z.string(),
      /** Whether the plugin created the workspace for the terminal. */
      workspaceCreated: z.boolean(),
    }),
    stale,
    failed,
  ]),
});

export type StartInput = RpcInput<typeof startRpc>;
export type StartOutput = RpcOutput<typeof startRpc>;
/** The input of the checkout half; the same as the input of `sandbox.start`. */
export type CheckoutInput = StartInput;

/** The name of the terminal that creates the sandbox, and of the workspace the plugin creates for it. */
export function sbxCreateLabel(sandboxName: string): string {
  return `[sbx-create] ${sandboxName}`;
}
