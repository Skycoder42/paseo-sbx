import type { PluginServerContext } from "@getpaseo/plugin/server";
import { runCheckout } from "./server/checkout";
import { runPlan } from "./server/plan";
import { runPreflight } from "./server/preflight";
import { getToolVersions } from "./server/tool-versions";
import { preflightRpc } from "./shared/preflight";
import { checkoutRpc, planRpc } from "./shared/sandbox";
import { toolVersionsRpc } from "./shared/tool-versions";

export default function contribute(server: PluginServerContext) {
  console.log(`paseo-sbx server started (node ${process.version})`);
  server.handle(toolVersionsRpc, () => getToolVersions());
  server.handle(preflightRpc, (input, context) =>
    runPreflight(input, (options) => context.paseo.workspaces.list(options)),
  );
  server.handle(checkoutRpc, (input, context) =>
    runCheckout(input, (options) => context.paseo.workspaces.list(options)),
  );
  server.handle(planRpc, (input) => runPlan(input));
  return () => {
    console.log("paseo-sbx server stopped");
  };
}
