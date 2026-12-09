import type { Automation, AutomationEdge, AutomationNode } from "../types/automation";

export type FlowStep = {
  node: AutomationNode;
  via: string | null;
  yes: FlowStep[];
  no: FlowStep[];
  other: { via: string; step: FlowStep }[];
  next: FlowStep | null;
};

function edgeLabel(edge: AutomationEdge) {
  return (edge.label || edge.source_handle || "next").toLowerCase();
}

function indexEdges(edges: AutomationEdge[]) {
  const outgoing = new Map<string, AutomationEdge[]>();
  for (const edge of edges) {
    const list = outgoing.get(edge.source) ?? [];
    list.push(edge);
    outgoing.set(edge.source, list);
  }
  return outgoing;
}

/** Node ids in the same breadth-first order the runner queues outgoing edges. */
export function executionOrder(nodes: AutomationNode[], edges: AutomationEdge[]) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const outgoing = indexEdges(edges);
  const trigger = nodes.find((node) => node.type === "trigger") ?? nodes[0];
  if (!trigger) return [];
  const seen = new Set<string>();
  const order: string[] = [];
  const queue = [trigger.id];
  while (queue.length) {
    const id = queue.shift();
    if (!id || seen.has(id) || !byId.has(id)) continue;
    seen.add(id);
    order.push(id);
    for (const edge of outgoing.get(id) ?? []) {
      if (!seen.has(edge.target)) queue.push(edge.target);
    }
  }
  return order;
}

export function buildFlow(nodes: AutomationNode[], edges: AutomationEdge[]) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const outgoing = indexEdges(edges);
  const seen = new Set<string>();

  function walk(id: string, via: string | null, stack: Set<string>): FlowStep | null {
    const node = byId.get(id);
    if (!node || stack.has(id)) return null;
    seen.add(id);
    const nextStack = new Set(stack);
    nextStack.add(id);
    const outs = outgoing.get(id) ?? [];
    const step: FlowStep = { node, via, yes: [], no: [], other: [], next: null };
    const branching = node.type === "condition" || node.type === "business_hours";
    if (branching || outs.length > 1) {
      for (const edge of outs) {
        const label = edgeLabel(edge);
        const child = walk(edge.target, label, nextStack);
        if (!child) continue;
        if (branching && label === "true") step.yes.push(child);
        else if (branching && label === "false") step.no.push(child);
        else step.other.push({ via: label, step: child });
      }
      return step;
    }
    if (outs.length === 1) {
      const edge = outs[0];
      step.next = walk(edge.target, edgeLabel(edge), nextStack);
    }
    return step;
  }

  const trigger = nodes.find((node) => node.type === "trigger") ?? nodes[0];
  const root = trigger ? walk(trigger.id, null, new Set()) : null;
  return {
    root,
    unreachable: nodes.filter((node) => !seen.has(node.id))
  };
}

export type RuleFacts = {
  trigger: string;
  keywords: string[];
  tagId: string;
  buttonId: string;
  stage: string;
  labels: string[];
  more: number;
  unreachable: number;
};

const SUMMARY_STEPS = 4;

export function ruleFacts(rule: Pick<Automation, "trigger_type" | "trigger_config" | "graph">): RuleFacts {
  const config = rule.trigger_config ?? {};
  const keywords = Array.isArray(config.keywords) ? config.keywords.map((item) => String(item)).filter(Boolean) : [];
  const nodes = rule.graph?.nodes ?? [];
  const edges = rule.graph?.edges ?? [];
  const order = executionOrder(nodes, edges);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const labels = order
    .map((id) => byId.get(id))
    .filter((node): node is AutomationNode => Boolean(node && node.type !== "trigger"))
    .map((node) => String(node.data.label || node.type));
  return {
    trigger: rule.trigger_type,
    keywords,
    tagId: String(config.tag_id ?? ""),
    buttonId: String(config.button_id ?? ""),
    stage: String(config.lifecycle_stage ?? config.stage ?? ""),
    labels: labels.slice(0, SUMMARY_STEPS),
    more: Math.max(0, labels.length - SUMMARY_STEPS),
    unreachable: nodes.length - order.length
  };
}

export function nodeFacts(node: AutomationNode) {
  const data = node.data ?? {};
  const text = (key: string) => {
    const value = data[key];
    return value == null ? "" : String(value);
  };
  const facts: { key: string; value: string }[] = [];
  const push = (key: string, value: string) => {
    if (value.trim()) facts.push({ key, value: value.trim() });
  };
  if (node.type === "condition") {
    push("field", text("field"));
    push("operator", text("operator"));
    push("value", text("value"));
  }
  if (node.type === "send_text" || node.type === "collect_input") push("text", text(node.type === "collect_input" ? "prompt_text" : "text"));
  if (node.type === "collect_input") push("fieldKey", text("field_key"));
  if (node.type === "delay") {
    push("seconds", text("seconds"));
    push("minutes", text("minutes"));
  }
  if (node.type === "send_media") push("media", text("media_type"));
  if (node.type === "set_status") push("status", text("status"));
  if (node.type === "set_lifecycle" || node.type === "create_deal") push("stage", text("lifecycle_stage") || text("stage"));
  if (node.type === "create_deal") push("title", text("title"));
  if (node.type === "ai_reply") push("mode", text("mode"));
  if (node.type === "http_request") {
    push("method", text("method"));
    push("url", text("url"));
  }
  if (node.type === "webhook") push("url", text("url"));
  return facts;
}
