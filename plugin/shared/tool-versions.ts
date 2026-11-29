import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const toolResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), version: z.string() }),
  z.object({ status: z.literal("missing"), message: z.string() }),
  z.object({ status: z.literal("error"), message: z.string() }),
]);

export type ToolResult = z.infer<typeof toolResultSchema>;

export const toolVersionsRpc = defineRpc({
  name: "host.tool-versions",
  input: z.object({}),
  output: z.object({
    platform: z.string(),
    hostname: z.string(),
    sbx: toolResultSchema,
    git: toolResultSchema,
  }),
});
