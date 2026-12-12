// Isolated protocol peer, never uses a vendor executable or network.
import { createInterface } from "node:readline";
import { appendFileSync } from "node:fs";
const [, , kind, behavior, trace] = process.argv;
const send = (value) => console.log(JSON.stringify({ jsonrpc: "2.0", ...value }));
const thread = "controlled-" + kind;
const model = "test-model";
const inputs = createInterface({ input: process.stdin });
for await (const line of inputs) {
  const { method, id } = JSON.parse(line);
  if (trace) appendFileSync(trace, line + "\n");
  const ok = (result) => send({ id, result });
  if (!method) continue;
  if (method === "initialize")
    ok({
      userAgent: "test/1",
      protocolVersion: 1,
      agentCapabilities: { loadSession: behavior !== "stateless", promptCapabilities: { image: true } },
    });
  if (method === "account/read") ok({ account: { type: "chatgpt", planType: "plus" } });
  if (method === "account/rateLimits/read") {
    const now = Math.floor(Date.now() / 1000);
    ok({
      accountId: "fixture-only",
      rateLimits: {
        primary: { usedPercent: 26, windowDurationMins: 300, resetsAt: now + 5400 },
        secondary: { usedPercent: 42, windowDurationMins: 10080, resetsAt: now + 345600 },
      },
    });
  }
  if (method === "model/list")
    ok({ data: [{ model, supportedReasoningEfforts: [{ reasoningEffort: "low" }], inputModalities: ["image"] }] });
  if (method === "session/new" || method === "session/load")
    ok({ sessionId: thread, models: { availableModels: [{ modelId: model, name: model }] } });
  if (method === "session/set_model") ok({});
  if (method === "thread/start" || method === "thread/resume") ok({ thread: { id: thread } });
  if (method === "turn/interrupt") ok({});
  if (method !== "turn/start" && method !== "session/prompt") continue;
  if (behavior === "exit") process.exit(4);
  if (behavior === "deny") {
    send({
      method: kind === "codex" ? "item/commandExecution/requestApproval" : "session/request_permission",
      params: {},
      id: 811,
    });
    continue;
  }
  if (behavior === "quota") {
    send({ id, error: { code: 429, message: "quota exceeded" } });
    continue;
  }
  if (method === "turn/start") ok({ turn: { id: "turn" } });
  if (behavior === "wait") continue;
  let text = "controlled";
  if (behavior === "studio" || behavior === "stateless") {
    const { params } = JSON.parse(line);
    const parts = params.input ?? params.prompt;
    const spec = JSON.parse(parts[0].text.split("\n").at(-1));
    const lights = (spec.pairs ?? []).slice(0, 2).map((p) => p.light);
    const factor = (spec.goal ?? "").includes("dim") ? 0.48 : 1.85;
    // Conversation tests use these independent JSON-RPC processes without contacting providers.
    if (spec.stage === "answer") {
      text = [
        "Controlled reply · " + kind,
        spec.goal,
        ...spec.history.map((turn) => turn.user),
        spec.result,
        ...(spec.contributions ?? []).map((line) => line.evidence),
        ...(spec.documents ?? []).map((doc) => doc.name),
      ]
        .filter(Boolean)
        .join("\n\n");
    }
    if (spec.stage === "brief") text = "Plan for " + spec.goal;
    if (spec.stage === "execute") text = "Executor reviewed " + spec.plan;
    if (spec.stage === "delegate")
      text = JSON.stringify({
        plan: "Independent checks",
        lines: spec.pool.map((role) => ({ role, assignment: "Review " + role })),
      });
    if (spec.stage === "contribute") {
      await new Promise((resolve) => setTimeout(resolve, 180));
      text = spec.role + " report";
    }
    if (spec.stage === "check") text = JSON.stringify({ accept: true, feedback: "Contribution received" });
    if (
      spec.toolResults &&
      ((spec.stage === "answer" && !spec.contributions && !spec.result) ||
        spec.stage === "execute" ||
        spec.stage === "contribute")
    ) {
      text = spec.toolResults.length
        ? "Read by " + (spec.role ?? spec.stage) + " · " + spec.toolResults[0].result.text
        : JSON.stringify({ socratesTool: { tool: "read", path: "brief.md" } });
    }
    if (spec.stage === "plan" && parts.length >= 2)
      text = JSON.stringify({ plan: "Adjust the closest two pairs, retaining framing.", allowed: lights });
    if (spec.stage === "direct") text = JSON.stringify({ reply: "Private response" });
    if (spec.stage === "dispatch")
      text = JSON.stringify({
        plan: "Two independent checks",
        allowed: lights,
        lines: [
          { role: "lookdev", assignment: "Lighting" },
          { role: "technical_artist", assignment: "Tools" },
        ],
      });
    if (spec.stage === "work") {
      await new Promise((resolve) => setTimeout(resolve, 220));
      text = JSON.stringify({
        evidence: spec.line,
        edits: spec.role === "lookdev" ? lights.map((light) => ({ light, factor })) : [],
      });
    }
    if (spec.stage === "verify")
      text = JSON.stringify({
        accept: spec.role !== "lookdev" || spec.cycle > 0,
        feedback: "Check the matching shades",
      });
    if (spec.stage === "proposal") text = JSON.stringify({ edits: lights.map((light) => ({ light, factor })) });
    if (spec.stage === "review" && parts.length >= 3)
      text = JSON.stringify({
        decision: "ask",
        review: "Controlled transport received both frames. Human visual review required.",
      });
  }
  if (kind === "codex") {
    send({ method: "item/agentMessage/delta", params: { threadId: thread, turnId: "turn", delta: text } });
    send({ method: "turn/completed", params: { threadId: thread, turn: { id: "turn", status: "completed" } } });
  } else {
    send({
      method: "session/update",
      params: { sessionId: thread, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } },
    });
    ok({ stopReason: "end_turn" });
  }
}
