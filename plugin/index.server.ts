import type { PluginServerContext } from "@getpaseo/plugin/server";
import { getToolVersions } from "./server/tool-versions";
import { toolVersionsRpc } from "./shared/tool-versions";

export default function contribute(server: PluginServerContext) {
  console.log(`paseo-sbx server started (node ${process.version})`);
  server.handle(toolVersionsRpc, () => getToolVersions());
  return () => {
    console.log("paseo-sbx server stopped");
  };
}
