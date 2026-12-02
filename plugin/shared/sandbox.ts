import { defineRpc, type RpcInput } from "@getpaseo/plugin";
import { z } from "zod";
import { preflightRpc } from "./preflight";

/**
 * Checks out the target branch in the main checkout. Takes the preflight input and the
 * fingerprint of the preflight the user saw; answers `stale` without changing anything when a
 * fresh preflight is blocked or yields another fingerprint.
 */
export const checkoutRpc = defineRpc({
  name: "sandbox.checkout",
  input: preflightRpc.input.extend({ fingerprint: z.string() }),
  output: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("done"),
      mainCheckout: z.string(),
      branch: z.string(),
      sandboxName: z.string(),
    }),
    z.object({ status: z.literal("stale"), message: z.string() }),
    z.object({ status: z.literal("failed"), message: z.string() }),
  ]),
});

export type CheckoutInput = RpcInput<typeof checkoutRpc>;

/**
 * Runs `sbx env plan` for the checked-out branch. Can be repeated, e.g. after the user fixed and
 * committed the sbxenv.yaml.
 */
export const planRpc = defineRpc({
  name: "sandbox.plan",
  input: z.object({ mainCheckout: z.string(), branch: z.string(), sandboxName: z.string() }),
  output: z.discriminatedUnion("status", [
    z.object({ status: z.literal("ok"), output: z.string() }),
    z.object({ status: z.literal("failed"), message: z.string() }),
  ]),
});
