import type { PluginServerContext } from "@getpaseo/plugin/server";
import { getHello } from "./server/hello";
import { helloRpc } from "./shared/hello";

export default function contribute(server: PluginServerContext) {
  console.log(`paseo-sbx server started (node ${process.version})`);
  server.handle(helloRpc, getHello);
  return () => {
    console.log("paseo-sbx server stopped");
  };
}
