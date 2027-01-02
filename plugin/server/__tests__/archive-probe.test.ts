import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listSandboxHosts, listSandboxes, readSandbox, REMOTE_SCRIPT } from "../archive-probe";
import { type HostEntry, parseRemoteOutput } from "../archive-watch";
import { COMMAND_TIMEOUT_MS, type RunCommand } from "../run-command";

const NAME = "my-app-main-k3f9";

function failing(fields: Record<string, unknown>): RunCommand {
  return () => Promise.reject(Object.assign(new Error("Command failed"), fields));
}

function notUsed(): Promise<void> {
  return Promise.reject(new Error("not used"));
}

function answering(stdout: string): RunCommand {
  return () => Promise.resolve({ stdout, stderr: "" });
}

describe("listSandboxHosts", () => {
  it("returns the marked hosts", async () => {
    const entries: HostEntry[] = [
      {
        registrationId: "reg_1",
        serverId: "srv_1",
        status: "online",
        metadata: { "sbx-sandbox": NAME },
      },
      { registrationId: "reg_2", serverId: "srv_2", metadata: {} },
      { registrationId: "reg_3", serverId: "srv_3" },
    ];
    const result = await listSandboxHosts({
      list: () => Promise.resolve({ hosts: entries }),
      remove: notUsed,
    });
    expect(result).toEqual({
      ok: true,
      hosts: [
        { sandboxName: NAME, registrationId: "reg_1", serverId: "srv_1", hostStatus: "online" },
      ],
    });
  });

  it("turns a failing list into a reason", async () => {
    const result = await listSandboxHosts({
      list: () => Promise.reject(new Error("daemon gone")),
      remove: notUsed,
    });
    expect(result).toEqual({ ok: false, reason: "host list failed: daemon gone" });
  });

  it("describes a thrown non-error", async () => {
    const result = await listSandboxHosts({ list: () => Promise.reject("boom"), remove: notUsed });
    expect(result).toEqual({ ok: false, reason: "host list failed: boom" });
  });
});

const RUNNING = '{"status": "running", "socket": "/s/sandboxd.sock", "logs": "/s/daemon.log"}';
const STOPPED = '{"status": "stopped", "socket": "/s/sandboxd.sock"}';

/** Answers `sbx daemon status` with `daemon` and `sbx ls` with `ls`. */
function sbx(daemon: RunCommand, ls: RunCommand): RunCommand {
  return (command, args, options) =>
    args[0] === "daemon" ? daemon(command, args, options) : ls(command, args, options);
}

describe("listSandboxes", () => {
  it("asks the daemon status first, then runs sbx ls --json, both with a timeout", async () => {
    const run = vi.fn<RunCommand>(
      sbx(answering(RUNNING), answering('[{"name":"a","status":"running"}]')),
    );
    expect(await listSandboxes(run)).toEqual({ ok: true, status: new Map([["a", "running"]]) });
    expect(run.mock.calls).toEqual([
      ["sbx", ["daemon", "status", "--json"], { timeout: COMMAND_TIMEOUT_MS }],
      ["sbx", ["ls", "--json"], { timeout: COMMAND_TIMEOUT_MS }],
    ]);
  });

  it.each([
    ["a stopped daemon", answering(STOPPED), "sbx daemon stopped"],
    ["an unknown status", answering('{"status": "starting"}'), "sbx daemon starting"],
    ["no JSON", answering("Daemon is running"), "sbx daemon status returned no readable status"],
    ["empty output", answering(""), "sbx daemon status returned no readable status"],
    ["a JSON array", answering("[]"), "sbx daemon status returned no readable status"],
    [
      "no string status",
      answering('{"status": 1}'),
      "sbx daemon status returned no readable status",
    ],
    [
      "a non-zero exit",
      failing({ code: 1, stderr: "ERROR: no socket\n" }),
      "sbx daemon status failed with exit code 1: ERROR: no socket",
    ],
    [
      "a timeout",
      failing({ killed: true, signal: "SIGTERM" }),
      "sbx daemon status did not answer within 10 s",
    ],
  ])("never runs sbx ls for %s", async (_case, daemon, reason) => {
    const ls = vi.fn<RunCommand>(answering("[]"));
    expect(await listSandboxes(sbx(daemon, ls))).toEqual({ ok: false, reason });
    expect(ls).not.toHaveBeenCalled();
  });

  it("fails when sbx is missing", async () => {
    const result = await listSandboxes(failing({ code: "ENOENT" }));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(/^sbx daemon status was not found on PATH/);
  });

  it("fails on sbx ls output that is no JSON array", async () => {
    expect(await listSandboxes(sbx(answering(RUNNING), answering("No sandboxes found.")))).toEqual({
      ok: false,
      reason: "sbx ls returned no JSON array",
    });
  });

  it("fails with the first stderr line on a non-zero exit of sbx ls", async () => {
    const run = sbx(
      answering(RUNNING),
      failing({ code: 1, stderr: "\nERROR: not logged in\nmore" }),
    );
    expect(await listSandboxes(run)).toEqual({
      ok: false,
      reason: "sbx ls failed with exit code 1: ERROR: not logged in",
    });
  });

  it("fails on a timeout of sbx ls", async () => {
    const run = sbx(answering(RUNNING), failing({ killed: true, signal: "SIGTERM" }));
    expect(await listSandboxes(run)).toEqual({
      ok: false,
      reason: "sbx ls did not answer within 10 s",
    });
  });
});

describe("readSandbox", () => {
  it("runs the script as one ssh argument, non-interactive, with timeouts", async () => {
    const run = vi.fn<RunCommand>(answering("server-id srv_1\n[]\n"));
    expect(await readSandbox(NAME, run)).toEqual({
      kind: "ok",
      serverId: "srv_1",
      registry: "[]\n",
    });
    expect(run).toHaveBeenCalledWith(
      "ssh",
      ["-o", "BatchMode=yes", "-o", "ConnectTimeout=5", `${NAME}.sbx`, REMOTE_SCRIPT],
      { timeout: COMMAND_TIMEOUT_MS },
    );
  });

  it("reads the daemon id first, then the registry from paseo.db", () => {
    const lines = REMOTE_SCRIPT.split("\n");
    expect(lines.slice(0, 3)).toEqual([
      'home="${PASEO_HOME:-$HOME/.paseo}"',
      `printf 'server-id %s\\n' "$(cat "$home/server-id" 2>/dev/null)"`,
      '[ -f "$home/paseo.db" ] || exit 3',
    ]);
    expect(lines.at(-1)).toMatch(/^exec "\$node" --no-warnings -e '[^']*' "\$home\/paseo\.db"$/);
  });

  it("reports a missing server id as null", async () => {
    expect(await readSandbox(NAME, answering("server-id \n[]"))).toEqual({
      kind: "ok",
      serverId: null,
      registry: "[]",
    });
  });

  it("reports exit 3 as a missing registry", async () => {
    expect(await readSandbox(NAME, failing({ code: 3, stderr: "" }))).toEqual({
      kind: "no-registry",
    });
  });

  it("reports an ssh error with exit code and first stderr line", async () => {
    const run = failing({ code: 255, stderr: "ssh: connect to host: Connection refused\n" });
    expect(await readSandbox(NAME, run)).toEqual({
      kind: "failed",
      reason: "ssh failed with exit code 255: ssh: connect to host: Connection refused",
    });
  });

  it("reports a timeout", async () => {
    expect(await readSandbox(NAME, failing({ killed: true, signal: "SIGTERM" }))).toEqual({
      kind: "failed",
      reason: "ssh did not answer within 10 s",
    });
  });

  it("reports a missing ssh", async () => {
    const result = await readSandbox(NAME, failing({ code: "ENOENT" }));
    expect(result.kind).toBe("failed");
    expect(result.kind === "failed" && result.reason).toMatch(/^ssh was not found on PATH/);
  });
});

describe("REMOTE_SCRIPT in a shell", () => {
  let home: string;

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "paseo-home-"));
  });

  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  function runScript(): Promise<{ code: number; stdout: string }> {
    return new Promise((resolve, reject) => {
      execFile(
        "sh",
        ["-c", REMOTE_SCRIPT],
        // The Node running the tests stands in for the kit's Node under /opt/paseo.
        {
          env: {
            ...process.env,
            PASEO_HOME: home,
            PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
          },
        },
        (error, stdout) => {
          if (error !== null && typeof error.code !== "number") {
            reject(error);
            return;
          }
          resolve({ code: error === null ? 0 : (error.code as number), stdout });
        },
      );
    });
  }

  function createDatabase(sql: string): void {
    const db = new DatabaseSync(join(home, "paseo.db"));
    db.exec(sql);
    db.close();
  }

  it("prints the daemon id and the registry as a JSON array, archived_at from the column", async () => {
    await writeFile(join(home, "server-id"), "srv_1\n");
    createDatabase(`
      CREATE TABLE workspaces (workspace_id TEXT PRIMARY KEY, archived_at TEXT, record_json TEXT NOT NULL);
      INSERT INTO workspaces VALUES
        ('wks_1', NULL, '{"workspaceId":"wks_1","cwd":"/a","metadata":{"k":1}}'),
        ('wks_2', '2027-01-02T09:00:00.000Z', '{"workspaceId":"wks_2","archivedAt":null}');
    `);

    const { code, stdout } = await runScript();
    const { serverId, registry } = parseRemoteOutput(stdout);
    expect(code).toBe(0);
    expect(serverId).toBe("srv_1");
    expect(JSON.parse(registry)).toEqual([
      { workspaceId: "wks_1", cwd: "/a", metadata: { k: 1 }, archivedAt: null },
      { workspaceId: "wks_2", archivedAt: "2027-01-02T09:00:00.000Z" },
    ]);
  });

  it("exits 3 without any registry", async () => {
    expect((await runScript()).code).toBe(3);
  });

  it("exits 3 for a database without workspaces table", async () => {
    createDatabase("CREATE TABLE agents (id TEXT)");

    expect((await runScript()).code).toBe(3);
  });
});
