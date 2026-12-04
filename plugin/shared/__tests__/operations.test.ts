import { describe, expect, it } from "vitest";
import {
  describeOperation,
  type Operation,
  operationsEvents,
  pickDisplayed,
  rowAction,
} from "../operations";

const TERMINAL = { workspaceId: "wks_mac", terminalId: "term-1" };
const WORKSPACE = { workspaceId: "wks_sbx", serverId: "srv_sbx" };

function operation(overrides: Partial<Operation> = {}): Operation {
  return {
    id: "a",
    seq: 1,
    finishedSeq: null,
    phase: "create",
    branch: "feature/x",
    sandboxName: "app-feature-x-ab12",
    terminal: TERMINAL,
    workspace: null,
    message: null,
    ...overrides,
  };
}

describe("pickDisplayed", () => {
  const runningA = operation({ id: "a", seq: 1 });
  const runningB = operation({ id: "b", seq: 2 });
  const readyA = operation({
    id: "a",
    seq: 3,
    finishedSeq: 3,
    phase: "ready",
    workspace: WORKSPACE,
  });
  const changedB = operation({ id: "b", seq: 4, phase: "connect" });
  const failedA = operation({ id: "a", seq: 5, finishedSeq: 5, phase: "failed", message: "boom" });
  const readyB = operation({
    id: "b",
    seq: 3,
    finishedSeq: 3,
    phase: "ready",
    workspace: WORKSPACE,
  });

  it.each([
    ["nothing for no operations", [], null],
    ["the only operation", [runningA], runningA],
    ["the most recently changed running operation", [runningA, runningB], runningB],
    ["a finished operation over a more recent running one", [changedB, readyA], readyA],
    ["the earlier finished of two finished operations", [failedA, readyB], readyB],
    ["the earlier finished one in either order", [readyB, failedA], readyB],
    ["the earliest finished one among running ones", [runningA, readyB, changedB], readyB],
  ])("picks %s", (_name, operations, expected) => {
    expect(pickDisplayed(operations)).toBe(expected);
  });
});

describe("describeOperation", () => {
  it.each([
    ["no operation", null, "SBX ready"],
    [
      "checkout with a branch",
      operation({ phase: "checkout", sandboxName: null }),
      "Checking out feature/x",
    ],
    [
      "checkout without a branch",
      operation({ phase: "checkout", branch: null, sandboxName: null }),
      "Checking out",
    ],
    ["create", operation({ phase: "create" }), "Creating app-feature-x-ab12"],
    ["connect", operation({ phase: "connect" }), "Connecting app-feature-x-ab12"],
    ["ready", operation({ phase: "ready" }), "app-feature-x-ab12 ready"],
    ["failed", operation({ phase: "failed" }), "app-feature-x-ab12 failed"],
    [
      "failed without a sandbox name",
      operation({ phase: "failed", sandboxName: null }),
      "SBX failed",
    ],
  ])("describes %s", (_name, value, expected) => {
    expect(describeOperation(value)).toBe(expected);
  });
});

describe("rowAction", () => {
  it.each([
    ["no operation", null, { kind: "none" }],
    ["checkout", operation({ phase: "checkout", terminal: null }), { kind: "none" }],
    ["create", operation({ phase: "create" }), { kind: "focus-terminal", ...TERMINAL }],
    ["create without a terminal", operation({ phase: "create", terminal: null }), { kind: "none" }],
    ["connect", operation({ phase: "connect" }), { kind: "focus-terminal", ...TERMINAL }],
    [
      "connect without a terminal",
      operation({ phase: "connect", terminal: null }),
      { kind: "none" },
    ],
    [
      "ready",
      operation({ phase: "ready", workspace: WORKSPACE }),
      { kind: "open-workspace", ...WORKSPACE, dismiss: "a" },
    ],
    ["ready without a workspace", operation({ phase: "ready" }), { kind: "dismiss", id: "a" }],
    [
      "failed",
      operation({ phase: "failed" }),
      { kind: "focus-terminal-and-dismiss", ...TERMINAL, dismiss: "a" },
    ],
    [
      "failed without a terminal",
      operation({ phase: "failed", terminal: null }),
      { kind: "dismiss", id: "a" },
    ],
  ])("answers %s", (_name, value, expected) => {
    expect(rowAction(value)).toEqual(expected);
  });
});

describe("operationsEvents", () => {
  it("accepts a list of operations", () => {
    expect(operationsEvents.event.safeParse({ operations: [operation()] }).success).toBe(true);
  });

  it("rejects an event without operations", () => {
    expect(operationsEvents.event.safeParse({}).success).toBe(false);
  });
});
