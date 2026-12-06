import type { PluginTerminalSnapshot } from "@getpaseo/plugin";
import { usePaseo, useRpc, useTerminals, useWorkspace } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import { sbxCreateLabel, type StartInput, type StartOutput, startRpc } from "../shared/sandbox";
import { Row, SectionHeader, type Styles, TextButton } from "./modal-parts";
import { requestTerminalJump } from "./terminal-jump";

const TITLE = "Sandbox";

/** How long the modal waits for the new terminal to show up before it explains where to look. */
const TERMINAL_WAIT_MS = 5000;

/**
 * The start runs once per Continue and never on its own again: a second start would see the
 * branch it just checked out and answer stale, or open a second terminal.
 */
const ONCE = {
  staleTime: Infinity,
  retry: false,
  refetchOnMount: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

export interface StartSectionProps {
  styles: Styles;
  hostId: string;
  input: StartInput;
  /** The target branch, for the progress text. */
  branch: string;
  /** Tells one Continue from the next, so each gets its own start. */
  attempt: number;
  onStale: (message: string) => void;
  /** Closes the modal once the app switched to the terminal's workspace. */
  onClose: () => void;
}

/**
 * Checks out the target after Continue and opens the terminal that creates the sandbox, then
 * switches to that terminal's workspace and closes the modal. Paseo does not select the tab itself.
 */
export function StartSection({
  styles,
  hostId,
  input,
  branch,
  attempt,
  onStale,
  onClose,
}: StartSectionProps) {
  const start = useRpc(startRpc);
  const query = useQuery({
    queryKey: ["paseo-sbx", "start", hostId, attempt],
    queryFn: () => start(input),
    ...ONCE,
  });
  const { data } = query;

  useEffect(() => {
    if (data?.status === "stale") {
      onStale(data.message);
    }
  }, [data, onStale]);

  let body;
  let pill: { tone: "success" | "danger"; label: string } | undefined;
  if (query.isPending) {
    body = <Text style={styles.muted}>Checking out {branch} and opening a terminal…</Text>;
  } else if (query.isError) {
    pill = { tone: "danger", label: "Error" };
    body = <Text style={styles.error}>Request failed: {query.error.message}</Text>;
  } else if (query.data.status === "failed") {
    pill = { tone: "danger", label: "Error" };
    body = (
      <Text style={styles.error} selectable>
        {query.data.message}
      </Text>
    );
  } else if (query.data.status === "done") {
    pill = { tone: "success", label: "Started" };
    body = <Started styles={styles} hostId={hostId} result={query.data} onClose={onClose} />;
  } else {
    // Stale: the preflight takes over and shows the reason.
    return null;
  }

  return (
    <View style={styles.section}>
      <SectionHeader styles={styles} title={TITLE} pill={pill} />
      {body}
    </View>
  );
}

type Done = Extract<StartOutput, { status: "done" }>;

/**
 * Waits for the new terminal to reach the client state, focuses it once (which switches to its
 * workspace but does not select the tab), asks the sidebar row to jump to it as well (which does
 * select the tab) and closes the modal. If it does not show up in time, the modal stays open and
 * names the tab and the workspace.
 */
function Started({
  styles,
  hostId,
  result,
  onClose,
}: {
  styles: Styles;
  hostId: string;
  result: Done;
  onClose: () => void;
}) {
  const paseo = usePaseo();
  const { terminalId, workspaceId } = result;
  const terminalQuery = useMemo(
    () => ({
      hosts: [hostId],
      where: (terminal: PluginTerminalSnapshot) => terminal.ref.id === terminalId,
    }),
    [hostId, terminalId],
  );
  const terminal = useTerminals(terminalQuery)[0];
  const workspaceName = useWorkspace(workspaceId, (workspace) => workspace.name) ?? workspaceId;
  const [waitedTooLong, setWaitedTooLong] = useState(false);
  const focused = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => setWaitedTooLong(true), TERMINAL_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (terminal !== undefined && !focused.current) {
      focused.current = true;
      paseo.terminals.ref(terminal).focus();
      // The focus above switches the workspace; the sidebar row then selects the tab.
      requestTerminalJump(terminalId);
      onClose();
    }
  }, [terminal, terminalId, paseo, onClose]);

  const label = sbxCreateLabel(result.sandboxName);
  return (
    <>
      <Row styles={styles} label="Branch" value={result.branch} />
      <Row styles={styles} label="Sandbox" value={result.sandboxName} />
      <Row
        styles={styles}
        label="Workspace"
        value={result.workspaceCreated ? `${workspaceName} (created)` : workspaceName}
      />
      <Text style={styles.hint}>Continue in the terminal tab “{label}”.</Text>
      {waitedTooLong && terminal === undefined ? (
        <Text style={styles.hint}>
          Open the terminal tab “{label}” in workspace {workspaceName} to approve the plan.
        </Text>
      ) : null}
    </>
  );
}

/** Closes the modal once Continue was pressed; the plugin never switches the branch back. */
export function CloseButton({ styles, onClose }: { styles: Styles; onClose: () => void }) {
  return (
    <View style={styles.section}>
      <TextButton styles={styles} label="Close" disabled={false} onPress={onClose} secondary />
    </View>
  );
}
