import type { PluginTerminalSnapshot, PluginTheme } from "@getpaseo/plugin";
import {
  type PluginSidebarItemProps,
  usePaseo,
  useRpc,
  useSubscription,
  useTerminals,
} from "@getpaseo/plugin/client";
import { Icon, SidebarRow } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { SANDBOX_ICON } from "../shared/icon";
import {
  describeOperation,
  dismissOperationRpc,
  type Operation,
  operationsEvents,
  pickDisplayed,
  rowAction,
} from "../shared/operations";
import { OPEN_WORKSPACE_SCREEN } from "./open-workspace-screen";

const SUBSCRIPTION_INPUT = {};
const NO_OPERATIONS: readonly Operation[] = [];
const ICON_SIZE = 16;

/**
 * The status row at the bottom of the sidebar: the plugin's current sandbox start, or "SBX ready".
 * A press goes where the shown operation can be looked at; see `rowAction`.
 */
export function SidebarStatus({ theme, host, openScreen }: PluginSidebarItemProps) {
  const [operations, setOperations] = useState(NO_OPERATIONS);
  // Every event is the full list, also the first one after a reconnect.
  useSubscription(operationsEvents, SUBSCRIPTION_INPUT, (event) => setOperations(event.operations));
  const shown = pickDisplayed(operations);
  const action = useMemo(() => rowAction(shown), [shown]);

  const paseo = usePaseo();
  const terminalId = shown?.terminal?.terminalId ?? null;
  const terminalQuery = useMemo(
    () => ({
      hosts: [host.id],
      where: (terminal: PluginTerminalSnapshot) => terminal.ref.id === terminalId,
    }),
    [host.id, terminalId],
  );
  const terminal = useTerminals(terminalQuery)[0];
  const dismissRpc = useRpc(dismissOperationRpc);

  const onPress = useCallback(() => {
    const dismiss = (id: string) => {
      dismissRpc({ id }).catch((error: unknown) => {
        console.error(`paseo-sbx: dismissing operation ${id} failed`, error);
      });
    };
    // The terminal may be closed by now; then there is nothing to focus.
    const focusTerminal = () => {
      if (terminal !== undefined) {
        paseo.terminals.ref(terminal).focus();
      }
    };
    switch (action.kind) {
      case "none":
        return;
      case "focus-terminal":
        focusTerminal();
        return;
      case "focus-terminal-and-dismiss":
        focusTerminal();
        dismiss(action.dismiss);
        return;
      case "open-workspace":
        openScreen({
          screenId: OPEN_WORKSPACE_SCREEN,
          params: { workspaceId: action.workspaceId, serverId: action.serverId },
        });
        dismiss(action.dismiss);
        return;
      case "dismiss":
        dismiss(action.id);
        return;
    }
  }, [action, terminal, paseo, openScreen, dismissRpc]);

  const trailing = useMemo(
    () => (shown === null ? null : <StatusIndicator theme={theme} operation={shown} />),
    [theme, shown],
  );

  return (
    <SidebarRow
      icon={SANDBOX_ICON}
      label={describeOperation(shown)}
      onPress={onPress}
      trailing={trailing}
    />
  );
}

/** A spinner while the operation runs, a check mark once ready, an alert once failed. */
function StatusIndicator({ theme, operation }: { theme: PluginTheme; operation: Operation }) {
  switch (operation.phase) {
    case "ready":
      return <Icon name="CircleCheck" size={ICON_SIZE} color={theme.colors.statusSuccess} />;
    case "failed":
      // The full message is in the terminal; here it is only for screen readers.
      return (
        <View accessible accessibilityLabel={operation.message ?? describeOperation(operation)}>
          <Icon name="CircleAlert" size={ICON_SIZE} color={theme.colors.statusDanger} />
        </View>
      );
    default:
      return <ActivityIndicator size="small" color={theme.colors.accent} />;
  }
}
