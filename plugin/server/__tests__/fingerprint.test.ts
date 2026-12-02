import { describe, expect, it } from "vitest";
import { planFingerprint, preflightFingerprint, type FingerprintState } from "../fingerprint";
import type { PreflightInput } from "../preflight";

const INPUT: PreflightInput = {
  projectId: "project-1",
  rootPath: "/repo",
  baseRef: { type: "branch", name: "refs/remotes/origin/x" },
  branch: null,
};

const STATE: FingerprintState = {
  mainCheckout: "/repo",
  currentBranch: "main",
  target: {
    kind: "existing",
    branch: "x",
    remote: { ref: "refs/remotes/origin/x", ahead: 0, behind: 2 },
  },
  targetCommit: "a".repeat(40),
  warnings: [
    { reason: "no-paseo-kit", message: "no kit" },
    { reason: "workspace-on-checkout", message: "Workspace “A” works in /repo." },
  ],
};

const BASE = preflightFingerprint(INPUT, STATE);

describe("preflightFingerprint", () => {
  it("is a SHA-256 in hex", () => {
    expect(BASE).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is the same for the same state, whatever the key order", () => {
    const reordered: FingerprintState = {
      warnings: STATE.warnings,
      targetCommit: STATE.targetCommit,
      target: {
        remote: { behind: 2, ahead: 0, ref: "refs/remotes/origin/x" },
        branch: "x",
        kind: "existing",
      },
      currentBranch: STATE.currentBranch,
      mainCheckout: STATE.mainCheckout,
    };
    const input: PreflightInput = {
      branch: null,
      baseRef: { name: "refs/remotes/origin/x", type: "branch" },
      rootPath: "/repo",
      projectId: "project-1",
    };

    expect(preflightFingerprint(input, reordered)).toBe(BASE);
  });

  it("ignores the order of the warnings", () => {
    const warnings = STATE.warnings.toReversed();

    expect(preflightFingerprint(INPUT, { ...STATE, warnings })).toBe(BASE);
  });

  it.each<[string, PreflightInput, FingerprintState]>([
    ["projectId", { ...INPUT, projectId: "project-2" }, STATE],
    ["rootPath", { ...INPUT, rootPath: "/other" }, STATE],
    ["baseRef", { ...INPUT, baseRef: { type: "branch", name: "main" } }, STATE],
    ["branch", { ...INPUT, branch: "x" }, STATE],
    ["mainCheckout", INPUT, { ...STATE, mainCheckout: "/other" }],
    ["currentBranch", INPUT, { ...STATE, currentBranch: null }],
    ["targetCommit", INPUT, { ...STATE, targetCommit: "b".repeat(40) }],
    [
      "target.kind",
      INPUT,
      { ...STATE, target: { kind: "new", branch: "x", startPoint: "refs/remotes/origin/x" } },
    ],
    ["target.remote", INPUT, { ...STATE, target: { kind: "existing", branch: "x", remote: null } }],
    [
      "target.remote.behind",
      INPUT,
      {
        ...STATE,
        target: {
          kind: "existing",
          branch: "x",
          remote: { ref: "refs/remotes/origin/x", ahead: 0, behind: 3 },
        },
      },
    ],
    ["a missing warning", INPUT, { ...STATE, warnings: STATE.warnings.slice(1) }],
    [
      "the workspaces of a warning",
      INPUT,
      {
        ...STATE,
        warnings: [
          STATE.warnings[0]!,
          { reason: "workspace-on-checkout", message: "Workspace “B” works in /repo." },
        ],
      },
    ],
  ])("changes with %s", (_field, input, state) => {
    expect(preflightFingerprint(input, state)).not.toBe(BASE);
  });

  it("ignores the message of workspaces-unknown, but not the warning itself", () => {
    const unknown = (message: string): FingerprintState => ({
      ...STATE,
      warnings: [{ reason: "workspaces-unknown", message }],
    });

    expect(preflightFingerprint(INPUT, unknown("first"))).toBe(
      preflightFingerprint(INPUT, unknown("second")),
    );
    expect(preflightFingerprint(INPUT, unknown("first"))).not.toBe(
      preflightFingerprint(INPUT, { ...STATE, warnings: [] }),
    );
  });

  it("ignores status and fingerprint fields of a full preflight result", () => {
    const result = { status: "ready" as const, fingerprint: "old", ...STATE };

    expect(preflightFingerprint(INPUT, result)).toBe(BASE);
  });
});

describe("planFingerprint", () => {
  const OUTPUT = "SANDBOX\n  + x\n\n2 to add · 0 to change · 0 to destroy · 1 to run\n";

  it("is a SHA-256 in hex", () => {
    expect(planFingerprint(OUTPUT)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is the same for the same output", () => {
    expect(planFingerprint(OUTPUT)).toBe(planFingerprint(`${OUTPUT}`));
  });

  it("changes with any change of the output", () => {
    expect(planFingerprint(OUTPUT.replace("+ x", "+ y"))).not.toBe(planFingerprint(OUTPUT));
    expect(planFingerprint(`${OUTPUT} `)).not.toBe(planFingerprint(OUTPUT));
  });
});
