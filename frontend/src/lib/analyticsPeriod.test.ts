import { describe, expect, it } from "vitest";
import { analyticsPeriodValue, applyAnalyticsPeriod, customSpanDays } from "./analyticsPeriod";

describe("analytics period", () => {
  it("keeps the rolling list and shows custom when dates are present", () => {
    expect(analyticsPeriodValue(30, "", "", null)).toBe("30");
    expect(analyticsPeriodValue(7, "", "", null)).toBe("7");
    expect(analyticsPeriodValue(90, "", "", null)).toBe("90");
    expect(analyticsPeriodValue(30, "2026-11-01", "2026-11-20", null)).toBe("custom");
    expect(analyticsPeriodValue(30, "", "", "custom")).toBe("custom");
  });

  it("fills the custom range and then returns to 30 days", () => {
    const start = new URLSearchParams("tab=overview");
    const custom = applyAnalyticsPeriod(start, "custom", { from: "2026-11-10", to: "2026-12-09" });
    expect(custom.get("period")).toBe("custom");
    expect(custom.get("from")).toBe("2026-11-10");
    expect(custom.get("to")).toBe("2026-12-09");
    expect(customSpanDays("2026-11-10", "2026-12-09")).toBe(30);

    const narrowed = new URLSearchParams(custom);
    narrowed.set("from", "2026-12-01");
    narrowed.set("to", "2026-12-05");
    expect(customSpanDays(narrowed.get("from") ?? "", narrowed.get("to") ?? "")).toBe(5);

    const back = applyAnalyticsPeriod(narrowed, "30", { from: "2026-11-10", to: "2026-12-09" });
    expect(back.get("period")).toBeNull();
    expect(back.get("from")).toBeNull();
    expect(back.get("to")).toBeNull();
    expect(back.get("days")).toBeNull();
    expect(analyticsPeriodValue(30, back.get("from") ?? "", back.get("to") ?? "", back.get("period"))).toBe("30");
  });

  it("does not apply an inverted custom range", () => {
    expect(customSpanDays("2026-12-09", "2026-12-01")).toBeNull();
  });
});
