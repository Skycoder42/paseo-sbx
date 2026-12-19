import { randomUUID } from "node:crypto";
import type { Operation } from "../shared/operations";

/** The fields of an operation a step may change; the store owns `id`, `seq` and `finishedSeq`. */
export type OperationPatch = Partial<Omit<Operation, "id" | "seq" | "finishedSeq">>;

export type OperationsListener = (operations: Operation[]) => void | Promise<void>;

/**
 * The sandbox starts the plugin runs right now, in memory only: a plugin or daemon restart loses
 * them (approach A of the plan). `snapshot()` is the seam for persisting them later.
 */
export interface OperationStore {
  /** Adds an operation in `checkout` and returns its id. */
  begin(input: { branch: string | null }): string;
  /** Changes an operation; ignores unknown ids. Sets seq, and finishedSeq on ready/failed. */
  update(id: string, patch: OperationPatch): void;
  /** Removes an operation without a trace (checkout stale/failed, plugin stop). */
  drop(id: string): void;
  /** Removes a finished operation; false for running or unknown ones. */
  dismiss(id: string): boolean;
  /** Copies of all operations, oldest first. */
  snapshot(): Operation[];
  /** Calls `listener` at once with the snapshot, then after every change. Returns the removal. */
  watch(listener: OperationsListener): () => void;
}

/** The sandboxes whose start is still in `checkout`, `create` or `connect`. */
export function busySandboxes(operations: readonly Operation[]): Set<string> {
  const names = new Set<string>();
  for (const operation of operations) {
    if (!isFinished(operation) && operation.sandboxName !== null) {
      names.add(operation.sandboxName);
    }
  }
  return names;
}

function isFinished(operation: Operation): boolean {
  return operation.phase === "ready" || operation.phase === "failed";
}

export function createOperationStore(newId: () => string = randomUUID): OperationStore {
  const operations = new Map<string, Operation>();
  const listeners = new Set<OperationsListener>();
  let seq = 0;

  const snapshot = () => [...operations.values()].map((operation) => structuredClone(operation));

  const report = (listener: OperationsListener) => {
    const failed = (error: unknown) =>
      console.error("paseo-sbx: reporting operations failed", error);
    try {
      Promise.resolve(listener(snapshot())).catch(failed);
    } catch (error) {
      failed(error);
    }
  };

  const changed = () => {
    for (const listener of listeners) {
      report(listener);
    }
  };

  return {
    begin({ branch }) {
      const id = newId();
      seq += 1;
      operations.set(id, {
        id,
        seq,
        finishedSeq: null,
        phase: "checkout",
        branch,
        sandboxName: null,
        terminal: null,
        workspace: null,
        message: null,
      });
      changed();
      return id;
    },
    update(id, patch) {
      const current = operations.get(id);
      if (current === undefined) {
        return;
      }
      seq += 1;
      const next: Operation = { ...current, ...patch, seq };
      if (next.finishedSeq === null && isFinished(next)) {
        next.finishedSeq = seq;
      }
      operations.set(id, next);
      changed();
    },
    drop(id) {
      if (operations.delete(id)) {
        changed();
      }
    },
    dismiss(id) {
      const current = operations.get(id);
      if (current === undefined || !isFinished(current)) {
        return false;
      }
      operations.delete(id);
      changed();
      return true;
    },
    snapshot,
    watch(listener) {
      listeners.add(listener);
      report(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
