import { describe, expect, it, vi } from "vitest";
import { BRIDGE_KEY, type SandboxActionOutput } from "../../shared/sandbox-actions";
// The sender of the plugin in the sandbox, so both sides of the bridge are tested together.
import { sendAction } from "../../../sbx-kit/src/paseo-plugin/client/open-in-vscode";
import { createSender, installBridge, type SandboxBridge, type SenderDeps } from "../bridge";

const ACTION = { type: "open-in-editor", editor: "vscode", workspaceId: "wks_a" } as const;

describe("installBridge", () => {
  it("puts a versioned bridge on the target and takes it off again", async () => {
    const target: Record<PropertyKey, unknown> = {};
    const send = vi.fn<SandboxBridge["send"]>(() => Promise.resolve());

    const remove = installBridge(target, send);
    const bridge = target[BRIDGE_KEY] as SandboxBridge;
    expect(bridge.version).toBe(1);
    await bridge.send(ACTION);
    expect(send).toHaveBeenCalledExactlyOnceWith(ACTION);

    remove();
    expect(BRIDGE_KEY in target).toBe(false);
  });

  it("uses the well-known symbol other plugins look up", () => {
    const target: Record<PropertyKey, unknown> = {};
    installBridge(target, () => Promise.resolve());
    expect(target[Symbol.for("paseo-sbx/bridge")]).toBeDefined();
  });

  it("leaves a bridge alone that another installation put there later", () => {
    const target: Record<PropertyKey, unknown> = {};
    const removeFirst = installBridge(target, () => Promise.resolve());
    installBridge(target, () => Promise.resolve());
    const second = target[BRIDGE_KEY];

    removeFirst();
    expect(target[BRIDGE_KEY]).toBe(second);
  });
});

describe("createSender", () => {
  function setUp(result: SandboxActionOutput) {
    const rpc = vi.fn<SenderDeps["rpc"]>(() => Promise.resolve(result));
    const openUrl = vi.fn<SenderDeps["openUrl"]>(() => Promise.resolve());
    return { send: createSender({ rpc, openUrl }), rpc, openUrl };
  }

  it("hands a valid action to the server", async () => {
    const { send, rpc, openUrl } = setUp({ status: "done" });

    await send(ACTION);
    expect(rpc).toHaveBeenCalledExactlyOnceWith(ACTION);
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("drops fields the contract does not know", async () => {
    const { send, rpc } = setUp({ status: "done" });

    await send({ ...ACTION, directory: "/etc", hostId: "srv_x" });
    expect(rpc).toHaveBeenCalledExactlyOnceWith(ACTION);
  });

  it.each([
    ["an unknown type", { ...ACTION, type: "run-shell" }],
    ["an unknown editor", { ...ACTION, editor: "emacs" }],
    ["no workspace", { type: "open-in-editor", editor: "vscode" }],
    ["no object", "open"],
  ])("rejects %s without calling the server", async (_case, action) => {
    const { send, rpc } = setUp({ status: "done" });

    await expect(send(action)).rejects.toThrow("paseo-sbx cannot run this action");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("opens the URL the server answers with", async () => {
    const { send, openUrl } = setUp({ status: "url", url: "vscode://vscode-remote/x" });

    await send(ACTION);
    expect(openUrl).toHaveBeenCalledExactlyOnceWith("vscode://vscode-remote/x");
  });

  it("rejects with the server's message", async () => {
    const { send } = setUp({ status: "failed", message: "code failed" });

    await expect(send(ACTION)).rejects.toThrow("code failed");
  });
});

describe("the bridge with the plugin in the sandbox", () => {
  it("carries the sandbox plugin's action to the server", async () => {
    const target: Record<PropertyKey, unknown> = {};
    const rpc = vi.fn<SenderDeps["rpc"]>(() => Promise.resolve({ status: "done" }));
    installBridge(target, createSender({ rpc, openUrl: () => Promise.resolve() }));

    await sendAction(target, ACTION);
    expect(rpc).toHaveBeenCalledExactlyOnceWith(ACTION);
  });

  it("gives the sandbox plugin the server's error", async () => {
    const target: Record<PropertyKey, unknown> = {};
    const rpc = vi.fn<SenderDeps["rpc"]>(() =>
      Promise.resolve({ status: "failed", message: "code failed" }),
    );
    installBridge(target, createSender({ rpc, openUrl: () => Promise.resolve() }));

    await expect(sendAction(target, ACTION)).rejects.toThrow("code failed");
  });
});
