import { openExternalUrl, type PluginScreenProps } from "@getpaseo/plugin/client";
import { Loading } from "@getpaseo/plugin/client/ui";
import { useEffect } from "react";
import { HOST_SETTINGS_LINK } from "../shared/removed-hosts";

/**
 * Opens the app's host list in the settings on mount, which leaves the screen again. Target of
 * the "Sandbox removed" notification, which can only open a plugin screen.
 */
export function HostSettingsScreen(_props: PluginScreenProps) {
  useEffect(() => {
    openHostSettings();
  }, []);
  return <Loading />;
}

/** Opens Settings → Hosts; a `paseo://` link the app routes itself. */
export function openHostSettings(): void {
  openExternalUrl(HOST_SETTINGS_LINK).catch((error: unknown) => {
    console.error("paseo-sbx: opening the host settings failed", error);
  });
}
