import { createHash } from "node:crypto";
import type { PreflightWarning, Target } from "../shared/preflight";
import type { PreflightInput } from "./preflight";

/** The parts of a "ready" preflight result that describe the state of the repository. */
export interface FingerprintState {
  mainCheckout: string;
  currentBranch: string | null;
  target: Target;
  targetCommit: string;
  warnings: readonly PreflightWarning[];
}

/**
 * Identifies what a "ready" preflight showed, so that `sandbox.checkout` can tell whether the
 * repository drifted since. This is the only place that decides what belongs to that state.
 *
 * Every value is placed into an array in a fixed order, so the key order of the objects does
 * not matter. Warnings are sorted by reason. A `workspaces-unknown` warning counts only by its
 * reason: the query behind it can fail sporadically, and its message carries no state.
 */
export function preflightFingerprint(input: PreflightInput, state: FingerprintState): string {
  const { baseRef } = input;
  const { target } = state;
  const parts = [
    input.projectId,
    input.rootPath,
    baseRef.type === "branch" ? ["branch", baseRef.name] : ["change-request", baseRef.number],
    input.branch,
    state.mainCheckout,
    state.currentBranch,
    target.kind === "new"
      ? ["new", target.branch, target.startPoint]
      : [
          "existing",
          target.branch,
          target.remote === null
            ? null
            : [target.remote.ref, target.remote.ahead, target.remote.behind],
        ],
    state.targetCommit,
    state.warnings
      .map(({ reason, message }): [string, string | null] => [
        reason,
        reason === "workspaces-unknown" ? null : message,
      ])
      .toSorted(
        ([reasonA, a], [reasonB, b]) => compare(reasonA, reasonB) || compare(a ?? "", b ?? ""),
      ),
  ];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function compare(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

/**
 * Identifies the plan the user confirmed, so that `sandbox.create` can tell whether running the
 * plan again would show something else. The output of `sbx env plan` is stable for the same
 * state, so the text itself is the state.
 */
export function planFingerprint(output: string): string {
  return createHash("sha256").update(output).digest("hex");
}
