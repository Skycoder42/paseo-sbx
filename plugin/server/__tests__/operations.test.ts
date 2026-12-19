import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Operation } from "../../shared/operations";
import { busySandboxes, createOperationStore, type OperationsListener } from "../operations";

const TERMINAL = { workspaceId: "wks_mac", terminalId: "term-1" };
const WORKSPACE = { workspaceId: "wks_sbx", serverId: "srv_sbx" };

/** A store whose ids are "op-1", "op-2", … */
function store() {
  let next = 0;
  return createOperationStore(() => {
    next += 1;
    return `op-${next}`;
  });
}

/** Lets rejected listener promises settle. */
async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createOperationStore", () => {
  it("reports the snapshot at once and after every change", () => {
    const operations = store();
    const events: Operation[][] = [];
    operations.watch((list) => {
      events.push(list);
    });
    expect(events).toEqual([[]]);

    const id = operations.begin({ branch: "feature/x" });
    operations.update(id, { phase: "create", sandboxName: "app-x", terminal: TERMINAL });

    expect(events).toHaveLength(3);
    expect(events[1]).toEqual([
      {
        id: "op-1",
        seq: 1,
        finishedSeq: null,
        phase: "checkout",
        branch: "feature/x",
        sandboxName: null,
        terminal: null,
        workspace: null,
        message: null,
      },
    ]);
    expect(events[2]).toEqual([
      expect.objectContaining({
        id,
        seq: 2,
        phase: "create",
        sandboxName: "app-x",
        terminal: TERMINAL,
      }),
    ]);
    expect(operations.snapshot()).toEqual(events[2]);
  });

  it("hands out copies, so listeners cannot change the store", () => {
    const operations = store();
    const id = operations.begin({ branch: null });
    const [first] = operations.snapshot();
    first!.phase = "ready";
    expect(operations.snapshot()[0]).toMatchObject({ id, phase: "checkout" });
  });

  it("increases seq on every change and sets finishedSeq once", () => {
    const operations = store();
    const a = operations.begin({ branch: "a" });
    const b = operations.begin({ branch: "b" });
    operations.update(a, { phase: "create" });
    operations.update(a, { phase: "ready", workspace: WORKSPACE });
    operations.update(a, { message: "later" });

    const byId = new Map(operations.snapshot().map((operation) => [operation.id, operation]));
    expect(byId.get(b)).toMatchObject({ seq: 2, finishedSeq: null });
    expect(byId.get(a)).toMatchObject({ seq: 5, finishedSeq: 4, phase: "ready", message: "later" });
  });

  it("sets finishedSeq on failed as well", () => {
    const operations = store();
    const id = operations.begin({ branch: null });
    operations.update(id, { phase: "failed", message: "boom" });
    expect(operations.snapshot()[0]).toMatchObject({ seq: 2, finishedSeq: 2, message: "boom" });
  });

  it("dismisses finished operations only", () => {
    const operations = store();
    const running = operations.begin({ branch: null });
    const ready = operations.begin({ branch: null });
    const failed = operations.begin({ branch: null });
    operations.update(running, { phase: "create" });
    operations.update(ready, { phase: "ready" });
    operations.update(failed, { phase: "failed" });
    const listener = vi.fn<OperationsListener>();
    operations.watch(listener);
    listener.mockClear();

    expect(operations.dismiss(running)).toBe(false);
    expect(operations.dismiss("unknown")).toBe(false);
    expect(listener).not.toHaveBeenCalled();

    expect(operations.dismiss(ready)).toBe(true);
    expect(operations.dismiss(failed)).toBe(true);
    expect(operations.dismiss(ready)).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(operations.snapshot().map((operation) => operation.id)).toEqual([running]);
  });

  it("drops an operation without reporting it as finished", () => {
    const operations = store();
    const id = operations.begin({ branch: null });
    const events: Operation[][] = [];
    operations.watch((list) => {
      events.push(list);
    });
    operations.drop(id);
    operations.drop(id);
    expect(events).toEqual([[expect.objectContaining({ id, phase: "checkout" })], []]);
  });

  it("ignores updates of unknown ids", () => {
    const operations = store();
    const listener = vi.fn<OperationsListener>();
    operations.watch(listener);
    operations.update("unknown", { phase: "ready" });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(operations.snapshot()).toEqual([]);
  });

  it("stops reporting after the watcher was removed", () => {
    const operations = store();
    const listener = vi.fn<OperationsListener>();
    const stop = operations.watch(listener);
    stop();
    operations.begin({ branch: null });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("keeps reporting to others when a listener throws or rejects", async () => {
    const operations = store();
    const thrown = new Error("thrown");
    const rejected = new Error("rejected");
    operations.watch(() => {
      throw thrown;
    });
    operations.watch(() => Promise.reject(rejected));
    const listener = vi.fn<OperationsListener>();
    operations.watch(listener);

    operations.begin({ branch: null });
    await flush();

    expect(listener).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalledWith("paseo-sbx: reporting operations failed", thrown);
    expect(console.error).toHaveBeenCalledWith("paseo-sbx: reporting operations failed", rejected);
  });

  it("uses random ids by default", () => {
    const operations = createOperationStore();
    const a = operations.begin({ branch: null });
    const b = operations.begin({ branch: null });
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(b).not.toBe(a);
  });
});

describe("busySandboxes", () => {
  function operation(
    phase: Operation["phase"],
    sandboxName: string | null,
    id = sandboxName ?? phase,
  ): Operation {
    return {
      id,
      seq: 1,
      finishedSeq: phase === "ready" || phase === "failed" ? 1 : null,
      phase,
      branch: null,
      sandboxName,
      terminal: null,
      workspace: null,
      message: null,
    };
  }

  it("names the sandboxes of running operations only", () => {
    expect(
      busySandboxes([
        operation("checkout", null),
        operation("create", "sbx-create"),
        operation("connect", "sbx-connect"),
        operation("ready", "sbx-ready"),
        operation("failed", "sbx-failed"),
      ]),
    ).toEqual(new Set(["sbx-create", "sbx-connect"]));
  });

  it("is empty without operations", () => {
    expect(busySandboxes([])).toEqual(new Set());
  });
});
