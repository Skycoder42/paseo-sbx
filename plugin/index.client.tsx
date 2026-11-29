import type { PluginClientContext } from "@getpaseo/plugin/client";
import { SandboxAction } from "./client/sandbox-action";

export default function contribute(client: PluginClientContext) {
  client.addNewWorkspaceItem({ id: "create-in-sandbox", Component: SandboxAction });
  return () => {};
}
