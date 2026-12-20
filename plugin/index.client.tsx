import { openExternalUrl, type PluginClientContext } from "@getpaseo/plugin/client";
import { createSender, installBridge } from "./client/bridge";
import { HostSettingsScreen } from "./client/host-settings-screen";
import { OPEN_WORKSPACE_SCREEN, OpenWorkspaceScreen } from "./client/open-workspace-screen";
import { SandboxAction } from "./client/sandbox-action";
import { SidebarStatus } from "./client/sidebar-status";
import { HOST_SETTINGS_SCREEN } from "./shared/removed-hosts";
import { sandboxActionRpc } from "./shared/sandbox-actions";

export default function contribute(client: PluginClientContext) {
  const cleanups = [
    client.addNewWorkspaceItem({ id: "create-in-sandbox", Component: SandboxAction }),
    client.addSidebarFooterItem({ id: "sandbox-status", title: "SBX", Component: SidebarStatus }),
    client.addScreen({
      id: OPEN_WORKSPACE_SCREEN,
      title: "Opening workspace",
      Component: OpenWorkspaceScreen,
    }),
    client.addScreen({
      id: HOST_SETTINGS_SCREEN,
      title: "Opening host settings",
      Component: HostSettingsScreen,
    }),
    // Receives the actions of the plugin in the sandbox, e.g. its "Open in VS Code" button (M19).
    installBridge(
      globalThis as unknown as Record<PropertyKey, unknown>,
      createSender({
        rpc: (input) => client.rpc(sandboxActionRpc, input),
        openUrl: (url) => openExternalUrl(url),
      }),
    ),
  ];
  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
