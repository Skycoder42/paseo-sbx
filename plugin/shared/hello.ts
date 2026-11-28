import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const helloRpc = defineRpc({
  name: "hello.get",
  input: z.object({}),
  output: z.object({
    message: z.string(),
    nodeVersion: z.string(),
  }),
});
