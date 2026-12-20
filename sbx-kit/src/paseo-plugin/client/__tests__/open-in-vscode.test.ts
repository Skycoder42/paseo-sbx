import { describe, expect, it, vi } from "vitest";
import {
  applyUpdate,
  BRIDGE_KEY,
  createButtonSet,
  diffButtons,
  MISSING_BRIDGE,
  type OpenInEditorAction,
  type Removable,
  sendAction,
  watchWorkspaces,
  type WorkspaceEntry,
  type WorkspaceSource,
  workspaceIds,
} from "../open-in-vscode";

const ACTION: OpenInEditorAction = {
  type: "open-in-editor",
  editor: "vscode",
  workspaceId: "wks_a",
};

describe("sendAction", () => {
  it("sends the action over a bridge of version 1", async () => {
    const send = vi.fn<(action: unknown) => Promise<void>>(() => Promise.resolve());
    const target = { [Symbol.for("paseo-sbx/bridge")]: { version: 1, send } };

    await sendAction(target, ACTION);
    expect(send).toHaveBeenCalledExactlyOnceWith(ACTION);
  });

  it.each([
    ["no bridge", {}],
    [
      "a bridge of another version",
      { [BRIDGE_KEY]: { version: 2, send: () => Promise.resolve() } },
    ],
    ["something else", { [BRIDGE_KEY]: "bridge" }],
  ])("rejects with %s", async (_case, target) => {
    await expect(sendAction(target, ACTION)).rejects.toThrow(MISSING_BRIDGE);
  });

  it("passes on the error of the Mac", async () => {
    const target = {
      [BRIDGE_KEY]: { version: 1, send: () => Promise.reject(new Error("code failed")) },
    };

    await expect(sendAction(target, ACTION)).rejects.toThrow("code failed");
  });
});

describe("diffButtons", () => {
  it("adds the missing and removes the surplus buttons", () => {
    expect(diffButtons(new Set(["a", "b"]), new Set(["b", "c"]))).toEqual({
      add: ["c"],
      remove: ["a"],
    });
  });

  it("changes nothing when both match", () => {
    expect(diffButtons(new Set(["a"]), new Set(["a"]))).toEqual({ add: [], remove: [] });
  });
});

describe("createButtonSet", () => {
  function setUp() {
    const removed: string[] = [];
    const add = vi.fn<(workspaceId: string) => Removable>((id) => ({
      remove: () => removed.push(id),
    }));
    return { buttons: createButtonSet(add), add, removed };
  }

  it("adds each button once and removes those no longer wanted", () => {
    const { buttons, add, removed } = setUp();

    buttons.sync(new Set(["a", "b"]));
    buttons.sync(new Set(["b", "c"]));
    buttons.sync(new Set(["b", "c"]));

    expect(add.mock.calls.map(([id]) => id)).toEqual(["a", "b", "c"]);
    expect(removed).toEqual(["a"]);
  });

  it("removes every button on clear", () => {
    const { buttons, removed } = setUp();

    buttons.sync(new Set(["a", "b"]));
    buttons.clear();

    expect(removed).toEqual(["a", "b"]);
  });
});

describe("workspaceIds", () => {
  it("leaves out workspaces being archived", () => {
    expect(
      workspaceIds([
        { id: "a" },
        { id: "b", archivingAt: "2026-12-20T10:00:00Z" },
        { id: "c", archivingAt: null },
      ]),
    ).toEqual(new Set(["a", "c"]));
  });
});

describe("applyUpdate", () => {
  const ids = new Set(["a", "b"]);
  const upsert = (workspace: WorkspaceEntry) => ({
    type: "workspace_update",
    payload: { kind: "upsert", workspace },
  });

  it("adds a new workspace", () => {
    expect(applyUpdate(ids, upsert({ id: "c" }))).toEqual(new Set(["a", "b", "c"]));
  });

  it("drops a workspace being archived", () => {
    expect(applyUpdate(ids, upsert({ id: "a", archivingAt: "2026-12-20T10:00:00Z" }))).toEqual(
      new Set(["b"]),
    );
  });

  it("drops a removed workspace", () => {
    expect(
      applyUpdate(ids, { type: "workspace_update", payload: { kind: "remove", id: "b" } }),
    ).toEqual(new Set(["a"]));
  });

  it.each([
    ["another message", { type: "agent_update", payload: { kind: "remove", id: "a" } }],
    ["an unknown kind", { type: "workspace_update", payload: { kind: "rename", id: "a" } }],
    ["no payload", { type: "workspace_update" }],
    ["nothing", undefined],
  ])("returns the same set for %s", (_case, message) => {
    expect(applyUpdate(ids, message)).toBe(ids);
  });
});

describe("watchWorkspaces", () => {
  type Observer = Parameters<
    Awaited<ReturnType<WorkspaceSource["list"]>>["subscription"]["subscribe"]
  >[0];

  function setUp(entries: WorkspaceEntry[] = [{ id: "a" }]) {
    let observer: Observer | undefined;
    const unsubscribe = vi.fn<() => void>();
    const release = vi.fn<() => Promise<void>>(() => Promise.resolve());
    const list = vi.fn<WorkspaceSource["list"]>(() =>
      Promise.resolve({
        entries,
        subscription: {
          subscribe: (next: Observer) => {
            observer = next;
            return unsubscribe;
          },
          release,
        },
      }),
    );
    const changes: string[][] = [];
    const onError = vi.fn<(error: unknown) => void>();
    const start = () =>
      watchWorkspaces({ list }, (ids) => changes.push([...ids].toSorted()), onError);
    return { start, list, changes, onError, unsubscribe, release, observer: () => observer };
  }

  it("reports the listed workspaces, then every change", async () => {
    const { start, list, changes, observer } = setUp();

    start();
    await vi.waitFor(() => expect(observer()).toBeDefined());
    observer()?.update({
      type: "workspace_update",
      payload: { kind: "upsert", workspace: { id: "b" } },
    });
    observer()?.update({ type: "agent_update", payload: {} });
    observer()?.snapshot({ entries: [{ id: "c" }] });

    expect(list).toHaveBeenCalledExactlyOnceWith({ subscribe: {} });
    expect(changes).toEqual([["a"], ["a", "b"], ["c"]]);
  });

  it("unsubscribes and releases the subscription when stopped", async () => {
    const { start, unsubscribe, release, observer } = setUp();

    const stop = start();
    await vi.waitFor(() => expect(observer()).toBeDefined());
    stop();

    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
  });

  it("releases a subscription that arrives after the stop, without reporting it", async () => {
    const { start, release, changes } = setUp();

    start()();
    await vi.waitFor(() => expect(release).toHaveBeenCalledOnce());

    expect(changes).toEqual([]);
  });

  it("reports a failing list and subscription errors", async () => {
    const failing = setUp();
    failing.list.mockImplementation(() => Promise.reject(new Error("offline")));
    failing.start();
    await vi.waitFor(() => expect(failing.onError).toHaveBeenCalledOnce());

    const erroring = setUp();
    erroring.start();
    await vi.waitFor(() => expect(erroring.observer()).toBeDefined());
    erroring.observer()?.error?.(new Error("lost"));
    expect(erroring.onError).toHaveBeenCalledOnce();
  });
});
