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
import { useCallback, useMemo } from "react";
import { Pressable, Text, View } from "react-native";
import { type ToolResult, toolVersionsRpc } from "../shared/tool-versions";

type Styles = ReturnType<typeof createStyles>;

function createStyles(theme: PluginTheme) {
  return {
    section: { gap: 4 },
    heading: { color: theme.colors.foreground, fontWeight: "600" as const },
    row: { flexDirection: "row" as const, gap: 8 },
    label: { color: theme.colors.foregroundMuted, minWidth: 80 },
    value: { color: theme.colors.foreground, flexShrink: 1 },
    muted: { color: theme.colors.foregroundMuted },
    error: { color: theme.colors.statusDanger, flexShrink: 1 },
    button: {
      alignSelf: "flex-start" as const,
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: 6,
      backgroundColor: theme.colors.accent,
    },
    buttonText: { color: theme.colors.accentForeground },
  };
}

export function SandboxModalContent({ theme }: { theme: PluginTheme }) {
  const newWorkspace = useNewWorkspace();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <>
      <View style={styles.section}>
        <Text style={styles.heading}>New workspace</Text>
        <Row styles={styles} label="Host" value={newWorkspace.host.label} />
        <Row styles={styles} label="Project" value={newWorkspace.project?.name ?? "none"} />
        <RootPathRow styles={styles} newWorkspace={newWorkspace} />
        <Row styles={styles} label="Base" value={formatBaseRef(newWorkspace.baseRef)} />
        {newWorkspace.branch === null ? null : (
          <Row styles={styles} label="New branch" value={newWorkspace.branch} />
        )}
      </View>
      <ToolVersions styles={styles} hostId={newWorkspace.host.id} />
    </>
  );
}

function Row({ styles, label, value }: { styles: Styles; label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value} selectable>
        {value}
      </Text>
    </View>
  );
}

function RootPathRow({
  styles,
  newWorkspace,
}: {
  styles: Styles;
  newWorkspace: PluginNewWorkspace;
}) {
  const hostId = newWorkspace.host.id;
  const projectId = newWorkspace.project?.id;
  const query = useMemo(
    () => ({
      hosts: [hostId],
      where: (project: PluginProjectSnapshot) => project.ref.id === projectId,
    }),
    [hostId, projectId],
  );
  const [projectRef] = useProjects(query);

  if (projectRef === undefined) {
    return <Row styles={styles} label="Root path" value="unknown" />;
  }
  return <ProjectRootPathRow styles={styles} projectRef={projectRef} />;
}

function ProjectRootPathRow({ styles, projectRef }: { styles: Styles; projectRef: ProjectRef }) {
  const rootPath = useProject(projectRef, (project) => project.rootPath);
  return <Row styles={styles} label="Root path" value={rootPath ?? "unknown"} />;
}

function formatBaseRef(baseRef: PluginNewWorkspace["baseRef"]): string {
  if (baseRef === null) {
    return "project default";
  }
  if (baseRef.type === "change-request") {
    return `PR #${baseRef.number}`;
  }
  return baseRef.name.replace(/^refs\/(?:remotes|heads)\//, "");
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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry"
          disabled={query.isFetching}
          onPress={retry}
          style={styles.button}
        >
          <Text style={styles.buttonText}>Retry</Text>
        </Pressable>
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
      <Text style={styles.heading}>Tools on the host</Text>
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
