import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useMemo } from "react";
import { Text, View } from "react-native";

export type CalloutTone = "info" | "warning";

const ICONS: Record<CalloutTone, string> = { info: "Info", warning: "TriangleAlert" };

/** A bordered hint box. The theme has no info color, so `info` uses the accent color. */
export function Callout({
  theme,
  tone,
  children,
}: {
  theme: PluginTheme;
  tone: CalloutTone;
  children: string;
}) {
  const color = tone === "warning" ? theme.colors.statusWarning : theme.colors.accent;
  const styles = useMemo(
    () => ({
      box: {
        flexDirection: "row" as const,
        alignItems: "flex-start" as const,
        gap: 8,
        paddingVertical: 10,
        paddingHorizontal: 12,
        marginVertical: 4,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: color,
        backgroundColor: theme.colors.surface1,
      },
      text: { color: theme.colors.foreground, flexShrink: 1 },
    }),
    [color, theme],
  );

  return (
    <View style={styles.box} accessibilityRole="alert">
      <Icon name={ICONS[tone]} size={16} color={color} />
      <Text style={styles.text}>{children}</Text>
    </View>
  );
}
