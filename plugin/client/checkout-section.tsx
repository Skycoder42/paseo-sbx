import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Text, View } from "react-native";
import { type CheckoutInput, checkoutRpc } from "../shared/sandbox";
import { Row, SectionHeader, type Styles, TextButton } from "./modal-parts";

const TITLE = "Checkout";

/**
 * The checkout runs once per Continue and never on its own again: a second checkout would see
 * the branch it just checked out and answer stale.
 */
const ONCE = {
  staleTime: Infinity,
  retry: false,
  refetchOnMount: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

export interface CheckoutSectionProps {
  styles: Styles;
  hostId: string;
  input: CheckoutInput;
  /** The target branch, for the progress text. */
  branch: string;
  /** Tells one Continue from the next, so each gets its own checkout. */
  attempt: number;
  onStale: (message: string) => void;
}

/** Checks out the target after Continue and shows the branch and the name of the sandbox. */
export function CheckoutSection({
  styles,
  hostId,
  input,
  branch,
  attempt,
  onStale,
}: CheckoutSectionProps) {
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

  let body;
  let pill: { tone: "success" | "danger"; label: string } | undefined;
  if (query.isPending) {
    body = <Text style={styles.muted}>Checking out {branch}…</Text>;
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
    pill = { tone: "success", label: "Done" };
    body = (
      <>
        <Row styles={styles} label="Branch" value={query.data.branch} />
        <Row styles={styles} label="Sandbox" value={query.data.sandboxName} />
        <Text style={styles.hint}>Creating the sandbox comes next.</Text>
      </>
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

/** Closes the modal once Continue was pressed; the plugin never switches the branch back. */
export function CloseButton({ styles, onClose }: { styles: Styles; onClose: () => void }) {
  return (
    <View style={styles.section}>
      <TextButton styles={styles} label="Close" disabled={false} onPress={onClose} secondary />
    </View>
  );
}
