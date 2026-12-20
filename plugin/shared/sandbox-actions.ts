/**
 * Actions the plugin in the sandbox (`paseo-sbx-sandbox`, from the kit) sends to this plugin (M19).
 * They arrive over the bridge in the app (`client/bridge.ts`) and go on to the server here, which
 * checks and runs them. The sandbox plugin knows no host id, so an action names the workspace
 * only; the server finds it on the sandbox hosts itself.
 */

import { defineRpc, type RpcInput, type RpcOutput } from "@getpaseo/plugin";
import { z } from "zod";

/** Version of the bridge contract; the sandbox plugin refuses a bridge with another one. */
export const BRIDGE_VERSION = 1;

/** Where the bridge sits on `globalThis`, shared by every plugin client in the app. */
export const BRIDGE_KEY = Symbol.for("paseo-sbx/bridge");

export const openInEditorAction = z.object({
  type: z.literal("open-in-editor"),
  editor: z.literal("vscode"),
  workspaceId: z.string().min(1),
});

export const sandboxAction = z.discriminatedUnion("type", [openInEditorAction]);

export type SandboxAction = z.infer<typeof sandboxAction>;
export type OpenInEditorAction = z.infer<typeof openInEditorAction>;

/**
 * Runs an action from the sandbox plugin on the Mac. `url` asks the client to open the URL
 * itself (the editor CLI is missing); `failed` carries the message the button shows.
 */
export const sandboxActionRpc = defineRpc({
  name: "sandbox.action",
  input: sandboxAction,
  output: z.discriminatedUnion("status", [
    z.object({ status: z.literal("done") }),
    z.object({ status: z.literal("url"), url: z.string() }),
    z.object({ status: z.literal("failed"), message: z.string() }),
  ]),
});

export type SandboxActionInput = RpcInput<typeof sandboxActionRpc>;
export type SandboxActionOutput = RpcOutput<typeof sandboxActionRpc>;
