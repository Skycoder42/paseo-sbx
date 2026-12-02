import {
  defineRpc,
  defineSubscription,
  type RpcInput,
  type SubscriptionEvent,
  type SubscriptionInput,
} from "@getpaseo/plugin";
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
    z.object({ status: z.literal("ok"), output: z.string(), fingerprint: z.string() }),
    z.object({ status: z.literal("failed"), message: z.string() }),
  ]),
});

/**
 * Creates the sandbox with `sbx env create --clone --force`, but only while a fresh plan yields
 * the fingerprint of the plan the user confirmed. Streams the output of sbx line by line and
 * ends with `done`, `stale` or `failed`. Releasing the subscription stops sbx, which then cleans
 * up after itself; no further event follows.
 */
export const createSubscription = defineSubscription({
  name: "sandbox.create",
  input: planRpc.input.extend({ fingerprint: z.string() }),
  event: z.discriminatedUnion("type", [
    z.object({ type: z.literal("output"), line: z.string() }),
    z.object({ type: z.literal("done") }),
    z.object({ type: z.literal("stale"), message: z.string() }),
    z.object({ type: z.literal("failed"), message: z.string(), removed: z.boolean() }),
  ]),
});

export type CreateInput = SubscriptionInput<typeof createSubscription>;
export type CreateEvent = SubscriptionEvent<typeof createSubscription>;
