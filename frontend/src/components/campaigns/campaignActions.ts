export type CampaignActionId =
  | "details"
  | "report"
  | "preview"
  | "duplicate"
  | "startDraft"
  | "pause"
  | "resume"
  | "cancel"
  | "retryFailed"
  | "followUp"
  | "archive"
  | "unarchive"
  | "deleteDraft"
  | "exportRecipients";

const ARCHIVABLE = new Set(["completed", "completed_with_errors", "failed", "cancelled", "paused"]);

export type CampaignPermissions = { canCreate: boolean; canApprove: boolean };

/** Actions the backend already supports for this status + permission set. */
export function availableActions(row: { status: string; archived_at: string | null; metrics: { failed: number } }, perms: CampaignPermissions): CampaignActionId[] {
  const actions: CampaignActionId[] = ["details", "report", "preview"];
  if (perms.canCreate) actions.push("duplicate");
  if (row.status === "draft" && perms.canCreate && perms.canApprove && !row.archived_at) actions.push("startDraft");
  if (["running", "scheduled"].includes(row.status) && perms.canCreate) actions.push("pause");
  if (row.status === "paused" && perms.canCreate) actions.push("resume");
  if (["draft", "scheduled", "running", "paused"].includes(row.status) && perms.canApprove) actions.push("cancel");
  if (["completed_with_errors", "failed", "completed", "paused"].includes(row.status) && row.metrics.failed > 0 && perms.canCreate)
    actions.push("retryFailed");
  if (["completed", "completed_with_errors", "failed"].includes(row.status) && perms.canCreate && !row.archived_at) actions.push("followUp");
  if (ARCHIVABLE.has(row.status) && !row.archived_at && perms.canCreate) actions.push("archive");
  if (row.archived_at && perms.canCreate) actions.push("unarchive");
  if (row.status === "draft" && perms.canCreate) actions.push("deleteDraft");
  actions.push("exportRecipients");
  return actions;
}
