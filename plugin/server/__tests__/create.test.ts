import { execCommand } from "@getpaseo/plugin/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type CreateEvent, type CreateInput, createSubscription } from "../../shared/sandbox";
import { runCreate } from "../create";
import { planFingerprint } from "../fingerprint";
import type { RunCommand } from "../run-command";
import { SBX_TIMEOUT_MS } from "../sandboxes";
import type { StreamCommand } from "../stream-command";
import { createRepo, GIT_TEST_ENV, removeTempDirs, type TestRepo } from "./git-repo";

const NAME = "repo-main-k3f9";
const PLAN_OUTPUT = "SANDBOX\n  + x\n\n1 to add · 0 to change · 0 to destroy · 1 to run\n";
const CREATE_ARGS = ["env", "create", "--clone", "--force", "--no-input", "--name", NAME];

type FakeSbx = (args: string[]) => Promise<string>;

interface Setup {
  /** `sbx ls --json` answers with these names, one entry per call; the last one repeats. */
  lsNames?: string[][];
  plan?: () => Promise<string>;
  rm?: () => Promise<string>;
  stream?: StreamCommand;
}

function failure(fields: Record<string, unknown>): Error {
  return Object.assign(new Error("Command failed: sbx"), fields);
}

/** Passes git on to the real `execCommand` and answers sbx from `setup`. */
function fakes(setup: Setup = {}) {
  const lsNames = [...(setup.lsNames ?? [[]])];
  const sbx = vi.fn<FakeSbx>((args) => {
    if (args[0] === "env" && args[1] === "plan") {
      return setup.plan?.() ?? Promise.resolve(PLAN_OUTPUT);
    }
    if (args[0] === "ls") {
      const names = lsNames.length > 1 ? lsNames.shift() : lsNames[0];
      return Promise.resolve(JSON.stringify((names ?? []).map((name) => ({ name }))));
    }
    if (args[0] === "rm") {
      return setup.rm?.() ?? Promise.resolve("");
    }
    return Promise.reject(new Error(`unexpected sbx ${args.join(" ")}`));
  });
  const run: RunCommand = async (command, args, options) =>
    command === "sbx"
      ? { stdout: await sbx(args), stderr: "" }
      : execCommand(command, args, options);
  const stream = vi.fn<StreamCommand>(
    setup.stream ??
      ((_command, _args, { onLine }) => {
        onLine("Creating sandbox");
        onLine("Done");
        return Promise.resolve();
      }),
  );
  return { run, sbx, stream };
}

function inputFor(repo: TestRepo, fingerprint = planFingerprint(PLAN_OUTPUT)): CreateInput {
  return { mainCheckout: repo.path, branch: "main", sandboxName: NAME, fingerprint };
}

async function create(
  input: CreateInput,
  { run, stream }: ReturnType<typeof fakes>,
  signal = new AbortController().signal,
): Promise<CreateEvent[]> {
  const events: CreateEvent[] = [];
  await runCreate(
    input,
    (event) => {
      // Every event must satisfy the subscription contract.
      expect(() => createSubscription.event.parse(event)).not.toThrow();
      events.push(event);
      return Promise.resolve();
    },
    signal,
    run,
    stream,
  );
  return events;
}

const sbxCalls = (sbx: ReturnType<typeof fakes>["sbx"], verb: string) =>
  sbx.mock.calls.filter(([args]) => args[0] === verb);

beforeEach(() => {
  for (const [key, value] of Object.entries(GIT_TEST_ENV)) {
    vi.stubEnv(key, value);
  }
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  removeTempDirs();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("runCreate: success", () => {
  it("streams the output of sbx env create and ends with done", async () => {
    const repo = createRepo();

    expect(await create(inputFor(repo), fakes())).toEqual([
      { type: "output", line: "Creating sandbox" },
      { type: "output", line: "Done" },
      { type: "done" },
    ]);
  });

  it("runs sbx env create in the main checkout, without prompts and with the sandbox name", async () => {
    const repo = createRepo();
    const deps = fakes();
    const signal = new AbortController().signal;

    await create(inputFor(repo), deps, signal);

    // No PATH argument: an explicit PATH would skip the user defaults in ~/.sbxenv.yaml.
    expect(deps.stream).toHaveBeenCalledExactlyOnceWith("sbx", CREATE_ARGS, {
      cwd: repo.path,
      signal,
      onLine: expect.any(Function),
    });
    expect(sbxCalls(deps.sbx, "rm")).toEqual([]);
  });
});

describe("runCreate: stale plan", () => {
  it("refuses when the plan changed since the user saw it", async () => {
    const repo = createRepo();
    const deps = fakes({ plan: () => Promise.resolve(`${PLAN_OUTPUT}+ new host command\n`) });

    expect(await create(inputFor(repo), deps)).toEqual([
      { type: "stale", message: "The plan changed since you saw it. Run the plan again." },
    ]);
    expect(deps.stream).not.toHaveBeenCalled();
    expect(sbxCalls(deps.sbx, "ls")).toEqual([]);
  });

  it("refuses with the plan's message when the plan fails", async () => {
    const repo = createRepo();
    const deps = fakes();

    expect(await create({ ...inputFor(repo), branch: "feature" }, deps)).toEqual([
      { type: "stale", message: expect.stringMatching(/is no longer on feature/) },
    ]);
    expect(deps.stream).not.toHaveBeenCalled();
  });
});

describe("runCreate: name taken", () => {
  it("refuses without creating or removing anything", async () => {
    const repo = createRepo();
    const deps = fakes({ lsNames: [[NAME]] });

    expect(await create(inputFor(repo), deps)).toEqual([
      { type: "failed", message: `A sandbox named ${NAME} already exists.`, removed: false },
    ]);
    expect(deps.stream).not.toHaveBeenCalled();
    expect(sbxCalls(deps.sbx, "rm")).toEqual([]);
  });

  it("reports a failing sbx ls without creating anything", async () => {
    const repo = createRepo();
    const deps = fakes();
    deps.sbx.mockImplementation((args) =>
      args[0] === "ls"
        ? Promise.reject(failure({ code: 1, stderr: "error: daemon not running\n" }))
        : Promise.resolve(PLAN_OUTPUT),
    );

    expect(await create(inputFor(repo), deps)).toEqual([
      { type: "failed", message: "error: daemon not running", removed: false },
    ]);
    expect(deps.stream).not.toHaveBeenCalled();
  });
});

describe("runCreate: sbx env create fails", () => {
  const failing: StreamCommand = (_command, _args, { onLine }) => {
    onLine("Building kit");
    return Promise.reject(
      failure({
        code: 1,
        stderr: "Building kit\nerror: kit build failed\ntry: sbx env create --help\n",
      }),
    );
  };

  it("removes a sandbox that was left behind", async () => {
    const repo = createRepo();
    const deps = fakes({ lsNames: [[], [NAME]], stream: failing });

    expect(await create(inputFor(repo), deps)).toEqual([
      { type: "output", line: "Building kit" },
      { type: "failed", message: "error: kit build failed", removed: true },
    ]);
    expect(sbxCalls(deps.sbx, "rm")).toEqual([[["rm", "--force", NAME]]]);
  });

  it("removes nothing when no sandbox was left behind", async () => {
    const repo = createRepo();
    const deps = fakes({ lsNames: [[], ["other"]], stream: failing });

    expect((await create(inputFor(repo), deps)).at(-1)).toEqual({
      type: "failed",
      message: "error: kit build failed",
      removed: false,
    });
    expect(sbxCalls(deps.sbx, "rm")).toEqual([]);
  });

  it("names the command to remove the sandbox by hand when removing fails", async () => {
    const repo = createRepo();
    const deps = fakes({
      lsNames: [[], [NAME]],
      stream: failing,
      rm: () => Promise.reject(failure({ code: 1, stderr: "error: busy\n" })),
    });

    expect((await create(inputFor(repo), deps)).at(-1)).toEqual({
      type: "failed",
      message: `error: kit build failed\nRemove it with: sbx rm --force ${NAME}`,
      removed: false,
    });
  });

  it("names the command to remove the sandbox by hand when sbx ls fails afterwards", async () => {
    const repo = createRepo();
    const deps = fakes({ stream: failing });
    let lsCalls = 0;
    deps.sbx.mockImplementation((args) => {
      if (args[0] === "ls") {
        lsCalls += 1;
        return lsCalls === 1 ? Promise.resolve("[]") : Promise.reject(new Error("ls broke"));
      }
      return Promise.resolve(PLAN_OUTPUT);
    });

    expect((await create(inputFor(repo), deps)).at(-1)).toEqual({
      type: "failed",
      message: `error: kit build failed\nIf sbx ls shows ${NAME}, remove it with: sbx rm --force ${NAME}`,
      removed: false,
    });
    expect(sbxCalls(deps.sbx, "rm")).toEqual([]);
  });

  it("says so when sbx is missing", async () => {
    const repo = createRepo();
    const deps = fakes({ stream: () => Promise.reject(failure({ code: "ENOENT" })) });

    expect((await create(inputFor(repo), deps)).at(-1)).toEqual({
      type: "failed",
      message: expect.stringMatching(/^sbx was not found on PATH/),
      removed: false,
    });
  });
});

describe("runCreate: abort", () => {
  it("stops without cleaning up and without a final event", async () => {
    const repo = createRepo();
    const controller = new AbortController();
    const deps = fakes({
      stream: (_command, _args, { onLine }) => {
        onLine("Pulling image");
        controller.abort();
        return Promise.reject(new DOMException("aborted", "AbortError"));
      },
    });

    expect(await create(inputFor(repo), deps, controller.signal)).toEqual([
      { type: "output", line: "Pulling image" },
    ]);
    // Only the check before create; sbx removes an aborted create itself.
    expect(sbxCalls(deps.sbx, "ls")).toHaveLength(1);
    expect(sbxCalls(deps.sbx, "rm")).toEqual([]);
  });
});

describe("runCreate: logging", () => {
  it("logs the main checkout and the outcome", async () => {
    const repo = createRepo();

    await create(inputFor(repo), fakes());
    await create(inputFor(repo, "other"), fakes());
    await create(inputFor(repo), fakes({ lsNames: [[NAME]] }));
    await create(
      inputFor(repo),
      fakes({
        lsNames: [[], [NAME]],
        stream: () => Promise.reject(failure({ code: 1, stderr: "error: x\n" })),
      }),
    );

    const log = `paseo-sbx: sandbox.create ${repo.path} ->`;
    expect(console.log).toHaveBeenCalledWith(`${log} done`);
    expect(console.log).toHaveBeenCalledWith(`${log} stale`);
    expect(console.log).toHaveBeenCalledWith(`${log} failed`);
    expect(console.log).toHaveBeenCalledWith(`${log} failed, removed`);
  });

  it("logs an abort", async () => {
    const repo = createRepo();
    const controller = new AbortController();
    controller.abort();
    const deps = fakes({
      stream: () => Promise.reject(new DOMException("aborted", "AbortError")),
    });

    await create(inputFor(repo), deps, controller.signal);

    expect(console.log).toHaveBeenCalledWith(`paseo-sbx: sandbox.create ${repo.path} -> aborted`);
  });
});

it("keeps the sbx timeout for ls and rm at 60 s", () => {
  expect(SBX_TIMEOUT_MS).toBe(60_000);
});
