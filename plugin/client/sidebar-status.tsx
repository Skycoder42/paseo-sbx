import type { PluginTerminalSnapshot, PluginTheme } from "@getpaseo/plugin";
import {
  type PluginSidebarItemProps,
  useHosts,
  usePaseo,
  useRpc,
  useSubscription,
  useTerminals,
} from "@getpaseo/plugin/client";
import { Icon, SidebarRow } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import {
  describeHostToRemove,
  hostsToRemove,
  type RemovedHost,
  removedHostsEvents,
} from "../shared/removed-hosts";
import { openHostSettings } from "./host-settings-screen";
import { OPEN_WORKSPACE_SCREEN } from "./open-workspace-screen";
import { takeTerminalJump, usePendingTerminalJump } from "./terminal-jump";

const SUBSCRIPTION_INPUT = {};
const NO_OPERATIONS: readonly Operation[] = [];
const NO_REMOVED_HOSTS: readonly RemovedHost[] = [];
const ICON_SIZE = 16;

/**
 * How long the row waits after the terminal shows up before it jumps. Right away the app does not
 * select the tab yet; 300 ms and 1000 ms did (plan 2026-12-04, Task 6 Step 1).
 */
const JUMP_DELAY_MS = 1000;

/**
 * The status row at the bottom of the sidebar: the plugin's current sandbox start, or "SBX ready".
 * A press goes where the shown operation can be looked at; see `rowAction`. Above it, a warning
 * row for each removed sandbox host this app still lists.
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
  useTerminalJump(host.id);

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
    <>
      <HostsToRemove theme={theme} />
      <SidebarRow
        id="status"
        icon={SANDBOX_ICON}
        label={describeOperation(shown)}
        onPress={onPress}
        trailing={trailing}
      />
    </>
  );
}

/**
 * A warning row for each sandbox host the plugin removed from the daemon that this app still
 * lists (Paseo bug #8862). A press opens Settings → Hosts; once the user removed the host there,
 * the row goes away.
 */
function HostsToRemove({ theme }: { theme: PluginTheme }) {
  const [removed, setRemoved] = useState(NO_REMOVED_HOSTS);
  useSubscription(removedHostsEvents, SUBSCRIPTION_INPUT, (event) => setRemoved(event.hosts));
  const appHosts = useHosts();
  const toRemove = useMemo(
    () => hostsToRemove(removed, new Set(appHosts.map((host) => host.serverId))),
    [removed, appHosts],
  );
  const warning = useMemo(
    () => (
      <View accessible accessibilityLabel="Host kept by Paseo, remove it in Settings → Hosts">
        <Icon name="TriangleAlert" size={ICON_SIZE} color={theme.colors.statusWarning} />
      </View>
    ),
    [theme],
  );
  return toRemove.map((host) => (
    <SidebarRow
      key={host.serverId}
      id={`remove-${host.serverId}`}
      icon="ServerOff"
      label={describeHostToRemove(host)}
      onPress={openHostSettings}
      trailing={warning}
    />
  ));
}

/**
 * Jumps once to the terminal the modal asked for after Continue, whichever operation the row
 * shows. The jump waits until the terminal is in the client state and then `JUMP_DELAY_MS`.
 */
function useTerminalJump(hostId: string) {
  const paseo = usePaseo();
  const pendingId = usePendingTerminalJump();
  const query = useMemo(
    () => ({
      hosts: [hostId],
      where: (terminal: PluginTerminalSnapshot) => terminal.ref.id === pendingId,
    }),
    [hostId, pendingId],
  );
  const terminal = useTerminals(query)[0];
  // The snapshot object changes with every terminal update; that must not restart the delay.
  const latest = useRef(terminal);
  useEffect(() => {
    latest.current = terminal;
  });
  const visible = terminal !== undefined;

  useEffect(() => {
    if (pendingId === null || !visible) {
      return;
    }
    const timer = setTimeout(() => {
      const current = latest.current;
      if (current !== undefined && takeTerminalJump(pendingId)) {
        paseo.terminals.ref(current).focus();
      }
    }, JUMP_DELAY_MS);
    return () => clearTimeout(timer);
  }, [pendingId, visible, paseo]);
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
