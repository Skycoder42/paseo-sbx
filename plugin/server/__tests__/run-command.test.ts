import { describe, expect, it } from "vitest";
import { describeFailure, sbxMessage } from "../run-command";

function failure(fields: Record<string, unknown>): Error {
  return Object.assign(new Error("Command failed: sbx env create"), fields);
}

describe("describeFailure", () => {
  it("names the timeout when the command was killed", () => {
    expect(describeFailure("sbx", failure({ killed: true, signal: "SIGTERM" }), 60_000)).toEqual({
      status: "error",
      message: "sbx did not answer within 60 s",
    });
  });

  it("names the signal when the command had no timeout", () => {
    expect(describeFailure("sbx", failure({ signal: "SIGKILL" }), null).message).toBe(
      "sbx was stopped by SIGKILL",
    );
  });
});

describe("sbxMessage", () => {
  it("drops try lines", () => {
    expect(sbxMessage(failure({ code: 1, stderr: "error: first\n  detail\ntry: x\n" }), 1000)).toBe(
      "error: first\n  detail",
    );
  });

  it("starts at the last error line when progress came before it", () => {
    const stderr = "Pulling image\n50%\nerror: old\nmore progress\nerror: kit failed\n  cause\n";

    expect(sbxMessage(failure({ code: 1, stderr }), null)).toBe("error: kit failed\n  cause");
  });

  it("keeps everything without an error line", () => {
    expect(sbxMessage(failure({ code: 1, stderr: "something broke\n" }), null)).toBe(
      "something broke",
    );
  });

  it("describes the exit when stderr only has try lines", () => {
    expect(sbxMessage(failure({ code: 2, stderr: "try: x\n" }), null)).toBe(
      "sbx failed with exit code 2: Command failed: sbx env create",
    );
  });

  it("says so when sbx is missing", () => {
    expect(sbxMessage(failure({ code: "ENOENT" }), null)).toMatch(/^sbx was not found on PATH/);
  });
});
