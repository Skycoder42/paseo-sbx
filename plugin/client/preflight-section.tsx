import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { Text, View } from "react-native";
import { type BaseRef, preflightRpc, type Target } from "../shared/preflight";
import { Callout } from "./callout";
import { Row, SectionHeader, shortRef, type Styles, TextButton } from "./modal-parts";

const READY_PILL = { tone: "success", label: "Ready" } as const;
const ERROR_PILL = { tone: "danger", label: "Error" } as const;
const TITLE = "Preflight";

interface PreflightSectionProps {
  styles: Styles;
  theme: PluginTheme;
  hostId: string;
  projectId: string | null;
  rootPath: string | null;
  baseRef: BaseRef | null;
  branch: string | null;
}

export function PreflightSection({
  projectId,
  rootPath,
  baseRef,
  ...props
}: PreflightSectionProps) {
  if (projectId !== null && rootPath !== null && baseRef !== null) {
    return (
      <PreflightResult {...props} projectId={projectId} rootPath={rootPath} baseRef={baseRef} />
    );
  }
  const { styles } = props;
  return (
    <View style={styles.section}>
      <SectionHeader styles={styles} title={TITLE} />
      <Text style={styles.muted}>
        {rootPath === null ? "Waiting for the project path…" : "Waiting for the base branch…"}
      </Text>
    </View>
  );
}

function PreflightResult({
  styles,
  theme,
  hostId,
  projectId,
  rootPath,
  baseRef,
  branch,
}: Omit<PreflightSectionProps, "projectId" | "rootPath" | "baseRef"> & {
  projectId: string;
  rootPath: string;
  baseRef: BaseRef;
}) {
  const preflight = useRpc(preflightRpc);
  const query = useQuery({
    queryKey: ["paseo-sbx", "preflight", hostId, projectId, rootPath, baseRef, branch],
    queryFn: () => preflight({ projectId, rootPath, baseRef, branch }),
    staleTime: 0,
    retry: false,
  });
  const { refetch } = query;
  const checkAgain = useCallback(() => void refetch(), [refetch]);

  let body;
  let pill: typeof READY_PILL | typeof ERROR_PILL | undefined;
  if (query.isPending) {
    body = <Text style={styles.muted}>Checking the repository…</Text>;
  } else if (query.isError) {
    pill = ERROR_PILL;
    body = <Text style={styles.error}>Request failed: {query.error.message}</Text>;
  } else if (query.data.status === "blocked") {
    pill = ERROR_PILL;
    body = (
      <Text style={styles.error} selectable>
        {query.data.message}
      </Text>
    );
  } else {
    const { mainCheckout, currentBranch, target, warnings } = query.data;
    pill = READY_PILL;
    body = (
      <>
        {/* Differs only for a project inside a worktree or in a subdirectory of a repository. */}
        {mainCheckout === rootPath ? null : (
          <Row styles={styles} label="Main checkout" value={mainCheckout} />
        )}
        <Row styles={styles} label="Currently on" value={currentBranch ?? "detached HEAD"} />
        <Row styles={styles} label="Target" value={formatTarget(target)} />
        <RemoteCallout theme={theme} target={target} />
        {warnings.map((warning) => (
          <Callout key={warning.reason} theme={theme} tone="warning">
            {warning.message}
          </Callout>
        ))}
      </>
    );
  }

  return (
    <View style={styles.section}>
      <SectionHeader styles={styles} title={TITLE} pill={pill} />
      {body}
      <TextButton
        styles={styles}
        label="Check again"
        disabled={query.isFetching}
        onPress={checkAgain}
      />
    </View>
  );
}

function RemoteCallout({ theme, target }: { theme: PluginTheme; target: Target }) {
  if (target.kind !== "existing" || target.remote === null) {
    return null;
  }
  const { ref, ahead, behind } = target.remote;
  if (ahead > 0) {
    return (
      <Callout theme={theme} tone="warning">
        {`Local ${target.branch} is ${commits(ahead)} ahead of ${shortRef(ref)}. The sandbox uses the local state.`}
      </Callout>
    );
  }
  if (behind > 0) {
    return (
      <Callout theme={theme} tone="info">
        {`Local ${target.branch} is ${commits(behind)} behind ${shortRef(ref)} and will be fast-forwarded.`}
      </Callout>
    );
  }
  return null;
}

export function formatTarget(target: Target): string {
  return target.kind === "existing"
    ? `${target.branch} (existing)`
    : `${target.branch} (new, from ${shortRef(target.startPoint)})`;
}

function commits(count: number): string {
  return count === 1 ? "1 commit" : `${count} commits`;
}
