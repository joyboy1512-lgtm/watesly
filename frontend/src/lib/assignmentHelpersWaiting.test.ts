import { describe, expect, it } from "vitest";
import {
  buildWaitingAssignmentInboxHref,
  waitingAssignmentScopeLabel
} from "./assignmentHelpers";

describe("waiting assignment inbox helpers", () => {
  it("builds inbox href matching waiting-summary filters for all branches", () => {
    const href = buildWaitingAssignmentInboxHref(null);
    expect(href).toBe("/inbox?filter=all&inbox_scope=unassigned&open_only=1");
  });

  it("includes organization_id when a branch is selected", () => {
    const href = buildWaitingAssignmentInboxHref("org-123");
    expect(href).toContain("organization_id=org-123");
    expect(href).toContain("inbox_scope=unassigned");
    expect(href).toContain("open_only=1");
    expect(href).toContain("filter=all");
  });

  it("labels scope for all branches and a named branch", () => {
    expect(waitingAssignmentScopeLabel("")).toBe("بانتظار التعيين في كل الفروع");
    expect(waitingAssignmentScopeLabel("1", "حولي")).toBe("بانتظار التعيين في فرع حولي");
  });
});
