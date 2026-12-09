import { describe, expect, it } from "vitest";
import { AUTOMATION_TEMPLATES } from "./automationTemplates";
import { buildFlow, executionOrder, ruleFacts } from "./automationFlow";
import type { AutomationEdge, AutomationNode } from "../types/automation";

function graph(id: string) {
  const template = AUTOMATION_TEMPLATES.find((item) => item.id === id);
  if (!template) throw new Error(id);
  return template;
}

describe("automation flow", () => {
  it("keeps a linear template in edge order", () => {
    const item = graph("welcome");
    expect(executionOrder(item.graph.nodes, item.graph.edges)).toEqual(["trigger-1", "send-1"]);
    const flow = buildFlow(item.graph.nodes, item.graph.edges);
    expect(flow.root?.node.id).toBe("trigger-1");
    expect(flow.root?.next?.node.id).toBe("send-1");
    expect(flow.unreachable).toEqual([]);
  });

  it("keeps both condition branches in stored edge order", () => {
    const item = graph("keyword-sales");
    expect(executionOrder(item.graph.nodes, item.graph.edges)).toEqual(["trigger-1", "cond-1", "send-1", "stop-1"]);
    const flow = buildFlow(item.graph.nodes, item.graph.edges);
    const condition = flow.root?.next;
    expect(condition?.node.type).toBe("condition");
    expect(condition?.yes.map((step) => step.node.id)).toEqual(["send-1"]);
    expect(condition?.no.map((step) => step.node.id)).toEqual(["stop-1"]);
  });

  it("describes a rule from its trigger and steps without inventing a last run", () => {
    const item = graph("keyword-sales");
    const facts = ruleFacts({
      trigger_type: item.trigger_type,
      trigger_config: item.trigger_config,
      graph: item.graph
    });
    expect(facts.trigger).toBe("message_received");
    expect(facts.keywords).toEqual(["سعر", "طلب", "price"]);
    expect(facts.labels).toEqual(["هل يسأل عن السعر؟", "رد المبيعات", "لا شيء"]);
    expect(facts.more).toBe(0);
  });

  it("lists a node that no edge can reach", () => {
    const nodes: AutomationNode[] = [
      { id: "trigger-1", type: "trigger", position: { x: 0, y: 0 }, data: { label: "بدء" } },
      { id: "orphan", type: "send_text", position: { x: 0, y: 0 }, data: { label: "غير موصول" } }
    ];
    const edges: AutomationEdge[] = [];
    expect(executionOrder(nodes, edges)).toEqual(["trigger-1"]);
    expect(buildFlow(nodes, edges).unreachable.map((node) => node.id)).toEqual(["orphan"]);
  });

  it("stops on a cycle", () => {
    const nodes: AutomationNode[] = [
      { id: "a", type: "trigger", position: { x: 0, y: 0 }, data: { label: "a" } },
      { id: "b", type: "send_text", position: { x: 0, y: 0 }, data: { label: "b" } }
    ];
    const edges: AutomationEdge[] = [
      { id: "1", source: "a", target: "b", label: "next" },
      { id: "2", source: "b", target: "a", label: "next" }
    ];
    expect(executionOrder(nodes, edges)).toEqual(["a", "b"]);
    expect(buildFlow(nodes, edges).root?.next?.next).toBeNull();
  });
});
