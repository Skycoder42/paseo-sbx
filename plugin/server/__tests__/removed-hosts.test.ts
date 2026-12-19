import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { RemovedHost } from "../../shared/removed-hosts";
import {
  createRemovedHostStore,
  fileAt,
  MAX_REMOVED_HOSTS,
  parseRemovedHosts,
  removedHostsFile,
  type RemovedHostsFile,
} from "../removed-hosts";
import { removeTempDirs, tempDir } from "./git-repo";

const A: RemovedHost = { sandboxName: "a", serverId: "srv_a", removedAt: "2026-12-19T10:00:00Z" };
const B: RemovedHost = { sandboxName: "b", serverId: "srv_b", removedAt: "2026-12-19T11:00:00Z" };

afterEach(removeTempDirs);

function memoryFile(initial: string | null = null) {
  const state = { text: initial, writes: 0, failRead: false, failWrite: false };
  const file: RemovedHostsFile = {
    read: () =>
      state.failRead ? Promise.reject(new Error("no access")) : Promise.resolve(state.text),
    write: (text) => {
      if (state.failWrite) {
        return Promise.reject(new Error("disk full"));
      }
      state.text = text;
      state.writes += 1;
      return Promise.resolve();
    },
  };
  return { file, state };
}

describe("removedHostsFile", () => {
  it("uses XDG_STATE_HOME, else ~/.local/state", () => {
    expect(removedHostsFile({ XDG_STATE_HOME: "/state" })).toBe(
      "/state/paseo-sbx/removed-hosts.json",
    );
    expect(removedHostsFile({})).toMatch(/\/\.local\/state\/paseo-sbx\/removed-hosts\.json$/);
  });
});

describe("parseRemovedHosts", () => {
  it("reads the stored entries and drops broken ones", () => {
    expect(parseRemovedHosts(JSON.stringify([A, { sandboxName: "x" }, "y", B]))).toEqual([A, B]);
  });

  it("starts empty without a file, with broken JSON or a non-array", () => {
    expect(parseRemovedHosts(null)).toEqual([]);
    expect(parseRemovedHosts("[{")).toEqual([]);
    expect(parseRemovedHosts('{"hosts":[]}')).toEqual([]);
  });
});

describe("fileAt", () => {
  it("reads null for a missing file, then writes and reads it, creating the directory", async () => {
    const path = join(tempDir(), "deep", "removed-hosts.json");
    const file = fileAt(path);

    expect(await file.read()).toBeNull();
    await file.write("[]\n");
    expect(await file.read()).toBe("[]\n");
    expect(await readFile(path, "utf8")).toBe("[]\n");
  });

  it("rejects on other read errors", async () => {
    const dir = tempDir();
    await expect(fileAt(dir).read()).rejects.toThrow(/EISDIR/);
  });
});

describe("createRemovedHostStore", () => {
  it("loads the stored list and tells watchers", async () => {
    const { file } = memoryFile(JSON.stringify([A]));
    const store = createRemovedHostStore(file, () => {});
    const seen: (readonly RemovedHost[])[] = [];

    store.watch((hosts) => seen.push(hosts));
    await store.add(B);

    expect(seen).toEqual([[], [A], [A, B]]);
    expect(store.snapshot()).toEqual([A, B]);
  });

  it("saves every change and replaces an entry with the same server id", async () => {
    const { file, state } = memoryFile();
    const store = createRemovedHostStore(file, () => {});
    const again = { ...A, removedAt: "2026-12-20T00:00:00Z" };

    await store.add(A);
    await store.add(B);
    await store.add(again);

    expect(state.writes).toBe(3);
    expect(parseRemovedHosts(state.text)).toEqual([B, again]);
  });

  it("keeps at most the newest entries", async () => {
    const { file } = memoryFile();
    const store = createRemovedHostStore(file, () => {});

    for (let index = 0; index <= MAX_REMOVED_HOSTS; index += 1) {
      // oxlint-disable-next-line no-await-in-loop
      await store.add({ ...A, serverId: `srv_${index}` });
    }

    expect(store.snapshot()).toHaveLength(MAX_REMOVED_HOSTS);
    expect(store.snapshot()[0]?.serverId).toBe("srv_1");
  });

  it("logs a failing read and write and keeps the list in memory", async () => {
    const { file, state } = memoryFile();
    state.failRead = true;
    state.failWrite = true;
    const logs: string[] = [];
    const store = createRemovedHostStore(file, (message) => logs.push(message));

    await store.add(A);

    expect(store.snapshot()).toEqual([A]);
    expect(logs).toEqual([
      "reading the removed hosts failed: no access",
      "saving the removed hosts failed: disk full",
    ]);
  });

  it("stops telling a watcher after unsubscribe", async () => {
    const { file } = memoryFile();
    const store = createRemovedHostStore(file, () => {});
    const seen: (readonly RemovedHost[])[] = [];

    const stop = store.watch((hosts) => seen.push(hosts));
    stop();
    await store.add(A);

    expect(seen).toEqual([[]]);
  });

  it("survives a restart through the file", async () => {
    const path = join(tempDir(), "removed-hosts.json");
    await createRemovedHostStore(fileAt(path), () => {}).add(A);

    const store = createRemovedHostStore(fileAt(path), () => {});
    await store.add(B);

    expect(store.snapshot()).toEqual([A, B]);
  });
});
