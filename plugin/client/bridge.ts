/**
 * The receiver of the bridge between the plugin in the sandbox and this plugin (M19). Paseo runs
 * the client bundles of all plugins in one JS realm, so both reach the same `globalThis`; plugin
 * RPC to another host does not exist. The sandbox plugin calls `send`, this plugin checks the
 * action and hands it to its server on the Mac.
 */

import {
  BRIDGE_KEY,
  BRIDGE_VERSION,
  sandboxAction,
  type SandboxActionInput,
  type SandboxActionOutput,
} from "../shared/sandbox-actions";

/** What the sandbox plugin finds under `BRIDGE_KEY`. */
export interface SandboxBridge {
  readonly version: number;
  send(action: unknown): Promise<void>;
}

/** Puts the bridge on `target` and returns how to take it off again, only if it is still ours. */
export function installBridge(
  target: Record<PropertyKey, unknown>,
  send: SandboxBridge["send"],
): () => void {
  const bridge: SandboxBridge = Object.freeze({ version: BRIDGE_VERSION, send });
  target[BRIDGE_KEY] = bridge;
  return () => {
    if (target[BRIDGE_KEY] === bridge) {
      delete target[BRIDGE_KEY];
    }
  };
}

export interface SenderDeps {
  rpc(input: SandboxActionInput): Promise<SandboxActionOutput>;
  openUrl(url: string): Promise<void>;
}

/**
 * Checks an action and runs it on the Mac. Resolves when it is done, opens the URL when the
 * server asks for it and rejects with the message the button shows otherwise.
 */
export function createSender(deps: SenderDeps): SandboxBridge["send"] {
  return async (raw) => {
    const parsed = sandboxAction.safeParse(raw);
    if (!parsed.success) {
      throw new Error("paseo-sbx cannot run this action (update the plugins)");
    }
    const result = await deps.rpc(parsed.data);
    switch (result.status) {
      case "done":
        return;
      case "url":
        await deps.openUrl(result.url);
        return;
      case "failed":
        throw new Error(result.message);
    }
  };
}
