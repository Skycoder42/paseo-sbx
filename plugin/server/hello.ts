import type { RpcOutput } from "@getpaseo/plugin";
import type { helloRpc } from "../shared/hello";

export function getHello(): RpcOutput<typeof helloRpc> {
  console.log("paseo-sbx: hello.get called");
  return {
    message: "Hello from paseo-sbx",
    nodeVersion: process.version,
  };
}
