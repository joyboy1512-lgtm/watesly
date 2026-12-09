import { describe, expect, it } from "vitest";
import {
  buildAdvisor,
  buildDocumentedInsights,
  forecastVolume,
  funnelConversions,
  honestPercent,
  periodChanges,
  rankCampaigns,
  shiftHeatmap,
  zoneOffsetHours
} from "./analyticsEngine";

describe("honest comparison", () => {
  it("does not turn a missing baseline into 100%", () => {
    expect(honestPercent(10_000, 0)).toBeNull();
    expect(honestPercent(0, 0)).toBe(0);
    expect(honestPercent(90, 100)).toBe(-10);
  });

  it("marks a first-time value as new rather than a rise", () => {
    const [row] = periodChanges({ new_contacts: 10000 }, { new_contacts: 0 }, ["new_contacts"]);
    expect(row.direction).toBe("new");
    expect(row.change).toBeNull();
  });
});

describe("heatmap and forecast", () => {
  it("shifts UTC hours into Kuwait time", () => {
    const matrix = Array.from({ length: 7 }, () => Array(24).fill(0));
    matrix[0][22] = 5;
    const shifted = shiftHeatmap(matrix, 3);
    expect(shifted[1][1]).toBe(5);
    expect(shifted[0][22]).toBe(0);
    expect(zoneOffsetHours("Asia/Kuwait", new Date("2026-06-01T00:00:00Z"))).toBe(3);
  });

  it("withholds a forecast that does not fit", () => {
    expect(forecastVolume([1, 2, 1]).enough).toBe(false);
    const flat = forecastVolume(Array(20).fill(100));
    expect(flat.reliable).toBe(true);
    expect(flat.direction).toBe("flat");
    const noisy = forecastVolume([5, 80, 2, 90, 1, 70, 4, 60, 3, 100, 2, 40, 8, 77, 1, 55]);
    expect(noisy.reliable).toBe(false);
  });
});

describe("campaign ranking", () => {
  it("ignores tiny campaigns with a perfect read rate", () => {
    const { strongest, excluded } = rankCampaigns([
      { id: "small", name: "Tiny", sent: 3, readRate: 100, failRate: 0, failed: 0 },
      { id: "big", name: "Weekly", sent: 140, readRate: 78, failRate: 4, failed: 6 }
    ]);
    expect(strongest.map((item) => item.id)).toEqual(["big"]);
    expect(excluded).toBe(1);
  });

  it("computes where a funnel stops", () => {
    const steps = funnelConversions([
      { stage: "contacts", count: 100 },
      { stage: "conversation", count: 0 }
    ]);
    expect(steps[1].rateFromPrevious).toBe(0);
  });
});

describe("advisor", () => {
  it("explains silence and new contacts without a fake percentage", () => {
    const findings = buildAdvisor({
      overview: {
        current: { messages_inbound: 0, messages_outbound: 30000, new_contacts: 10000 },
        previous: { messages_inbound: 0, messages_outbound: 34000, new_contacts: 0 },
        waitingNow: 0,
        slaBreaches: 0
      },
      campaign: { sent: 28000, failed: 2800, deliveryRate: 95.9 },
      funnelContacts: 10000,
      funnelConversation: 0,
      revenue: { openDeals: 0, won: 0 },
      aiDecisions: 0,
      outboundShare: 100,
      peakHours: [11, 14, 18]
    });
    const ids = findings.map((item) => item.id);
    expect(ids).toContain("inbound");
    expect(ids).toContain("contacts-new");
    expect(ids).not.toContain("outbound-down");
    expect(findings.find((item) => item.id === "contacts-new")?.params).not.toHaveProperty("change");
    expect(ids).toContain("failures");
    expect(ids).not.toContain("delivery");
  });

  it("puts an unanswered queue ahead of background notes", () => {
    const findings = buildAdvisor({
      overview: { current: {}, previous: {}, waitingNow: 4, slaBreaches: 1 },
      aiDecisions: 0
    });
    expect(findings[0].id).toBe("waiting");
    expect(findings[1].id).toBe("sla");
  });
});

describe("documented insights", () => {
  it("ranks a measured change ahead of a live snapshot and keeps only three", () => {
    const ranked = buildDocumentedInsights({
      changes: periodChanges(
        { messages_outbound: 140, messages_inbound: 20, conversations: 10, new_contacts: 0 },
        { messages_outbound: 100, messages_inbound: 20, conversations: 10, new_contacts: 0 },
        ["messages_outbound", "messages_inbound", "conversations", "new_contacts"]
      ),
      slaBreaches: 4,
      waiting: 9,
      delivery: { sent: 80, failed: 20, rate: 70 },
      weakestRead: { id: "c1", name: "Spring", sent: 200, readRate: 22 },
      sampleDays: 30
    });
    expect(ranked).toHaveLength(3);
    expect(ranked.map((item) => item.id)).toEqual(["messages_outbound", "weakRead", "delivery"]);
    expect(ranked.every((item) => item.quality === "measured")).toBe(true);
    expect(ranked.find((item) => item.id === "weakRead")?.factor).toBe(true);
  });

  it("does not turn a missing baseline or a missing reply into an insight", () => {
    const ranked = buildDocumentedInsights({
      changes: periodChanges({ messages_outbound: 12 }, { messages_outbound: 0 }, ["messages_outbound"]),
      slaBreaches: 0,
      waiting: 0,
      delivery: null,
      weakestRead: null,
      sampleDays: 2
    });
    expect(ranked).toEqual([]);
  });
});
