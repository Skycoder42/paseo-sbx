import type { PluginClientContext } from "@getpaseo/plugin/client";
import { HelloScreen } from "./client/hello-screen";

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "hello", title: "paseo-sbx", Component: HelloScreen });
  client.addCommandCenterItem({
    id: "hello",
    title: "paseo-sbx: Hello World",
    icon: "Box",
    keywords: ["sbx", "sandbox"],
    context: "global",
    onSelect: ({ openScreen }) => openScreen({ screenId: "hello" }),
  });
  return () => {};
}
