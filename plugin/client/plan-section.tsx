import { useRpc } from "@getpaseo/plugin/client";
import { copyText, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";
import { planSummary } from "../shared/plan-summary";
import { type CheckoutInput, checkoutRpc, planRpc } from "../shared/sandbox";
import { Row, SectionHeader, type Styles, TextButton } from "./modal-parts";

const READY_PILL = { tone: "success", label: "Ready" } as const;
const ERROR_PILL = { tone: "danger", label: "Error" } as const;
const TITLE = "Plan";

/**
 * Both calls run once per Continue and never on their own again: a second checkout would see
 * the branch it just checked out and answer stale, and the plan only reruns on request.
 */
const ONCE = {
  staleTime: Infinity,
  retry: false,
  refetchOnMount: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

export interface PlanSectionProps {
  styles: Styles;
  hostId: string;
  input: CheckoutInput;
  /** The target branch, for the progress text. */
  branch: string;
  /** Tells one Continue from the next, so each gets its own checkout. */
  attempt: number;
  onStale: (message: string) => void;
}

/** Checks out the target after Continue, then shows the plan of `sbx env plan`. */
export function PlanSection({ styles, hostId, input, branch, attempt, onStale }: PlanSectionProps) {
  const checkout = useRpc(checkoutRpc);
  const query = useQuery({
    queryKey: ["paseo-sbx", "checkout", hostId, attempt],
    queryFn: () => checkout(input),
    ...ONCE,
  });
  const { data } = query;

  useEffect(() => {
    if (data?.status === "stale") {
      onStale(data.message);
    }
  }, [data, onStale]);

  if (data?.status === "done") {
    return (
      <PlanRun
        styles={styles}
        hostId={hostId}
        attempt={attempt}
        mainCheckout={data.mainCheckout}
        branch={data.branch}
        sandboxName={data.sandboxName}
      />
    );
  }

  let body;
  let pill: typeof ERROR_PILL | undefined;
  if (query.isPending) {
    body = <Text style={styles.muted}>Checking out {branch}…</Text>;
  } else if (query.isError) {
    pill = ERROR_PILL;
    body = <Text style={styles.error}>Request failed: {query.error.message}</Text>;
  } else if (query.data.status === "failed") {
    pill = ERROR_PILL;
    body = (
      <Text style={styles.error} selectable>
        {query.data.message}
      </Text>
    );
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

function PlanRun({
  styles,
  hostId,
  attempt,
  mainCheckout,
  branch,
  sandboxName,
}: {
  styles: Styles;
  hostId: string;
  attempt: number;
  mainCheckout: string;
  branch: string;
  sandboxName: string;
}) {
  const plan = useRpc(planRpc);
  const query = useQuery({
    queryKey: ["paseo-sbx", "plan", hostId, attempt],
    queryFn: () => plan({ mainCheckout, branch, sandboxName }),
    ...ONCE,
  });
  const { refetch } = query;
  const runAgain = useCallback(() => void refetch(), [refetch]);

  let body;
  let pill: typeof READY_PILL | typeof ERROR_PILL | undefined;
  let canRunAgain = false;
  if (query.isFetching) {
    body = <Text style={styles.muted}>Running sbx env plan…</Text>;
  } else if (query.isError) {
    pill = ERROR_PILL;
    canRunAgain = true;
    body = <Text style={styles.error}>Request failed: {query.error.message}</Text>;
  } else if (query.data?.status === "ok") {
    pill = READY_PILL;
    body = <PlanOutput styles={styles} output={query.data.output} />;
  } else if (query.data?.status === "failed") {
    pill = ERROR_PILL;
    canRunAgain = true;
    body = (
      <Text style={styles.error} selectable>
        {query.data.message}
      </Text>
    );
  }

  return (
    <View style={styles.section}>
      <SectionHeader styles={styles} title={TITLE} pill={pill} />
      <Row styles={styles} label="Sandbox" value={sandboxName} />
      {body}
      {canRunAgain ? (
        <TextButton
          styles={styles}
          label="Run plan again"
          disabled={query.isFetching}
          onPress={runAgain}
        />
      ) : null}
    </View>
  );
}

/**
 * The plan is too wide for the modal, whose width the plugin cannot change. So it starts as the
 * counts line; the full text opens on request, wrapped or scrolled sideways, and can be copied.
 */
function PlanOutput({ styles, output }: { styles: Styles; output: string }) {
  const toast = useToast();
  const [expanded, setExpanded] = useState(false);
  const [wrap, setWrap] = useState(true);
  const toggleExpanded = useCallback(() => setExpanded((value) => !value), []);
  const toggleWrap = useCallback(() => setWrap((value) => !value), []);
  const copy = useCallback(() => {
    copyText(output).then(
      () => toast.show("Plan copied", { variant: "success" }),
      (error: unknown) =>
        toast.error(
          `Could not copy the plan: ${error instanceof Error ? error.message : String(error)}`,
        ),
    );
  }, [output, toast]);

  const text = output.trimEnd();
  const summary = planSummary(output);
  let full = null;
  if (expanded) {
    const content = (
      <Text style={styles.output} selectable>
        {text}
      </Text>
    );
    full = wrap ? (
      <View style={styles.outputBoxWrapped}>{content}</View>
    ) : (
      <ScrollView horizontal style={styles.outputBox} contentContainerStyle={styles.outputContent}>
        {content}
      </ScrollView>
    );
  }

  return (
    <>
      <Text style={styles.value} selectable>
        {summary ?? "sbx env plan printed no summary. Show the full plan for details."}
      </Text>
      <View style={styles.buttonRow}>
        <TextButton
          styles={styles}
          label={expanded ? "Hide full plan" : "Show full plan"}
          disabled={false}
          onPress={toggleExpanded}
          secondary
        />
        {expanded ? (
          <TextButton
            styles={styles}
            label={wrap ? "Scroll long lines" : "Wrap long lines"}
            disabled={false}
            onPress={toggleWrap}
            secondary
          />
        ) : null}
        <TextButton styles={styles} label="Copy plan" disabled={false} onPress={copy} secondary />
      </View>
      {full}
    </>
  );
}

/** Confirm stays disabled until creating the sandbox exists (M12). Cancel closes the modal. */
export function ConfirmButtons({ styles, onCancel }: { styles: Styles; onCancel: () => void }) {
  return (
    <View style={styles.section}>
      <View style={styles.buttonRow}>
        <TextButton styles={styles} label="Confirm" disabled onPress={noop} />
        <TextButton styles={styles} label="Cancel" disabled={false} onPress={onCancel} secondary />
      </View>
      <Text style={styles.hint}>Creating the sandbox comes next.</Text>
    </View>
  );
}

function noop() {}
