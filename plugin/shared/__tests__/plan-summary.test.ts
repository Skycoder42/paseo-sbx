import { describe, expect, it } from "vitest";
import { planSummary } from "../plan-summary";

const SUMMARY = "2 to add · 0 to change · 0 to destroy · 1 needs approval";

describe("planSummary", () => {
  it("returns the summary line at the end of the plan", () => {
    expect(planSummary(`ENVIRONMENT\n  Name: x\n\nSANDBOX\n  + x\n\n${SUMMARY}\n`)).toBe(SUMMARY);
  });

  it("ignores trailing blank lines and surrounding spaces", () => {
    expect(planSummary(`SANDBOX\n  + x\n\n   ${SUMMARY}   \n\n\n`)).toBe(SUMMARY);
  });

  it("finds the summary even when lines follow it", () => {
    expect(planSummary(`SANDBOX\n\n${SUMMARY}\n\nNote: something\n`)).toBe(SUMMARY);
  });

  it("returns null without a summary line", () => {
    expect(planSummary("SANDBOX\n  + x\n")).toBeNull();
    expect(planSummary("")).toBeNull();
  });
});
