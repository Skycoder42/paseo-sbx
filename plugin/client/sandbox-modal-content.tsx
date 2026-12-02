import type { PluginProjectSnapshot, PluginTheme } from "@getpaseo/plugin";
import {
  type PluginNewWorkspace,
  type ProjectRef,
  useNewWorkspace,
  useProject,
  useProjects,
  useRpc,
} from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import type { StartInput } from "../shared/sandbox";
import { type ToolResult, toolVersionsRpc } from "../shared/tool-versions";
import { CloseButton, StartSection } from "./start-section";
import { createStyles, Row, SectionHeader, shortRef, type Styles, TextButton } from "./modal-parts";
import { PreflightSection } from "./preflight-section";

/**
 * Before Continue the preflight checks the repository; `stale` holds why the last Continue was
 * refused. After Continue the preflight is frozen and the start section takes over.
 */
type Flow =
  | { kind: "preflight"; stale: string | null }
  | { kind: "continued"; input: StartInput; branch: string; attempt: number };

const INITIAL_FLOW: Flow = { kind: "preflight", stale: null };

export function SandboxModalContent({
  theme,
  onClose,
}: {
  theme: PluginTheme;
  onClose: () => void;
}) {
  const newWorkspace = useNewWorkspace();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const projectRef = useProjectRef(newWorkspace);
  const [flow, setFlow] = useState<Flow>(INITIAL_FLOW);
  const continueWith = useCallback((input: StartInput, branch: string) => {
    setFlow({ kind: "continued", input, branch, attempt: Date.now() });
  }, []);
  const refuse = useCallback((message: string) => {
    setFlow({ kind: "preflight", stale: message });
  }, []);
  const checkAgain = useCallback(() => setFlow(INITIAL_FLOW), []);

  const render = useCallback(
    (rootPath: string | null) => (
      <>
        <View style={styles.section}>
          <SectionHeader styles={styles} title="New workspace" />
          <Row styles={styles} label="Host" value={newWorkspace.host.label} />
          <Row styles={styles} label="Project" value={newWorkspace.project?.name ?? "none"} />
          <Row styles={styles} label="Root path" value={rootPath ?? "unknown"} />
          <Row styles={styles} label="Base" value={formatBaseRef(newWorkspace.baseRef)} />
          {newWorkspace.branch === null ? null : (
            <Row styles={styles} label="New branch" value={newWorkspace.branch} />
          )}
        </View>
        <PreflightSection
          styles={styles}
          theme={theme}
          hostId={newWorkspace.host.id}
          projectId={newWorkspace.project?.id ?? null}
          rootPath={rootPath}
          baseRef={newWorkspace.baseRef}
          branch={newWorkspace.branch}
          frozen={flow.kind === "continued"}
          stale={flow.kind === "preflight" ? flow.stale : null}
          onCheckAgain={checkAgain}
          onContinue={continueWith}
        />
        {flow.kind === "continued" ? (
          <StartSection
            styles={styles}
            hostId={newWorkspace.host.id}
            input={flow.input}
            branch={flow.branch}
            attempt={flow.attempt}
            onStale={refuse}
            onClose={onClose}
          />
        ) : null}
        <ToolVersions styles={styles} hostId={newWorkspace.host.id} />
        {flow.kind === "continued" ? <CloseButton styles={styles} onClose={onClose} /> : null}
      </>
    ),
    [newWorkspace, styles, theme, flow, checkAgain, continueWith, refuse, onClose],
  );

  return projectRef === undefined ? (
    render(null)
  ) : (
    <WithRootPath projectRef={projectRef} render={render} />
  );
}

function useProjectRef(newWorkspace: PluginNewWorkspace): ProjectRef | undefined {
  const hostId = newWorkspace.host.id;
  const projectId = newWorkspace.project?.id;
  const query = useMemo(
    () => ({
      hosts: [hostId],
      where: (project: PluginProjectSnapshot) => project.ref.id === projectId,
    }),
    [hostId, projectId],
  );
  return useProjects(query)[0];
}

/** `useProject` needs a `ProjectRef`, so the lookup lives in a component rendered only with one. */
function WithRootPath({
  projectRef,
  render,
}: {
  projectRef: ProjectRef;
  render: (rootPath: string | null) => ReactNode;
}) {
  const rootPath = useProject(projectRef, (project) => project.rootPath);
  return render(rootPath ?? null);
}

function formatBaseRef(baseRef: PluginNewWorkspace["baseRef"]): string {
  if (baseRef === null) {
    return "project default";
  }
  if (baseRef.type === "change-request") {
    return `PR #${baseRef.number}`;
  }
  return shortRef(baseRef.name);
}

function ToolVersions({ styles, hostId }: { styles: Styles; hostId: string }) {
  const getToolVersions = useRpc(toolVersionsRpc);
  const query = useQuery({
    queryKey: ["paseo-sbx", "tool-versions", hostId],
    queryFn: () => getToolVersions({}),
    staleTime: 0,
    retry: false,
  });
  const { refetch } = query;
  const retry = useCallback(() => void refetch(), [refetch]);

  let body;
  if (query.isPending) {
    body = <Text style={styles.muted}>Checking tools…</Text>;
  } else if (query.isError) {
    body = (
      <>
        <Text style={styles.error}>Request failed: {query.error.message}</Text>
        <TextButton styles={styles} label="Retry" disabled={query.isFetching} onPress={retry} />
      </>
    );
  } else {
    body = (
      <>
        <ToolRow styles={styles} label="sbx" result={query.data.sbx} />
        <ToolRow styles={styles} label="git" result={query.data.git} />
        <Text style={styles.muted}>
          Answered by {query.data.hostname} ({query.data.platform})
        </Text>
      </>
    );
  }

  return (
    <View style={styles.section}>
      <SectionHeader styles={styles} title="Tools on the host" />
      {body}
    </View>
  );
}

function ToolRow({ styles, label, result }: { styles: Styles; label: string; result: ToolResult }) {
  if (result.status === "ok") {
    return <Row styles={styles} label={label} value={result.version} />;
  }
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.error} selectable>
        {result.message}
      </Text>
    </View>
  );
}
