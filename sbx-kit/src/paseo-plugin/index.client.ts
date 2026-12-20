import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  BUTTON_ICON,
  BUTTON_ID,
  BUTTON_TITLE,
  createButtonSet,
  sendAction,
  watchWorkspaces,
} from "./client/open-in-vscode";

export default function contribute(client: PluginClientContext) {
  const buttons = createButtonSet((workspaceId) =>
    client.addHeaderButton({
      id: BUTTON_ID,
      workspaceId,
      button: {
        title: BUTTON_TITLE,
        icon: BUTTON_ICON,
        behavior: {
          kind: "action",
          // Paseo shows the pending state and the error of the returned promise on the button
          onPress: () =>
            sendAction(globalThis as unknown as Record<PropertyKey, unknown>, {
              type: "open-in-editor",
              editor: "vscode",
              workspaceId,
            }),
        },
      },
    }),
  );
  const stop = watchWorkspaces(
    client.paseo.workspaces,
    (ids) => buttons.sync(ids),
    (error) => console.error("paseo-sbx-sandbox: watching the workspaces failed", error),
  );
  return () => {
    stop();
    buttons.clear();
  };
}
