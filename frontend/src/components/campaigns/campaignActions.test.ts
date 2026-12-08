import { describe, expect, it } from "vitest";
import { availableActions } from "./campaignActions";

const metrics = { failed: 0 } as never;
const row = (status: string, extra: Record<string, unknown> = {}) => ({ status, archived_at: null, metrics, ...extra }) as never;
const viewer = { canCreate: false, canApprove: false };
const creator = { canCreate: true, canApprove: false };
const manager = { canCreate: true, canApprove: true };

describe("campaign row actions", () => {
  it("gives view-only users read actions only", () => {
    expect(availableActions(row("running"), viewer)).toEqual(["details", "report", "preview", "exportRecipients"]);
  });

  it("requires approve permission to cancel or approve a draft", () => {
    expect(availableActions(row("running"), creator)).not.toContain("cancel");
    expect(availableActions(row("running"), manager)).toContain("cancel");
    expect(availableActions(row("draft"), creator)).not.toContain("startDraft");
    expect(availableActions(row("draft"), manager)).toEqual(expect.arrayContaining(["startDraft", "deleteDraft", "duplicate"]));
  });

  it("matches the statuses the existing endpoints accept", () => {
    expect(availableActions(row("paused"), manager)).toEqual(expect.arrayContaining(["resume", "archive"]));
    expect(availableActions(row("running"), manager)).not.toContain("archive");
    expect(availableActions(row("completed", { archived_at: "2026-01-01" }), manager)).toContain("unarchive");
    expect(availableActions(row("completed", { archived_at: "2026-01-01" }), manager)).not.toContain("archive");
    expect(availableActions(row("completed_with_errors", { metrics: { failed: 3 } }), creator)).toContain("retryFailed");
    expect(availableActions(row("cancelled", { metrics: { failed: 3 } }), creator)).not.toContain("retryFailed");
  });
});
