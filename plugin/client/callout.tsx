import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useMemo } from "react";
import { Text, View } from "react-native";

export type CalloutTone = "info" | "warning" | "danger";

const LINE_HEIGHT = 20;
/** Paseo draws the glyph much smaller than `size`; 48 gives a glyph of about one text line. */
const ICON_SIZE = 48;

const ICONS: Record<CalloutTone, string> = {
  info: "Info",
  warning: "TriangleAlert",
  danger: "CircleAlert",
};

const COLORS: Record<CalloutTone, (theme: PluginTheme) => string> = {
  info: (theme) => theme.colors.accent,
  warning: (theme) => theme.colors.statusWarning,
  danger: (theme) => theme.colors.statusDanger,
};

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
  const color = COLORS[tone](theme);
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
      // One text line high, so the icon sits on the first line however long the text is.
      icon: {
        width: LINE_HEIGHT,
        height: LINE_HEIGHT,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        overflow: "visible" as const,
      },
      text: { color: theme.colors.foreground, lineHeight: LINE_HEIGHT, flexShrink: 1 },
    }),
    [color, theme],
  );

  return (
    <View style={styles.box} accessibilityRole="alert">
      <View style={styles.icon}>
        <Icon name={ICONS[tone]} size={ICON_SIZE} color={color} />
      </View>
      <Text style={styles.text}>{children}</Text>
    </View>
  );
}
