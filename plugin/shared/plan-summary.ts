/** The counts line of `sbx env plan`, e.g. "2 to add · 0 to change · 0 to destroy · 1 needs approval". */
const SUMMARY = /\bto add\b.*\bto change\b.*\bto destroy\b/;

/**
 * Picks the counts line out of the text of `sbx env plan`, for a short view of the plan. Returns
 * `null` when the output has none; the text itself is never interpreted beyond that.
 */
export function planSummary(output: string): string | null {
  const line = output
    .split(/\r?\n/)
    .map((text) => text.trim())
    .findLast((text) => SUMMARY.test(text));
  return line ?? null;
}
