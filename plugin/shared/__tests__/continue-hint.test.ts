import { describe, expect, it } from "vitest";
import { continueHint } from "../continue-hint";
import type { Target } from "../preflight";

const MAIN = "/repos/app";

function existing(behind = 0, ahead = 0): Target {
  return {
    kind: "existing",
    branch: "x",
    remote: behind === 0 && ahead === 0 ? null : { ref: "refs/remotes/origin/x", ahead, behind },
  };
}

describe("continueHint", () => {
  it("describes switching to an existing branch", () => {
    expect(continueHint(MAIN, "main", existing())).toBe(
      "Continue switches /repos/app to x and leaves it there.",
    );
  });

  it("describes the fast-forward of a branch that is behind", () => {
    expect(continueHint(MAIN, "main", existing(2))).toBe(
      "Continue switches /repos/app to x, fast-forwards it to origin/x and leaves it there.",
    );
  });

  it("does not mention a fast-forward for a branch that is ahead", () => {
    expect(continueHint(MAIN, "main", existing(0, 3))).toBe(
      "Continue switches /repos/app to x and leaves it there.",
    );
  });

  it("describes creating a new branch", () => {
    expect(
      continueHint(MAIN, "main", { kind: "new", branch: "x", startPoint: "refs/remotes/origin/x" }),
    ).toBe("Continue creates x from origin/x, switches /repos/app to it and leaves it there.");
  });

  it("describes a branch that is already checked out", () => {
    expect(continueHint(MAIN, "x", existing())).toBe("Continue keeps /repos/app on x.");
    expect(continueHint(MAIN, "x", existing(1))).toBe(
      "Continue fast-forwards x in /repos/app to origin/x and leaves it there.",
    );
  });

  it("treats a detached HEAD as another branch", () => {
    expect(continueHint(MAIN, null, existing())).toBe(
      "Continue switches /repos/app to x and leaves it there.",
    );
  });
});
