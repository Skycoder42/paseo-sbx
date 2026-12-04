import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Loading } from "@getpaseo/plugin/client/ui";
import { useEffect } from "react";

/** Opens a workspace on any host, for sidebar items, which have no navigation of their own. */
export const OPEN_WORKSPACE_SCREEN = "open-workspace";

/**
 * Opens the workspace from its params (`workspaceId`, `serverId`) on mount, which leaves the
 * screen again. Shows Paseo's loading state for the moment in between.
 */
export function OpenWorkspaceScreen({ params, navigation }: PluginScreenProps) {
  const { workspaceId, serverId } = params;
  useEffect(() => {
    if (navigation === undefined || workspaceId === undefined) {
      console.error(
        `paseo-sbx: cannot open workspace ${workspaceId ?? "(none)"}: ${navigation === undefined ? "no navigation" : "no workspaceId"}`,
      );
      return;
    }
    navigation.openWorkspace({ workspaceId, serverId });
  }, [navigation, workspaceId, serverId]);
  return <Loading />;
}
