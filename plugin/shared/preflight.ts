import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const baseRefSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("branch"), name: z.string() }),
  z.object({ type: z.literal("change-request"), number: z.number() }),
]);

export type BaseRef = z.infer<typeof baseRefSchema>;

export const targetSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("existing"),
    branch: z.string(),
    /**
     * Set when the base is a remote branch `<remote>/<branch>` and the local branch exists.
     * `ref` is the full remote ref; `ahead` and `behind` are never both above zero.
     */
    remote: z.object({ ref: z.string(), ahead: z.number(), behind: z.number() }).nullable(),
  }),
  z.object({ kind: z.literal("new"), branch: z.string(), startPoint: z.string() }),
]);

export type Target = z.infer<typeof targetSchema>;

export const blockReasonSchema = z.enum([
  "not-a-repository",
  "not-main-checkout",
  "dirty",
  "change-request-unsupported",
  "base-not-found",
  "invalid-branch-name",
  "branch-exists",
  "checked-out-elsewhere",
  "diverged-from-remote",
  "no-sbxenv",
  "git-failed",
]);

export type BlockReason = z.infer<typeof blockReasonSchema>;

export const warningReasonSchema = z.enum([
  "no-paseo-kit",
  "workspace-on-checkout",
  "workspaces-unknown",
]);

export type WarningReason = z.infer<typeof warningReasonSchema>;

/** A problem that does not stop the creation, but that the user should know about. */
export const warningSchema = z.object({ reason: warningReasonSchema, message: z.string() });

export type PreflightWarning = z.infer<typeof warningSchema>;

export const preflightRpc = defineRpc({
  name: "repo.preflight",
  input: z.object({
    projectId: z.string(),
    rootPath: z.string(),
    baseRef: baseRefSchema,
    branch: z.string().nullable(),
  }),
  output: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("ready"),
      mainCheckout: z.string(),
      /** `null` means detached HEAD. */
      currentBranch: z.string().nullable(),
      target: targetSchema,
      targetCommit: z.string(),
      warnings: z.array(warningSchema),
      /**
       * Identifies the state above. `sandbox.checkout` takes it back and only proceeds while a
       * fresh preflight still yields the same value.
       */
      fingerprint: z.string(),
    }),
    z.object({
      status: z.literal("blocked"),
      reason: blockReasonSchema,
      message: z.string(),
    }),
  ]),
});
