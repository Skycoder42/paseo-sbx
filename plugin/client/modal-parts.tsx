import type { PluginTheme } from "@getpaseo/plugin";
import { Platform, Pressable, Text, View } from "react-native";

export { shortRef } from "../shared/refs";

export type Styles = ReturnType<typeof createStyles>;

/** Fixed label width, so values line up across all sections of the modal. */
const LABEL_WIDTH = 100;

const MONOSPACE = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "ui-monospace, Menlo, Consolas, monospace",
});

export function createStyles(theme: PluginTheme) {
  const button = {
    alignSelf: "flex-start" as const,
    marginTop: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    backgroundColor: theme.colors.accent,
  };
  const pill = (color: string) => ({
    paddingHorizontal: 8,
    paddingVertical: 1,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color,
    backgroundColor: theme.colors.surface2,
  });
  return {
    section: { gap: 4 },
    heading: { color: theme.colors.foreground, fontWeight: "600" as const },
    row: { flexDirection: "row" as const, gap: 8 },
    headerRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 },
    label: { color: theme.colors.foregroundMuted, width: LABEL_WIDTH },
    value: { color: theme.colors.foreground, flexShrink: 1 },
    muted: { color: theme.colors.foregroundMuted },
    error: { color: theme.colors.statusDanger, flexShrink: 1 },
    pillSuccess: pill(theme.colors.statusSuccess),
    pillDanger: pill(theme.colors.statusDanger),
    pillSuccessText: {
      color: theme.colors.statusSuccess,
      fontSize: 12,
      fontWeight: "600" as const,
    },
    pillDangerText: { color: theme.colors.statusDanger, fontSize: 12, fontWeight: "600" as const },
    button,
    buttonDisabled: { ...button, opacity: 0.5 },
    buttonText: { color: theme.colors.accentForeground },
    secondaryButton: {
      ...button,
      backgroundColor: theme.colors.surface2,
      borderWidth: 1,
      borderColor: theme.colors.border,
    },
    secondaryButtonDisabled: {
      ...button,
      backgroundColor: theme.colors.surface2,
      borderWidth: 1,
      borderColor: theme.colors.border,
      opacity: 0.5,
    },
    secondaryButtonText: { color: theme.colors.foreground },
    buttonRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 },
    /** Small grey note, e.g. what a button is about to do. */
    hint: { color: theme.colors.foregroundMuted, fontSize: 12, marginTop: 8 },
    outputBox: {
      marginTop: 4,
      borderWidth: 1,
      borderRadius: 6,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface1,
    },
    outputContent: { padding: 10 },
    outputBoxWrapped: {
      marginTop: 4,
      padding: 10,
      borderWidth: 1,
      borderRadius: 6,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface1,
    },
    output: { color: theme.colors.foreground, fontFamily: MONOSPACE, fontSize: 12 },
  };
}

export function Row({ styles, label, value }: { styles: Styles; label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value} selectable>
        {value}
      </Text>
    </View>
  );
}

export function TextButton({
  styles,
  label,
  disabled,
  onPress,
  secondary = false,
}: {
  styles: Styles;
  label: string;
  disabled: boolean;
  onPress: () => void;
  /** A plain button for actions such as Cancel, next to the accent-colored main action. */
  secondary?: boolean;
}) {
  let style;
  if (secondary) {
    style = disabled ? styles.secondaryButtonDisabled : styles.secondaryButton;
  } else {
    style = disabled ? styles.buttonDisabled : styles.button;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={style}
    >
      <Text style={secondary ? styles.secondaryButtonText : styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export type PillTone = "success" | "danger";

/** A section title, optionally with a status pill to its right. */
export function SectionHeader({
  styles,
  title,
  pill,
}: {
  styles: Styles;
  title: string;
  pill?: { tone: PillTone; label: string };
}) {
  return (
    <View style={styles.headerRow}>
      <Text style={styles.heading}>{title}</Text>
      {pill === undefined ? null : (
        <View style={pill.tone === "success" ? styles.pillSuccess : styles.pillDanger}>
          <Text style={pill.tone === "success" ? styles.pillSuccessText : styles.pillDangerText}>
            {pill.label}
          </Text>
        </View>
      )}
    </View>
  );
}
