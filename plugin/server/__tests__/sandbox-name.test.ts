import { describe, expect, it } from "vitest";
import { randomSuffix, sandboxName } from "../sandbox-name";

const fixed = () => "k3f9";

/** What `sbx create --help` allows; the schema itself is stricter (no dots). */
const ALLOWED = /^[a-z0-9-]{2,63}$/;

describe("sandboxName", () => {
  it.each([
    ["paseo-sbx", "feature/login", "paseo-sbx-feature-login-k3f9"],
    ["my-app", "renovate/dotnet/net5", "my-app-renovate-dotnet-net5-k3f9"],
    ["My_App", "Feature/Ä-Thing", "my-app-feature-thing-k3f9"],
    ["app", "v1.2.3", "app-v1-2-3-k3f9"],
    ["app", "a--//__b", "app-a-b-k3f9"],
  ])("builds %s + %s → %s", (repo, branch, expected) => {
    expect(sandboxName(repo, branch, fixed)).toBe(expected);
  });

  it("drops empty parts together with their dash", () => {
    expect(sandboxName("app", "---", fixed)).toBe("app-k3f9");
    expect(sandboxName("äöü", "main", fixed)).toBe("main-k3f9");
    expect(sandboxName("...", "///", fixed)).toBe("k3f9");
  });

  it("shortens the repo to 20 and the branch to 30 characters", () => {
    const name = sandboxName("r".repeat(40), "b".repeat(80), fixed);

    expect(name).toBe(`${"r".repeat(20)}-${"b".repeat(30)}-k3f9`);
    expect(name).toHaveLength(56);
  });

  it("does not leave a dash at the end of a shortened part", () => {
    expect(sandboxName("a".repeat(19) + "-xyz", "b".repeat(29) + "-xyz", fixed)).toBe(
      `${"a".repeat(19)}-${"b".repeat(29)}-k3f9`,
    );
  });

  it.each([
    ["paseo-sbx", "feature/login"],
    ["x", "y"],
    ["", ""],
    ["Ünïcödé Repo", "feature/ä/ö/ü"],
    ["-".repeat(100), ".".repeat(100)],
    ["R".repeat(100), "B/".repeat(100)],
  ])("always yields a name sbx accepts (%s, %s)", (repo, branch) => {
    const name = sandboxName(repo, branch);

    expect(name).toMatch(ALLOWED);
    expect(name).not.toMatch(/^-|-$|--/);
    expect(name).not.toBe("default");
  });
});

describe("randomSuffix", () => {
  it("yields 4 characters from a-z0-9", () => {
    for (let i = 0; i < 100; i++) {
      expect(randomSuffix()).toMatch(/^[a-z0-9]{4}$/);
    }
  });

  it("varies", () => {
    const seen = new Set(Array.from({ length: 50 }, () => randomSuffix()));

    expect(seen.size).toBeGreaterThan(40);
  });
});
