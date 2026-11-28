import { type PluginScreenProps, useRpc } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { Pressable, Text, View } from "react-native";
import { helloRpc } from "../shared/hello";

export function HelloScreen({ theme, layout }: PluginScreenProps) {
  const getHello = useRpc(helloRpc);
  const toast = useToast();
  const hello = useMutation({
    mutationFn: () => getHello({}),
    onSuccess: (result) => toast.show(result.message, { variant: "success" }),
    onError: (error) => toast.error(`paseo-sbx: ${error.message}`),
  });
  const { mutate } = hello;

  useEffect(() => {
    mutate();
  }, [mutate]);

  const styles = useMemo(
    () => ({
      screen: {
        flex: 1,
        gap: layout.compact ? 12 : 16,
        padding: layout.compact ? 16 : 24,
        backgroundColor: theme.colors.surface0,
      },
      title: { color: theme.colors.foreground, fontSize: layout.compact ? 20 : 24 },
      text: { color: theme.colors.foreground },
      muted: { color: theme.colors.foregroundMuted },
      error: { color: theme.colors.statusDanger },
      button: {
        alignSelf: "flex-start" as const,
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 6,
        backgroundColor: theme.colors.accent,
      },
      buttonDisabled: { opacity: 0.5 },
      buttonText: { color: theme.colors.accentForeground },
    }),
    [theme, layout.compact],
  );

  return (
    <View style={styles.screen}>
      {hello.isPending ? (
        <Text style={styles.muted}>Asking the daemon…</Text>
      ) : hello.isError ? (
        <Text style={styles.error}>Request failed: {hello.error.message}</Text>
      ) : hello.isSuccess ? (
        <>
          <Text style={styles.title}>{hello.data.message}</Text>
          <Text style={styles.muted}>Daemon Node version: {hello.data.nodeVersion}</Text>
        </>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Ask the daemon again"
        accessibilityState={{ disabled: hello.isPending }}
        disabled={hello.isPending}
        onPress={() => mutate()}
        style={[styles.button, hello.isPending && styles.buttonDisabled]}
      >
        <Text style={styles.buttonText}>{hello.isError ? "Retry" : "Ask again"}</Text>
      </Pressable>
    </View>
  );
}
