import { EngineChecks } from "./engine";
import { editor } from "./editor";
import { join } from "node:path";
import { Assets, assetFile, buildSchema, suggestSchema } from "./assets";
import { streamSSE } from "hono/streaming";
import { studioWorkers } from "@socrates/core";
import { directSchema } from "./swarm";
import type { Task } from "./tasks";
import { Driver } from "./driver";
import { Tasks, controlSchema, startSchema } from "./tasks";
import type { RuntimeManager } from "../runtime/runtime-manager";
import { Hono } from "hono";
import { z } from "zod";
import { studioRoles } from "@socrates/core";
import { program } from "./programs";
import { probe } from "./external";
import type { StudioStore } from "./store";

const id = z.string().min(1).max(250);
const binding = z
  .object({
    runtime: z.enum(["native_ai_sdk", "codex", "antigravity"]),
    model: id,
    effort: id.optional(),
    agentId: id.optional(),
    subscriptionOnly: z.boolean().optional(),
  })
  .strict();
export function studioRoutes(store: StudioStore, manager?: RuntimeManager) {
  const app = new Hono();
  app.onError((e, c) =>
    c.json(
      {
        error:
          e instanceof z.ZodError
            ? "studio_invalid_request"
            : /^(studio_|workspace_|attachment_|cost_budget_)[a-z0-9_]+$/.test(e.message)
              ? e.message
              : "studio_operation_failed",
      },
      409,
    ),
  );
  app.get("/sessions", (c) => c.json(store.list(id.parse(c.req.query("workspace")))));
  app.post("/sessions", async (c) => {
    const body = z.object({ workspace: id, title: id, room: id.nullable() }).parse(await c.req.json());
    return c.json(store.create(body.workspace, body.title, body.room));
  });
  app.get("/:session", (c) => {
    const s = store.session(c.req.param("session"));
    return c.json({
      session: s,
      settings: store.settings(s),
      versions: store.versions(s.id),
      native: store.native(s),
      blender: !!program("blender"),
    });
  });
  app.post("/:session/probe", async (c) => {
    store.session(c.req.param("session"));
    const { runtime } = z.object({ runtime: z.enum(["codex", "antigravity"]) }).parse(await c.req.json());
    return c.json(await probe(runtime));
  });
  app.put("/:session/bindings", async (c) => {
    const body = z
      .object({
        level: z.enum(["global", "project", "session"]),
        bindings: z.partialRecord(z.enum(studioRoles), binding),
      })
      .parse(await c.req.json());
    const s = store.session(c.req.param("session"));
    store.bind(s, body.level, body.bindings);
    return c.json(store.settings(s));
  });
  app.post("/:session/import", async (c) => {
    const body = z
      .object({ path: id, camera: id.optional(), request: z.uuid(), confirm: z.literal(true) })
      .parse(await c.req.json());
    return c.json(await store.importScene(c.req.param("session"), body.path, body.request, body.camera));
  });
  app.post("/:session/promote", async (c) => {
    const body = z.object({ base: id, target: id }).parse(await c.req.json());
    store.promote(c.req.param("session"), body.base, body.target);
    return c.json({ ok: true });
  });
  app.get("/:session/images/:image", (c) => {
    const s = store.session(c.req.param("session"));
    const { bytes, mediaType } = store.image(s, c.req.param("image"));
    return c.body(new Uint8Array(bytes), 200, {
      "Content-Type": mediaType,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
  });
  if (manager) {
    const driver = new Driver(store, manager);
    const tasks = new Tasks(store, driver);
    const assets = new Assets(store);
    const engine = new EngineChecks(store);
    const consent = z.object({ request: z.uuid(), confirm: z.literal(true) });
    app.get("/:session/engine", (c) =>
      c.json({ status: engine.availability(), checks: engine.list(c.req.param("session")) }),
    );
    app.post("/:session/engine", async (c) => {
      const { asset, request } = consent
        .extend({ asset: z.uuid() })
        .strict()
        .parse(await c.req.json());
      return c.json(engine.start(c.req.param("session"), asset, request));
    });
    app.post("/:session/engine/:check", async (c) => {
      const { action, request } = consent
        .extend({ action: z.enum(["clean", "retry"]) })
        .strict()
        .parse(await c.req.json());
      return c.json(engine.manage(c.req.param("session"), c.req.param("check"), action, request));
    });
    app.get("/:session/editor/:version", (c) => {
      const s = store.session(c.req.param("session"));
      const v = store.version(s.id, c.req.param("version"));
      return c.json(editor(join(store.project(s.workspaceId).ws.canonicalPath, v.source)));
    });
    app.get("/:session/assets", (c) => c.json(assets.list(c.req.param("session"))));
    app.post("/:session/assets", async (c) =>
      c.json(await assets.build(c.req.param("session"), buildSchema.parse(await c.req.json()))),
    );
    app.post("/:session/suggest", async (c) =>
      c.json(await assets.suggest(driver, c.req.param("session"), suggestSchema.parse(await c.req.json()))),
    );
    app.get("/:session/assets/:asset/:file", (c) => {
      const { session, asset, file } = c.req.param();
      return c.body(new Uint8Array(assetFile(store, assets.get(session, asset), file)), 200, {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": "attachment; filename=" + file,
        "Cache-Control": "no-store",
      });
    });
    app.post("/:session/tasks", async (c) =>
      c.json(await tasks.start(c.req.param("session"), startSchema.parse(await c.req.json()))),
    );
    app.get("/:session/tasks", (c) => c.json(tasks.history(c.req.param("session"))));
    app.get("/:session/tasks/:id", (c) => {
      const t = tasks.get(c.req.param("session"), c.req.param("id"));
      return c.json({ task: t, events: tasks.events(t) });
    });
    app.post("/:session/tasks/:id/direct", async (c) => {
      const input = directSchema.parse(await c.req.json());
      await tasks.team.direct(tasks.get<Task>(c.req.param("session"), c.req.param("id")), input);
      return c.json({ ok: true });
    });
    app.post("/:session/tasks/:id/stop", async (c) => {
      const input = z
        .object({ role: z.enum(studioWorkers) })
        .strict()
        .parse(await c.req.json());
      tasks.team.stop(tasks.get<Task>(c.req.param("session"), c.req.param("id")), input.role);
      return c.json({ ok: true });
    });
    app.get("/:session/tasks/:id/events", (c) => {
      const { session, id } = c.req.param();
      tasks.get(session, id);
      let cursor = z.coerce
        .number()
        .int()
        .min(0)
        .parse(c.req.query("after") ?? 0);
      return streamSSE(c, async (stream) => {
        while (!stream.aborted) {
          const task = tasks.get(session, id);
          for (const event of tasks.events(task, cursor)) {
            await stream.writeSSE({ id: String(event.seq), event: "studio.event", data: JSON.stringify(event) });
            cursor = event.seq;
          }
          if (task.status !== "running") break;
          await stream.sleep(300);
        }
      });
    });
    app.post("/:session/tasks/:id", async (c) =>
      c.json(tasks.control(c.req.param("session"), c.req.param("id"), controlSchema.parse(await c.req.json()))),
    );
  }
  return app;
}
