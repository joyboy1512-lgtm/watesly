import { describe, expect, it } from "vitest";
import { DEFAULT_FILTERS, filterParams, resolveDateRange, serializeParams } from "./campaignAnalytics";

describe("campaign analytics filters", () => {
  it("omits the status filter for tab counts but keeps every other filter", () => {
    const filters = { ...DEFAULT_FILTERS, datePreset: "all" as const, statuses: ["running"], search: " promo ", templateIds: ["t1"] };
    expect(filterParams(filters)).toMatchObject({ status: ["running"], search: "promo", template_id: ["t1"], archive: "active" });
    const tabs = filterParams(filters, undefined, { includeStatus: false });
    expect(tabs.status).toBeUndefined();
    expect(tabs).toMatchObject({ search: "promo", template_id: ["t1"] });
  });

  it("repeats array params the way FastAPI expects", () => {
    expect(serializeParams({ status: ["running", "paused"], page: 2, search: "" })).toBe("status=running&status=paused&page=2");
  });

  it("resolves presets in the workspace timezone", () => {
    const range = resolveDateRange({ ...DEFAULT_FILTERS, datePreset: "last7" }, "Asia/Kuwait");
    expect(range.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const days = (Date.parse(range.to!) - Date.parse(range.from!)) / 86_400_000;
    expect(days).toBe(6);
    expect(resolveDateRange({ ...DEFAULT_FILTERS, datePreset: "all" })).toEqual({ from: null, to: null });
    expect(resolveDateRange({ ...DEFAULT_FILTERS, datePreset: "custom", dateFrom: "2026-01-01", dateTo: "" })).toEqual({ from: "2026-01-01", to: null });
  });
});
