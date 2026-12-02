import { describe, expect, it } from "vitest";
import { createLineSplitter, STDERR_TAIL_LINES, streamCommand } from "../stream-command";

async function collect(script: string, signal = new AbortController().signal) {
  const lines: string[] = [];
  let error: unknown = null;
  try {
    await streamCommand("sh", ["-c", script], {
      cwd: process.cwd(),
      signal,
      onLine: (line) => lines.push(line),
    });
  } catch (caught) {
    error = caught;
  }
  return { lines, error };
}

describe("createLineSplitter", () => {
  it("splits on \\n, \\r\\n and a lone \\r and drops empty lines", () => {
    const lines: string[] = [];
    const splitter = createLineSplitter((line) => lines.push(line));

    splitter.push("a\nb\r\nc\r10%\r20%\r\n\n");
    splitter.flush();

    expect(lines).toEqual(["a", "b", "c", "10%", "20%"]);
  });

  it("joins a line split across chunks and emits the rest on flush", () => {
    const lines: string[] = [];
    const splitter = createLineSplitter((line) => lines.push(line));

    splitter.push("hel");
    splitter.push("lo\nwor");
    expect(lines).toEqual(["hello"]);

    splitter.flush();
    expect(lines).toEqual(["hello", "wor"]);
  });

  it("treats \\r and \\n in separate chunks as one break", () => {
    const lines: string[] = [];
    const splitter = createLineSplitter((line) => lines.push(line));

    splitter.push("a\r");
    splitter.push("\nb\n");

    expect(lines).toEqual(["a", "b"]);
  });
});

describe("streamCommand", () => {
  it("passes on the lines of stdout and stderr and resolves on exit 0", async () => {
    const { lines, error } = await collect("echo out; echo err >&2; printf 'last'");

    expect(error).toBeNull();
    expect(lines.toSorted()).toEqual(["err", "last", "out"]);
  });

  it("splits progress lines on \\r", async () => {
    const { lines } = await collect(String.raw`printf '10%%\r20%%\r30%%\n'`);

    expect(lines).toEqual(["10%", "20%", "30%"]);
  });

  it("runs in cwd", async () => {
    const lines: string[] = [];
    await streamCommand("pwd", [], {
      cwd: "/",
      signal: new AbortController().signal,
      onLine: (line) => lines.push(line),
    });

    expect(lines).toEqual(["/"]);
  });

  it("rejects like execCommand on a non-zero exit", async () => {
    const { error } = await collect("echo 'error: broken' >&2; exit 3");

    expect(error).toMatchObject({ code: 3, stderr: "error: broken\n" });
    expect(error).toBeInstanceOf(Error);
  });

  it("keeps only the last lines of stderr", async () => {
    const { error } = await collect(
      `i=0; while [ $i -lt ${STDERR_TAIL_LINES + 5} ]; do echo "line $i" >&2; i=$((i+1)); done; exit 1`,
    );

    const stderr = (error as { stderr: string }).stderr;
    expect(stderr.split("\n").filter(Boolean)).toHaveLength(STDERR_TAIL_LINES);
    expect(stderr.endsWith(`line ${STDERR_TAIL_LINES + 4}\n`)).toBe(true);
  });

  it("rejects with ENOENT for an unknown command", async () => {
    const promise = streamCommand("paseo-sbx-no-such-command", [], {
      cwd: process.cwd(),
      signal: new AbortController().signal,
      onLine: () => undefined,
    });

    await expect(promise).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("stops the process on abort and rejects with an AbortError", async () => {
    const controller = new AbortController();
    const started = Date.now();
    const promise = collect("echo started; sleep 30", controller.signal);
    setTimeout(() => controller.abort(), 200);

    const { lines, error } = await promise;

    expect(lines).toEqual(["started"]);
    expect(error).toMatchObject({ name: "AbortError" });
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it("does not start the process when already aborted", async () => {
    const controller = new AbortController();
    controller.abort();

    const { lines, error } = await collect("echo started", controller.signal);

    expect(lines).toEqual([]);
    expect(error).toMatchObject({ name: "AbortError" });
  });
});
