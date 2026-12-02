import { z } from "zod";
import type { RunCommand } from "./run-command";

/** For `sbx ls` and `sbx rm`, which stops a running sandbox first. */
export const SBX_TIMEOUT_MS = 60_000;

const LS_SCHEMA = z.array(z.object({ name: z.string() }));

/** The names of all local sandboxes, from `sbx ls --json`. Throws when sbx fails. */
export async function listSandboxNames(run: RunCommand): Promise<Set<string>> {
  const { stdout } = await run("sbx", ["ls", "--json"], { timeout: SBX_TIMEOUT_MS });
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    parsed = undefined;
  }
  const result = LS_SCHEMA.safeParse(parsed);
  if (!result.success) {
    throw new Error(`sbx ls --json printed unexpected output: ${stdout.slice(0, 200)}`);
  }
  return new Set(result.data.map(({ name }) => name));
}

/**
 * Removes a sandbox without asking; `--force` skips the confirmation and stops it if it runs.
 * Not `sbx env rm`, which would run the preRemove hooks of an environment that never finished.
 */
export async function removeSandbox(run: RunCommand, name: string): Promise<void> {
  await run("sbx", ["rm", "--force", name], { timeout: SBX_TIMEOUT_MS });
}
