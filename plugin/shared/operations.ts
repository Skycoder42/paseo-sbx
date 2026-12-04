import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

/**
 * The steps of a sandbox start, named after the server code: `checkout` (`runCheckout`), `create`
 * (`sbx env create` in the terminal), `connect` (`connectHost` and `setUpSandboxWorkspace`), then
 * `ready` or `failed`.
 */
export const operationPhaseSchema = z.enum(["checkout", "create", "connect", "ready", "failed"]);
export type OperationPhase = z.infer<typeof operationPhaseSchema>;

export const operationSchema = z.object({
  id: z.string(),
  /** Increases on every change of any operation; orders "most recent". */
  seq: z.number().int(),
  /** Set once the operation reached ready or failed; orders the finished ones. */
  finishedSeq: z.number().int().nullable(),
  phase: operationPhaseSchema,
  branch: z.string().nullable(),
  sandboxName: z.string().nullable(),
  /** The sbx-create terminal on the Mac host, from `create` on. */
  terminal: z.object({ workspaceId: z.string(), terminalId: z.string() }).nullable(),
  /** The sandbox workspace, only in `ready`. */
  workspace: z.object({ workspaceId: z.string(), serverId: z.string() }).nullable(),
  /** The terminal text of the failure, only in `failed`. */
  message: z.string().nullable(),
});
export type Operation = z.infer<typeof operationSchema>;

/** All current operations: once on subscribe, then again after every change. Never a diff. */
export const operationsEvents = defineSubscription({
  name: "sandbox.operations",
  input: z.object({}),
  event: z.object({ operations: z.array(operationSchema) }),
});

/** Removes a finished operation (`ready` or `failed`); does nothing for a running one. */
export const dismissOperationRpc = defineRpc({
  name: "sandbox.operations.dismiss",
  input: z.object({ id: z.string() }),
  output: z.object({ dismissed: z.boolean() }),
});

/** The row's label while nothing runs. */
export const IDLE_LABEL = "SBX ready";

/**
 * The operation the row shows: the earliest finished one, else the most recently changed one,
 * else null. A finished operation stays until it is dismissed, so the user sees every outcome.
 */
export function pickDisplayed(operations: readonly Operation[]): Operation | null {
  let finished: Operation | null = null;
  let finishedSeq = Infinity;
  let latest: Operation | null = null;
  for (const operation of operations) {
    if (operation.finishedSeq !== null) {
      if (operation.finishedSeq < finishedSeq) {
        finished = operation;
        finishedSeq = operation.finishedSeq;
      }
    } else if (latest === null || operation.seq > latest.seq) {
      latest = operation;
    }
  }
  return finished ?? latest;
}

/** The row's label; `IDLE_LABEL` for null. */
export function describeOperation(operation: Operation | null): string {
  if (operation === null) {
    return IDLE_LABEL;
  }
  const name = operation.sandboxName ?? "SBX";
  switch (operation.phase) {
    case "checkout":
      return operation.branch === null ? "Checking out" : `Checking out ${operation.branch}`;
    case "create":
      return `Creating ${name}`;
    case "connect":
      return `Connecting ${name}`;
    case "ready":
      return `${name} ready`;
    case "failed":
      return `${name} failed`;
  }
}

export type RowAction =
  | { kind: "none" }
  | { kind: "focus-terminal"; workspaceId: string; terminalId: string }
  /** `dismiss` is the id of the operation to dismiss after opening. */
  | { kind: "open-workspace"; workspaceId: string; serverId: string; dismiss: string }
  | { kind: "focus-terminal-and-dismiss"; workspaceId: string; terminalId: string; dismiss: string }
  | { kind: "dismiss"; id: string };

/** What a press on the row does. */
export function rowAction(operation: Operation | null): RowAction {
  if (operation === null) {
    return { kind: "none" };
  }
  const { id, terminal, workspace } = operation;
  switch (operation.phase) {
    case "checkout":
      return { kind: "none" };
    case "create":
    case "connect":
      return terminal === null ? { kind: "none" } : { kind: "focus-terminal", ...terminal };
    case "ready":
      return workspace === null
        ? { kind: "dismiss", id }
        : { kind: "open-workspace", ...workspace, dismiss: id };
    case "failed":
      return terminal === null
        ? { kind: "dismiss", id }
        : { kind: "focus-terminal-and-dismiss", ...terminal, dismiss: id };
  }
}
