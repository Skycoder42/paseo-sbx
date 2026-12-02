import type { Target } from "./preflight";
import { shortRef } from "./refs";

/**
 * The note above Continue: what checking out the target does to the main checkout. Nothing is
 * undone afterwards, so the note says that the checkout stays that way.
 */
export function continueHint(
  mainCheckout: string,
  currentBranch: string | null,
  target: Target,
): string {
  const { branch } = target;
  if (target.kind === "new") {
    return `Continue creates ${branch} from ${shortRef(target.startPoint)}, switches ${mainCheckout} to it and leaves it there.`;
  }
  const remote =
    target.remote !== null && target.remote.behind > 0 ? shortRef(target.remote.ref) : null;
  if (currentBranch === branch) {
    return remote === null
      ? `Continue keeps ${mainCheckout} on ${branch}.`
      : `Continue fast-forwards ${branch} in ${mainCheckout} to ${remote} and leaves it there.`;
  }
  return remote === null
    ? `Continue switches ${mainCheckout} to ${branch} and leaves it there.`
    : `Continue switches ${mainCheckout} to ${branch}, fast-forwards it to ${remote} and leaves it there.`;
}
