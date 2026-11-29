import { describe, expect, it, vi } from "vitest";
import { toolVersionsRpc } from "../../shared/tool-versions";
import type { RunCommand } from "../run-command";
import { getToolVersions, TOOL_TIMEOUT_MS } from "../tool-versions";

const SBX_OUTPUT = "sbx version v0.54.0 4bec4a5ce093466e54b034146965b143d065dc09\n";
const GIT_OUTPUT = "git version 2.39.5 (Apple Git-154)\n";

function output(stdout: string, stderr = "") {
  return Promise.resolve({ stdout, stderr });
}

function fakeRun(results: Record<string, () => Promise<{ stdout: string; stderr: string }>>) {
  return vi.fn<RunCommand>((command) => {
    const result = results[command];
    if (!result) {
      throw new Error(`unexpected command ${command}`);
    }
    return result();
  });
}

function execError(fields: Record<string, unknown>) {
  return Object.assign(new Error(String(fields.message ?? "Command failed")), fields);
}

describe("getToolVersions", () => {
  it("reports the versions of sbx and git", async () => {
    const run = fakeRun({ sbx: () => output(SBX_OUTPUT), git: () => output(GIT_OUTPUT) });

    const result = await getToolVersions(run);

    expect(result.sbx).toEqual({ status: "ok", version: "v0.54.0" });
    expect(result.git).toEqual({ status: "ok", version: "2.39.5" });
    expect(result.platform).toBe(process.platform);
    expect(result.hostname).not.toBe("");
  });

  it("calls both tools with the expected arguments and timeout", async () => {
    const run = fakeRun({ sbx: () => output(SBX_OUTPUT), git: () => output(GIT_OUTPUT) });

    await getToolVersions(run);

    expect(run).toHaveBeenCalledWith("sbx", ["version"], { timeout: TOOL_TIMEOUT_MS });
    expect(run).toHaveBeenCalledWith("git", ["--version"], { timeout: TOOL_TIMEOUT_MS });
    expect(TOOL_TIMEOUT_MS).toBe(10_000);
  });

  it("falls back to stderr when stdout is empty", async () => {
    const run = fakeRun({ sbx: () => output("", SBX_OUTPUT), git: () => output(GIT_OUTPUT) });

    expect((await getToolVersions(run)).sbx).toEqual({ status: "ok", version: "v0.54.0" });
  });

  it("reports a missing tool with the searched PATH", async () => {
    const run = fakeRun({
      sbx: () => Promise.reject(execError({ code: "ENOENT", message: "spawn sbx ENOENT" })),
      git: () => output(GIT_OUTPUT),
    });

    const result = await getToolVersions(run);

    expect(result.sbx.status).toBe("missing");
    expect(result.sbx).toMatchObject({
      message: expect.stringContaining(`sbx was not found on PATH (${process.env.PATH ?? ""})`),
    });
    expect(result.git).toEqual({ status: "ok", version: "2.39.5" });
  });

  it("reports a non-zero exit with the first stderr line", async () => {
    const run = fakeRun({
      sbx: () =>
        Promise.reject(execError({ code: 2, stderr: "\nerror: daemon not running\nmore\n" })),
      git: () => output(GIT_OUTPUT),
    });

    expect((await getToolVersions(run)).sbx).toEqual({
      status: "error",
      message: "sbx failed with exit code 2: error: daemon not running",
    });
  });

  it("falls back to the error message without stderr", async () => {
    const run = fakeRun({
      sbx: () => Promise.reject(execError({ message: "boom" })),
      git: () => Promise.reject("plain failure"),
    });

    const result = await getToolVersions(run);

    expect(result.sbx).toEqual({ status: "error", message: "sbx failed: boom" });
    expect(result.git).toEqual({ status: "error", message: "git failed: plain failure" });
  });

  it("reports a timeout", async () => {
    const run = fakeRun({
      sbx: () => Promise.reject(execError({ killed: true, signal: "SIGTERM", code: null })),
      git: () => output(GIT_OUTPUT),
    });

    expect((await getToolVersions(run)).sbx).toEqual({
      status: "error",
      message: "sbx did not answer within 10 s",
    });
  });

  it("reports empty output as an error", async () => {
    const run = fakeRun({ sbx: () => output(" \n"), git: () => output(GIT_OUTPUT) });

    expect((await getToolVersions(run)).sbx).toEqual({
      status: "error",
      message: "sbx printed no version",
    });
  });

  it("matches the output schema of the RPC contract", async () => {
    const run = fakeRun({
      sbx: () => Promise.reject(execError({ code: "ENOENT" })),
      git: () => output(GIT_OUTPUT),
    });

    const result = await getToolVersions(run);

    expect(() => toolVersionsRpc.output.parse(result)).not.toThrow();
  });

  it("runs the real git by default", async () => {
    const result = await getToolVersions();

    expect(result.git.status).toBe("ok");
  });
});
