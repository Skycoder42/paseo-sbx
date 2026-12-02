import { randomInt } from "node:crypto";

const REPO_MAX = 20;
const BRANCH_MAX = 30;
const SUFFIX_LENGTH = 4;
const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/**
 * Names a sandbox `<repo>-<branch>-<suffix>`, e.g. `my-app-renovate-dotnet-net5-k3f9`. Each part
 * keeps only `a-z0-9` and single dashes, and an empty part is left out. At most 56 characters, so
 * always within what `sbx` allows (2–63 of letters, digits, `-` and `.`, not `default`). No
 * dots: the name later becomes the SSH host `<name>.sbx`. The random suffix lets one branch have
 * several sandboxes.
 */
export function sandboxName(
  repo: string,
  branch: string,
  random: () => string = randomSuffix,
): string {
  return [part(repo, REPO_MAX), part(branch, BRANCH_MAX), random()]
    .filter((value) => value.length > 0)
    .join("-");
}

/** 4 random characters from `a-z0-9`. */
export function randomSuffix(): string {
  return Array.from({ length: SUFFIX_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
}

function part(value: string, max: number): string {
  return trimDashes(trimDashes(value.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")).slice(0, max));
}

function trimDashes(value: string): string {
  return value.replaceAll(/^-+|-+$/g, "");
}
