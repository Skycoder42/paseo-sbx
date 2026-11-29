import { describe, expect, it } from "vitest";
import { helloRpc } from "../../shared/hello";
import { getHello } from "../hello";

describe("getHello", () => {
  it("greets with the Node version of the plugin process", () => {
    expect(getHello()).toEqual({
      message: "Hello from paseo-sbx",
      nodeVersion: process.version,
    });
  });

  it("matches the output schema of the RPC contract", () => {
    expect(() => helloRpc.output.parse(getHello())).not.toThrow();
  });
});
