import { describe, expect, it } from "vitest";
import { referencesPaseoKit } from "../paseo-kit";

describe("referencesPaseoKit", () => {
  it.each([
    "kits:\n  - docker.io/skycoder42/sbx-kit-paseo:0.18.1",
    "kits:\n  - skycoder42/sbx-kit-paseo:latest",
    "kits:\n  - index.docker.io/skycoder42/sbx-kit-paseo:0.18.1-abc",
    "kits:\n  - docker.io/skycoder42/sbx-kit-paseo@sha256:0123abcd",
    "kits:\n  - docker.io/skycoder42/sbx-kit-paseo",
    'kits:\n  - "docker.io/skycoder42/sbx-kit-paseo:0.18.1"',
    "kits:\n  - source: docker.io/skycoder42/sbx-kit-paseo:0.18.1\n    args: {}",
    "kits: [docker.io/skycoder42/sbx-kit-paseo:0.18.1, other/kit]",
    "kits:\r\n  - Docker.io/Skycoder42/sbx-kit-paseo:0.18.1\r\n",
    "kits:\n  - docker.io/skycoder42/sbx-kit-paseo:0.18.1 # pinned",
    "kits:\n  - other/kit\n  - docker.io/skycoder42/sbx-kit-paseo:0.18.1",
  ])("finds the kit in %j", (sbxenv) => {
    expect(referencesPaseoKit(sbxenv)).toBe(true);
  });

  it.each([
    "agent: shell\n",
    "kits:\n  - docker.io/sbx/playwright:1.61.1",
    "kits:\n  # - docker.io/skycoder42/sbx-kit-paseo:0.18.1",
    "kits:\n  - docker.io/other/x # docker.io/skycoder42/sbx-kit-paseo",
    "kits:\n  - docker.io/skycoder42/sbx-kit-paseo-fork:1",
    "kits:\n  - ghcr.io/skycoder42/sbx-kit-paseo:1",
    "kits:\n  - docker.io/notskycoder42/sbx-kit-paseo:1",
    "kits:\n  - ./skycoder42/sbx-kit-paseo",
    "kits:\n  - source: ./kits/tool",
    "kits: docker.io/skycoder42/sbx-kit-paseo:0.18.1",
    "mounts:\n  - docker.io/skycoder42/sbx-kit-paseo:0.18.1",
    "- docker.io/skycoder42/sbx-kit-paseo:0.18.1",
    "kits: [unclosed",
    "",
  ])("does not find the kit in %j", (sbxenv) => {
    expect(referencesPaseoKit(sbxenv)).toBe(false);
  });
});
