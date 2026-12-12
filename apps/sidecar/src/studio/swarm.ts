import { studioWorkers, type StudioRole, type WorkLine, type StudioWorker, type SceneVersion } from "@socrates/core";
import { z } from "zod";
import type { Task, Tasks } from "./tasks";
import { patch } from "./candidate";
import { interruptTools } from "./tool-loop";

const text = z.string().trim().min(1).max(3000);
const dispatch = z
  .object({
    plan: text,
    allowed: z.array(text).min(1).max(32),
    lines: z
      .array(z.object({ role: z.enum(studioWorkers), assignment: text }).strict())
      .min(1)
      .max(4),
  })
  .strict();
const result = z.object({ evidence: text, edits: z.union([patch, z.tuple([])]) }).strict();
const verified = z.object({ accept: z.boolean(), feedback: text }).strict();
export const directSchema = z
  .object({ request: z.uuid(), role: z.enum([...studioWorkers, "verifier"]), text, confirm: z.literal(true) })
  .strict();

export class Team {
  private live = new Map<string, { t: Task; abort: Map<StudioWorker, AbortController> }>();
  private chats = new Map<string, AbortController>();
  constructor(readonly host: Tasks) {}
  async plan(t: Task, v: SceneVersion, ctx: ReturnType<Tasks["context"]>, signal: AbortSignal) {
    const input = {
      ...ctx,
      stage: "dispatch",
      pool: t.pool,
      schema: {
        plan: "one art goal",
        allowed: ["exact light id"],
        lines: [{ role: "one role from pool", assignment: "specific independent task" }],
      },
      rules:
        "Include lookdev for lighting. Other roles check constraints or technical risks. One line per selected role. No delegation.",
    };
    const plan = dispatch.parse(await this.host.invoke(t, "coordinator", input, [v.image, ...t.refs], signal));
    const names = plan.lines.map((l) => l.role);
    if (
      !names.includes("lookdev") ||
      new Set(names).size !== names.length ||
      names.some((n) => !t.pool?.includes(n) || t.retired?.includes(n)) ||
      !plan.allowed.every((n) => ctx.pairs.some((p) => p.light === n))
    )
      throw Error("studio_invalid_dispatch");
    t.lines = plan.lines.map((line) => ({ ...line, cycle: 0, state: "assigned" }));
    t.allowed = plan.allowed;
    t.plan = plan.plan;
    t.phase = "workers";
    this.host.save(t, {
      kind: "plan",
      author: "coordinator",
      recipients: ["user"],
      text: t.plan,
      artifactRefs: [v.id],
    });
  }
  async workers(t: Task, v: SceneVersion, ctx: ReturnType<Tasks["context"]>, signal: AbortSignal) {
    const pairs = ctx.pairs.filter((p) => t.allowed?.includes(p.light));
    await this.runWorkers(t, ctx, signal, { v, pairs });
    signal.throwIfAborted();
    t.edits = patch.parse(t.lines!.filter((l) => l.state === "verified").flatMap((l) => l.edits ?? []));
    t.status = "approval";
    this.host.save(t, {
      author: "coordinator",
      kind: "approval",
      recipients: ["user"],
      text: JSON.stringify(t.edits),
    });
  }
  async contributions(t: Task, ctx: Record<string, unknown>, signal: AbortSignal) {
    if (t.base !== null) throw Error("studio_phase_invalid");
    await this.runWorkers(t, ctx, signal);
  }
  private async runWorkers(
    t: Task,
    ctx: Record<string, unknown>,
    signal: AbortSignal,
    scene?: { v: SceneVersion; pairs: ReturnType<Tasks["context"]>["pairs"] },
  ) {
    const live = { t, abort: new Map<StudioWorker, AbortController>() };
    this.live.set(t.id, live);
    const controller = new AbortController();
    const group = AbortSignal.any([controller.signal, signal]);
    const pairs = scene?.pairs;
    const work = async (line: WorkLine) => {
      const role = line.role;
      const id = [t.id, t.attempt, role, line.cycle].join("/");
      const local = new AbortController();
      live.abort.set(role, local);
      const combined = AbortSignal.any([group, local.signal]);
      try {
        const message = this.host.save(t, {
          kind: line.cycle ? "rework" : "assignment",
          author: line.cycle ? "verifier" : "coordinator",
          recipients: [role],
          text: line.feedback ?? line.assignment,
          workId: id,
          eventKey: id + "/assign",
          artifactRefs: scene ? [scene.v.id] : [],
        })!;
        this.host.receive(t, role, message.eventKey);
        line.state = "running";
        const output = await this.host.invoke(
          t,
          role,
          {
            ...ctx,
            pairs,
            stage: scene ? "work" : "contribute",
            role,
            line: line.assignment,
            plan: t.plan,
            feedback: line.feedback ?? t.instruction,
            schema: scene
              ? {
                  evidence: "findings and constraints",
                  edits: role === "lookdev" ? [{ light: "exact id", factor: "number" }] : [],
                }
              : undefined,
          },
          scene && t.roles[role]!.vision ? [scene.v.image] : [],
          combined,
        );
        combined.throwIfAborted();
        let handoff: string;
        if (scene) {
          const item = result.parse(output);
          if (
            (role === "lookdev") !== !!item.edits.length ||
            item.edits.some((e) => !scene.pairs.some((p) => e.light === p.light))
          )
            throw Error("studio_invalid_target");
          line.edits = item.edits;
          line.evidence = item.evidence;
          handoff = JSON.stringify(item);
        } else {
          line.evidence = z.string().trim().min(1).max(32000).parse(output);
          handoff = line.evidence;
        }
        line.state = "handoff";
        line.message = id + "/handoff";
        this.host.save(t, {
          kind: "handoff",
          author: role,
          recipients: ["verifier"],
          text: handoff,
          workId: id,
          replyTo: message.eventKey,
          eventKey: line.message,
          artifactRefs: scene ? [scene.v.id] : [],
        });
      } catch (e) {
        if (!local.signal.aborted) throw e;
      } finally {
        live.abort.delete(role);
      }
    };
    try {
      while (true) {
        const queue = t.lines!.filter((l) => ["assigned", "running", "returned"].includes(l.state));
        const lane = async () => {
          while (queue.length) {
            group.throwIfAborted();
            const next = queue.shift();
            if (next && next.state !== "retired") await work(next);
          }
        };
        await Promise.all(Array.from({ length: Math.min(queue.length, t.concurrency!) }, lane));
        for (const l of t.lines!) {
          if (l.state !== "handoff") continue;
          const message = l.message!;
          this.host.receive(t, "verifier", message);
          const verdict = verified.parse(
            await this.host.invoke(
              t,
              "verifier",
              {
                ...ctx,
                pairs,
                stage: scene ? "verify" : "check",
                role: l.role,
                cycle: l.cycle,
                assignment: l.assignment,
                evidence: l.evidence,
                edits: l.edits,
                schema: { accept: "boolean", feedback: "specific check" },
              },
              [],
              group,
            ),
          );
          if (t.retired?.includes(l.role)) continue;
          if (!verdict.accept && l.cycle >= 1) throw Error("studio_verification_failed");
          l.feedback = verdict.feedback;
          l.state = verdict.accept ? "verified" : "returned";
          this.host.save(t, {
            kind: verdict.accept ? "pass" : "return",
            author: "verifier",
            recipients: [verdict.accept ? "coordinator" : l.role],
            text: l.feedback,
            workId: message.split("/handoff")[0],
            eventKey: message + "/decision",
            replyTo: message,
          });
          if (!verdict.accept) l.cycle++;
        }
        if (!t.lines!.some((l) => l.state === "returned")) break;
      }
    } finally {
      controller.abort();
      if (this.live.get(t.id) === live) this.live.delete(t.id);
    }
  }
  stop(t: Task, role: StudioWorker) {
    const live = this.live.get(t.id);
    if (!live || live.t.epoch !== t.epoch) throw Error("studio_member_idle");
    const line = live.t.lines?.find((l) => l.role === role);
    if (!line || ["retired", "verified"].includes(line.state)) throw Error("studio_member_idle");
    this.host.save(live.t, {
      kind: "transfer",
      author: "host",
      recipients: ["coordinator"],
      text: line.assignment,
      workId: role,
    });
    live.abort.get(role)?.abort();
    this.chats.get(t.id + "/" + role)?.abort();
    interruptTools({ ...live.t, toolSteps: live.t.toolSteps?.filter((step) => step.role === role) });
    line.state = "retired";
    (live.t.retired ??= []).push(role);
    this.host.save(live.t, { kind: "retired", author: "host", recipients: [role], text: line.assignment });
  }
  cancel(id: string) {
    for (const [key, c] of this.chats) if (key.startsWith(id + "/")) c.abort();
  }
  async direct(t: Task, input: z.infer<typeof directSchema>) {
    const { request, role, text } = input;
    const snapshot = this.host.get<Task>(t.session, t.id);
    if (snapshot.epoch !== t.epoch) throw Error("studio_task_changed");
    t = snapshot;
    const line = t.lines?.find((item) => item.role === role);
    if (
      !t.roles[role] ||
      t.mode !== "swarm" ||
      (role !== "verifier" && (!line || line.state === "retired")) ||
      !["running", "approval"].includes(t.status) ||
      t.retired?.includes(role)
    )
      throw Error("studio_member_idle");
    const key = t.id + "/" + role;
    const events = this.host.events(t);
    const previous = events.find((event) => event.eventKey === request);
    if (previous) {
      if (
        !previous.private ||
        previous.kind !== "direct" ||
        previous.author !== "user" ||
        previous.recipients[0] !== role ||
        previous.text !== text
      )
        throw Error("studio_request_conflict");
      if (events.some((event) => event.private && event.kind === "reply" && event.replyTo === request)) return;
      throw Error("studio_private_unconfirmed");
    }
    const active = this.live.get(t.id);
    const chats = Array.from(this.chats.keys()).filter((k) => k.startsWith(t.id + "/")).length;
    // Reserve worker slots across handoffs and retries. Private messages use
    // an independent runtime thread and must not take the verifier's last slot.
    const reserved = active
      ? Math.max(1, active.t.lines?.filter((l) => !["verified", "retired"].includes(l.state)).length ?? 0)
      : 0;
    if (this.chats.has(key) || chats + reserved >= (t.concurrency ?? 3)) throw Error("studio_member_busy");
    if (t.status === "running") {
      if (!active || active.t.epoch !== t.epoch || active.t.phase !== "workers" || line?.state === "assigned")
        throw Error("studio_member_busy");
      t = active.t;
    }
    const c = new AbortController();
    this.chats.set(key, c);
    try {
      this.host.charge(t);
      this.host.save(t, { author: "user", kind: "direct", recipients: [role], text, private: true, eventKey: request });
      const result = await this.host.driver.call({
        task: t,
        role,
        private: true,
        images: [],
        signal: AbortSignal.any([c.signal, AbortSignal.timeout(180000)]),
        assignment: {
          stage: "direct",
          text,
          goal: t.goal,
          assignment: line?.assignment,
          context: line?.evidence,
          // Native turns have no external thread to resume. Never replay
          // a failed message, another worker's private history, or board chatter.
          history:
            t.roles[role]?.runtime === "native_ai_sdk"
              ? events
                  .filter((event) => event.private && event.kind === "reply" && event.author === role)
                  .slice(-4)
                  .flatMap((reply) => {
                    const sent = events.find(
                      (event) =>
                        event.private &&
                        event.kind === "direct" &&
                        event.author === "user" &&
                        event.recipients[0] === role &&
                        event.eventKey === reply.replyTo,
                    );
                    return sent ? [{ question: sent.text, answer: reply.text }] : [];
                  })
              : undefined,
          schema: { reply: "private answer only" },
        },
      });
      c.signal.throwIfAborted();
      if (this.host.get(t.session, t.id).retired?.includes(role)) throw Error("studio_member_idle");
      const { reply } = z
        .object({ reply: z.string().min(1).max(4000) })
        .strict()
        .parse(result.output);
      this.host.save(this.host.get<Task>(t.session, t.id), {
        author: role,
        kind: "reply",
        recipients: ["user"],
        text: reply,
        private: true,
        replyTo: request,
        usage: result.usage,
      });
    } finally {
      this.chats.delete(key);
    }
  }
}

export function retire(t: Task, host: Tasks) {
  host.team.cancel(t.id);
  for (const role of Object.keys(t.roles) as StudioRole[]) {
    if (role === "coordinator" || t.retired?.includes(role)) continue;
    (t.retired ??= []).push(role);
    host.save(t, { author: "host", kind: "retired", recipients: [role], text: t.status });
  }
}
