import { inheritedDialogue } from "./library";
import { studioRoles, studioWorkers, type DialogueTurn, type StudioRole, type StudioTask } from "@socrates/core";
import { z } from "zod";
import type { Task, Tasks } from "./tasks";

const name = z.string().trim().min(1).max(250);
export const bindingSchema = z
  .object({
    runtime: z.enum(["native_ai_sdk", "codex", "antigravity"]),
    model: name,
    effort: name.optional(),
    agentId: name.optional(),
    subscriptionOnly: z.boolean().optional(),
  })
  .strict();
export const poolSchema = z
  .array(z.enum(studioWorkers))
  .min(1)
  .max(4)
  .refine((pool) => new Set(pool).size === pool.length);

export const messageSchema = z
  .object({
    request: z.uuid(),
    confirm: z.literal(true),
    workspaceTools: z.literal("ask").optional(),
    mode: z.enum(["direct", "orchestrator", "swarm"]),
    expected: z.partialRecord(z.enum(studioRoles), bindingSchema),
    goal: z.string().trim().min(1).max(16000),
    pool: poolSchema.default(["lookdev", "technical_artist"]),
    concurrency: z.int().min(1).max(4).default(3),
    budget: z.int().min(1).max(80).default(32),
    refs: z.array(name).max(6).default([]),
    documents: z
      .array(z.object({ name, text: z.string().min(1).max(16000) }).strict())
      .max(3)
      .default([]),
  })
  .strict();

export function checkParticipants(expected: z.infer<typeof messageSchema>["expected"], roles: StudioTask["roles"]) {
  for (const role of Object.keys(roles) as StudioRole[]) {
    const actor = roles[role]!;
    const chosen = expected[role];
    if (
      !chosen ||
      chosen.runtime !== actor.runtime ||
      chosen.model !== actor.model ||
      chosen.agentId !== actor.agentId ||
      chosen.effort !== actor.effort ||
      !!chosen.subscriptionOnly !== !!actor.subscriptionOnly
    )
      throw Error("studio_binding_changed");
  }
}

// Include only successful public turns in this session. No private messages, partial
// replies, previous attachments or cross-session vendor history are forwarded.
export function recentDialogue(history: StudioTask[], inherited: DialogueTurn[] = []) {
  const context: { user: string; assistant: string }[] = [];
  let remaining = 24000;
  const append = (question: string, reply: string) => {
    if (context.length >= 12 || (context.length && question.length + reply.length > remaining)) return false;
    const user = question.slice(0, remaining);
    const assistant = reply.slice(0, remaining - user.length);
    context.unshift({ user, assistant });
    remaining -= user.length + assistant.length;
    return remaining > 0;
  };
  for (const past of history) {
    if (past.base !== null || past.toolSteps?.length || past.status !== "ready" || !past.review) continue;
    if (!append(past.goal, past.review)) return context;
  }
  for (let i = inherited.length - 1; i >= 0; i--) {
    const turn = inherited[i]!;
    if (turn.context && !append(turn.user, turn.assistant)) break;
  }
  return context;
}

const reply = z.string().trim().min(1).max(128000);
const dispatch = z
  .object({
    plan: z.string().trim().min(1).max(4000),
    lines: z
      .array(z.object({ role: z.enum(studioWorkers), assignment: z.string().trim().min(1).max(3000) }).strict())
      .min(1)
      .max(4),
  })
  .strict();

export async function converse(host: Tasks, t: Task, signal: AbortSignal) {
  if (t.base !== null) throw Error("studio_phase_invalid");
  const lead = t.mode === "swarm" ? "coordinator" : "orchestrator";
  const context = {
    goal: t.goal,
    history: recentDialogue(host.history(t.session), inheritedDialogue(host.store, t.session)),
    documents: t.documents,
  };
  if (t.phase === "brief") {
    if (t.mode === "swarm") {
      const r = dispatch.parse(
        await host.invoke(
          t,
          lead,
          {
            ...context,
            stage: "delegate",
            pool: t.pool,
            rules:
              "Break the request into independent contributions. Use only roles in the pool, at most once each. " +
              (t.workspaceTools
                ? "Workers may request workspace tools with separate user approval. Assign file edits to one worker only."
                : "Do not delegate any local actions."),
            schema: {
              plan: "brief plan",
              lines: [{ role: "role from pool", assignment: "specific analysis or writing task" }],
            },
          },
          t.refs,
          signal,
        ),
      );
      const roles = r.lines.map((l) => l.role);
      if (new Set(roles).size !== roles.length || roles.some((role) => !t.pool?.includes(role)))
        throw Error("studio_invalid_dispatch");
      t.plan = r.plan;
      t.lines = r.lines.map((l) => ({ ...l, state: "assigned", cycle: 0 }));
      t.phase = "workers";
    } else {
      t.plan = reply.parse(
        await host.invoke(
          t,
          lead,
          {
            ...context,
            stage: "brief",
            instruction:
              "Write a concise assignment for the executor including constraints and any necessary visual observations.",
          },
          t.refs,
          signal,
        ),
      );
      t.phase = "execute";
    }
    host.save(t, {
      author: lead,
      kind: "plan",
      recipients: t.mode === "swarm" ? ["user"] : ["executor", "user"],
      text: t.plan,
    });
  }
  if (t.phase === "workers") {
    await host.team.contributions(t, context, signal);
    signal.throwIfAborted();
    if (!t.lines?.some((l) => l.state === "verified")) throw Error("studio_no_contributions");
    t.phase = "answer";
    host.save(t);
  }
  if (t.phase === "execute") {
    t.instruction = reply.parse(
      await host.invoke(
        t,
        "executor",
        {
          ...context,
          stage: "execute",
          plan: t.plan,
          instruction:
            "Produce the requested analysis, text or code for review. Distinguish suggestions from verified work.",
        },
        [],
        signal,
      ),
    );
    t.phase = "answer";
    host.save(t, { author: "executor", recipients: [lead], kind: "handoff", text: t.instruction });
  }
  if (t.phase !== "answer") throw Error("studio_phase_invalid");
  const answer = await host.invoke(
    t,
    lead,
    {
      ...context,
      stage: "answer",
      plan: t.plan,
      result: t.instruction,
      contributions: t.lines?.filter((line) => line.state === "verified"),
      instruction:
        t.mode === "direct"
          ? "Answer the latest message."
          : "Review the supplied work and respond to the user with the result and any limitations.",
    },
    t.refs,
    signal,
    (text) => host.preview(t, text),
  );
  signal.throwIfAborted();
  t.review = reply.parse(answer);
  t.status = "ready";
  host.save(t, { author: lead, kind: "answer", recipients: ["user"], text: t.review });
}
