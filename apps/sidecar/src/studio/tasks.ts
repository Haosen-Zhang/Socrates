import { interruptTools, ToolLoop } from "./tool-loop";
import { checkParticipants, converse, type messageSchema } from "./conversation";
import { Team, retire } from "./swarm";
import { studioParticipants, studioWorkers } from "@socrates/core";
import { z } from "zod";
import type { StudioTask, StudioRole, SceneVersion } from "@socrates/core";
import { Journal, type Note } from "./journal";
import { digest } from "./blender";
import { assertCurrent, candidate, patch, targets } from "./candidate";
import type { StudioDriver } from "./driver";
import type { StudioStore } from "./store";
const name = z.string().min(1).max(250),
  text = z.string().trim().min(1).max(4000);
export const startSchema = z
  .object({
    request: z.uuid(),
    confirm: z.literal(true),
    base: z.uuid(),
    goal: text,
    mode: z.enum(["orchestrator", "swarm"]),
    limit: z.int().min(0).max(5).default(2),
    pool: z
      .array(z.enum(studioWorkers))
      .min(1)
      .max(4)
      .refine((p) => new Set(p).size === p.length && p.includes("lookdev"))
      .default(["lookdev", "technical_artist"]),
    concurrency: z.int().min(1).max(4).default(3),
    budget: z.int().min(1).max(80).default(32),
    refs: z.array(name).max(6).default([]),
    objects: z.array(name).max(64).default([]),
    region: z
      .object({
        base: z.uuid(),
        camera: name,
        box: z
          .tuple([z.number(), z.number(), z.number(), z.number()])
          .refine(([x, y, w, h]) => x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1.000001 && y + h <= 1.000001),
      })
      .optional(),
  })
  .strict();
export const controlSchema = z
  .object({
    epoch: z.int(),
    action: z.enum(["approve", "reject", "pause", "cancel", "resume", "append"]),
    text: text.optional(),
  })
  .strict();
export type Task = StudioTask &
  Pick<z.infer<typeof startSchema>, "objects" | "region" | "refs"> & {
    allowed?: string[];
    instruction?: string;
    parent: string | null;
    attempt: number;
  };
const plan = z.object({ plan: text, allowed: z.array(name).min(1).max(32) }).strict();
const proposal = z.object({ edits: patch }).strict();
const verdict = z.object({ decision: z.enum(["accept", "revise", "ask"]), review: text }).strict();
export const ongoing = (task: StudioTask) =>
  ["running", "approval", "interrupted", "paused", "quota"].includes(task.status);
const host = (kind: string, text: string): Note => ({ kind, text, author: "host", recipients: ["user"] });
export const explain = (e: unknown) => {
  const message = e instanceof Error ? e.message : "";
  if (/quota|429|budget|rate.limit/i.test(message)) return "studio_runtime_quota";
  return e instanceof z.ZodError
    ? "studio_invalid_proposal"
    : /^(studio_|native_|attachment_)[a-z_0-9]+$/.test(message)
      ? message
      : "studio_operation_failed";
};
export class Tasks extends Journal {
  readonly tools = new ToolLoop(this);
  readonly team = new Team(this);
  private controllers = new Map<string, AbortController>();
  private previews = new Map<string, { epoch: number; text: string }>();
  preview(t: Task, text: string) {
    if (this.controllers.get(t.id)?.signal.aborted) return;
    this.previews.set(t.id, { epoch: t.epoch, text });
  }
  partial(task: StudioTask) {
    const value = this.previews.get(task.id);
    return task.status === "running" && value?.epoch === task.epoch ? value.text : "";
  }
  constructor(
    store: StudioStore,
    readonly driver: StudioDriver,
  ) {
    super(store);
    const db = store.db;
    // Never restart a provider call on boot. A completed local write can be reconciled separately.
    for (const row of db
      .query<{ body: string }, []>("SELECT body FROM studio_tasks WHERE json_extract(body,'$.status')='running'")
      .all()) {
      const task: Task = JSON.parse(row.body);
      interruptTools(task);
      task.status = "interrupted";
      task.epoch++;
      db.query("UPDATE studio_tasks SET body=? WHERE id=?").run(JSON.stringify(task), task.id);
      // A synchronous native file write has no child process to outlive its host.
      // Validation commands do, so keep their protection until the lease expires.
      for (const step of task.toolSteps ?? []) {
        if (step.tool === "write" && step.status === "interrupted" && step.approvedAt)
          db.query("DELETE FROM workspace_leases WHERE task_id=?").run("studio:write:" + step.id);
      }
      if (task.phase === "render") db.query("DELETE FROM workspace_leases WHERE task_id=?").run(this.writeKey(task));
    }
  }
  writeKey(t: Task) {
    return t.id + ":" + t.attempt;
  }
  start(session: string, request: z.infer<typeof startSchema>) {
    return this.admit(session, request);
  }
  message(session: string, request: z.infer<typeof messageSchema>) {
    return this.admit(session, request);
  }
  private async admit(session: string, request: z.infer<typeof startSchema> | z.infer<typeof messageSchema>) {
    const s = this.store.session(session);
    const db = this.store.db;
    const fingerprint = digest(JSON.stringify(request));
    const prior = () => {
      const old = db
        .query<
          { fingerprint: string; body: string },
          [string, string]
        >("SELECT fingerprint,body FROM studio_tasks WHERE session_id=? AND request_id=?")
        .get(session, request.request);
      if (old && old.fingerprint !== fingerprint) throw Error("studio_request_conflict");
      return old ? (JSON.parse(old.body) as Task) : null;
    };
    const previous = prior();
    if (previous) return previous;
    if (this.history(session).some(ongoing)) throw Error("studio_busy");
    const { mode, goal, refs } = request;
    const scene = "base" in request ? request : undefined;
    const base = scene?.base ?? null;
    if (scene) {
      const v = this.store.version(session, scene.base);
      assertCurrent(this.store, session, scene.base, v);
      const { objects, region } = scene;
      if (
        (region && (region.base !== scene.base || region.camera !== v.report.camera)) ||
        objects.some((n) => !v.report.objects.some((o) => o.name === n))
      )
        throw Error("studio_stale_selection");
      this.store.image(s, v.image);
      if (!targets(v.report).length) throw Error("studio_no_writable_pairs");
    }
    for (const id of refs) this.store.image(s, id);
    const roles = await this.driver.freeze(
      s,
      studioParticipants(mode, request.pool),
      scene ? undefined : "conversation",
    );
    if ("expected" in request) {
      checkParticipants(request.expected, roles);
      if (refs.length && !roles[mode === "swarm" ? "coordinator" : "orchestrator"]?.vision)
        throw Error("studio_vision_required");
    }
    const task: Task = {
      id: crypto.randomUUID(),
      session,
      mode,
      roles,
      pool: request.pool,
      budget: request.budget,
      concurrency: request.concurrency,
      calls: 0,
      base,
      parent: base,
      refs,
      workspaceTools: "workspaceTools" in request && request.workspaceTools === "ask" ? true : undefined,
      documents: "documents" in request ? request.documents : undefined,
      objects: scene?.objects ?? [],
      region: scene?.region,
      limit: scene?.limit ?? 0,
      goal,
      status: "running",
      phase: scene ? "plan" : mode === "direct" ? "answer" : "brief",
      epoch: 1,
      revisions: 0,
      attempt: 0,
    };
    const result = db
      .transaction(() => {
        const duplicate = prior();
        if (duplicate) return duplicate;
        if (this.history(session).some(ongoing)) throw Error("studio_busy");
        const current = this.store.session(session);
        if (scene && current.baseline !== base) throw Error("studio_stale_baseline");
        db.query("INSERT INTO studio_tasks VALUES(?,?,?,?,?)").run(
          task.id,
          session,
          request.request,
          fingerprint,
          JSON.stringify(task),
        );
        this.save(task, {
          kind: "goal",
          author: "user",
          recipients: [mode === "swarm" ? "coordinator" : "orchestrator"],
          text: goal,
          artifactRefs: scene ? [scene.base] : refs,
        });
        return task;
      })
      .immediate();
    if (result === task) this.launch(task);
    return result;
  }
  control(session: string, id: string, { action, epoch, text }: z.infer<typeof controlSchema>) {
    const task = this.get<Task>(session, id);
    if (task.epoch !== epoch || !ongoing(task)) throw Error("studio_task_changed");
    if (task.base === null && ["approve", "reject", "append"].includes(action))
      throw Error("studio_transition_invalid");
    if (
      action === "resume" &&
      task.toolSteps?.some(
        (s) => s.status === "interrupted" && s.approvedAt && (s.tool === "run" || s.tool === "write"),
      )
    )
      throw Error("studio_tool_unresolved");
    if (action === "approve" || action === "reject") {
      if (task.status !== "approval") throw Error("studio_not_pending");
      task.status = action === "approve" ? "running" : "cancelled";
      if (action === "approve") task.phase = "render";
    } else if (action === "cancel") task.status = "cancelled";
    else if (action === "pause" && task.status === "running") task.status = "paused";
    else if (action === "resume" && ["interrupted", "paused", "quota"].includes(task.status)) task.status = "running";
    else if (action === "append" && text && task.phase !== "render") {
      task.goal = (task.goal + "\n" + text).slice(-12000);
      task.phase = "plan";
      task.status = "running";
      task.attempt++;
      delete task.edits;
      delete task.plan;
      delete task.instruction;
    } else throw Error("studio_transition_invalid");
    interruptTools(task);
    this.previews.delete(task.id);
    this.controllers.get(task.id)?.abort();
    this.team.cancel(task.id);
    this.store.db
      .transaction(() => {
        this.save(task, { author: "user", recipients: ["host"], kind: action, text: text ?? action });
        if (task.status === "cancelled" && task.mode === "swarm") retire(task, this);
        this.bump(task);
      })
      .immediate();
    if (task.status === "running") this.launch(task);
    return task;
  }
  bump(task: Task) {
    const changed = this.store.db
      .query("UPDATE studio_tasks SET body=? WHERE id=? AND json_extract(body,'$.epoch')=?")
      .run(JSON.stringify({ ...task, epoch: task.epoch + 1 }), task.id, task.epoch);
    if (!changed.changes) throw Error("studio_task_changed");
    task.epoch++;
  }
  launch(t: Task) {
    const controller = new AbortController();
    this.controllers.set(t.id, controller);
    void this.drive(t, controller.signal)
      .then(() => {
        if (!controller.signal.aborted && !ongoing(t) && t.mode === "swarm") retire(t, this);
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        interruptTools(t);
        t.error = explain(e);
        t.status = t.error === "studio_runtime_quota" ? "quota" : "failed";
        this.save(t, host(t.status, t.error));
        if (!ongoing(t) && t.mode === "swarm") retire(t, this);
      })
      .catch(() => {})
      .finally(() => {
        if (this.controllers.get(t.id) === controller) {
          this.controllers.delete(t.id);
          this.previews.delete(t.id);
        }
      });
  }
  charge(t: Task) {
    if ((t.calls ?? 0) >= (t.budget ?? 32)) throw Error("studio_call_limit");
    t.calls = (t.calls ?? 0) + 1;
  }
  async invoke(
    t: Task,
    role: StudioRole,
    assignment: Record<string, unknown>,
    images: string[],
    signal: AbortSignal,
    onText?: (value: string) => void,
  ) {
    return this.tools.invoke(t, role, assignment, signal, (packet) =>
      this.invokeOnce(t, role, packet, images, signal, onText),
    );
  }
  private async invokeOnce(
    t: Task,
    role: StudioRole,
    assignment: Record<string, unknown>,
    images: string[],
    signal: AbortSignal,
    onText?: (value: string) => void,
  ) {
    signal.throwIfAborted();
    this.charge(t);
    this.save(t, { ...host("call", assignment.stage as string), recipients: [role] });
    const timer = setTimeout(() => {
      if (!signal.aborted) this.save(t, { ...host("stalled", role), recipients: ["user", "host"] });
    }, 60000);
    const result = await this.driver
      .call({
        task: t,
        role,
        assignment,
        images,
        onText: onText
          ? (text) => {
              if (!signal.aborted) onText(text);
            }
          : undefined,
        signal: AbortSignal.any([signal, AbortSignal.timeout(240000)]),
      })
      .finally(() => clearTimeout(timer));
    signal.throwIfAborted();
    this.save(t, {
      author: role,
      kind: "returned",
      recipients: ["host"],
      usage: result.usage,
      text: assignment.stage as string,
    });
    return result.output;
  }
  context(t: Task, v: SceneVersion) {
    const pairs = targets(v.report).filter(
      (p) => !t.objects.length || t.objects.includes(p.light) || t.objects.includes(p.shade),
    );
    if (!pairs.length) throw Error("studio_no_writable_pairs");
    return {
      goal: t.goal,
      revision: v.id,
      camera: v.report.camera,
      region: t.region,
      pairs,
      selected: t.objects,
      limits: "Only multiply listed paired lights and shades by 0.1 to 4. No unrelated objects.",
    };
  }
  async drive(t: Task, signal: AbortSignal) {
    delete t.error;
    if (t.base === null) return converse(this, t, signal);
    if (!t.parent) throw Error("studio_revision_unknown");
    const lead: StudioRole = t.mode === "swarm" ? "coordinator" : "orchestrator";
    while (t.status === "running") {
      signal.throwIfAborted();
      const v = this.store.version(t.session, t.parent);
      assertCurrent(this.store, t.session, t.base, v);
      const ctx = this.context(t, v);
      const valid = ctx.pairs.map((p) => p.light);
      if (t.mode === "swarm" && t.phase === "plan") {
        await this.team.plan(t, v, ctx, signal);
      } else if (t.mode === "swarm" && t.phase === "workers") {
        await this.team.workers(t, v, ctx, signal);
      } else if (t.phase === "plan") {
        const r = plan.parse(
          await this.invoke(
            t,
            lead,
            { ...ctx, stage: "plan", schema: { plan: "art direction and task", allowed: ["exact light id"] } },
            [v.image, ...t.refs],
            signal,
          ),
        );
        if (!r.allowed.every((n) => valid.includes(n))) throw Error("studio_invalid_target");
        t.plan = r.plan;
        t.allowed = r.allowed;
        t.phase = "proposal";
        this.save(t, { author: lead, kind: "plan", recipients: ["executor", "user"], text: r.plan });
      } else if (t.phase === "proposal") {
        const assignment = {
          ...ctx,
          stage: "proposal",
          plan: t.plan,
          instruction: t.instruction,
          pairs: ctx.pairs.filter((p) => t.allowed?.includes(p.light)),
          schema: { edits: [{ light: "exact light id", factor: "number" }] },
        };
        const r = proposal.parse(
          await this.invoke(t, "executor", assignment, t.roles.executor!.vision ? [v.image] : [], signal),
        );
        if (r.edits.some((e) => !valid.includes(e.light) || !t.allowed?.includes(e.light)))
          throw Error("studio_invalid_target");
        t.edits = r.edits;
        t.status = "approval";
        this.save(t, { author: "executor", kind: "approval", recipients: ["user"], text: JSON.stringify(t.edits) });
      } else if (t.phase === "render") {
        if (!t.edits) throw Error("studio_proposal_missing");
        const result = await candidate(this.store, t.session, t.base, v.id, this.writeKey(t), t.edits, signal);
        signal.throwIfAborted();
        t.candidate = result.id;
        t.phase = "review";
        this.save(t, { ...host("verified", result.checks!.join(", ")), artifactRefs: [result.id] });
      } else if (t.phase === "review" && t.candidate) {
        const output = this.store.version(t.session, t.candidate);
        const r = verdict.parse(
          await this.invoke(
            t,
            lead,
            {
              ...ctx,
              stage: "review",
              plan: t.plan,
              edits: t.edits,
              checks: output.checks,
              handoffs: t.lines,
              images: ["before", "after", "references"],
              schema: { decision: "accept | revise | ask", review: "specific finding and next step" },
            },
            [v.image, output.image, ...t.refs],
            signal,
          ),
        );
        t.review = r.review;
        if (r.decision === "revise" && t.revisions < t.limit) {
          t.revisions++;
          t.attempt++;
          t.parent = output.id;
          t.phase = t.mode === "swarm" ? "workers" : "proposal";
          if (t.lines)
            t.lines = t.lines.map((l) =>
              l.state === "retired" ? l : { role: l.role, assignment: l.assignment, state: "assigned", cycle: 0 },
            );
          t.instruction = r.review;
          delete t.edits;
        } else t.status = r.decision === "accept" ? "ready" : "needs_review";
        this.save(t, {
          author: lead,
          kind: r.decision,
          recipients: ["user"],
          text: r.review,
          artifactRefs: [v.id, output.id],
        });
      } else throw Error("studio_phase_invalid");
    }
  }
}
