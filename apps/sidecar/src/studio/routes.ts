import { legacyText, sessionText } from "../store/public-text";
import { convertRoom, convertSchema, inheritedDialogue, navigationSchema, organize, publicDialogue } from "./library";
import { toolDecision } from "./tool-loop";
import { bindingSchema, messageSchema } from "./conversation";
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
import { probe, readExternalQuota } from "./external";
import type { StudioStore } from "./store";

const id = z.string().min(1).max(250);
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
  app.get("/defaults", (c) => c.json(store.defaults(id.optional().parse(c.req.query("workspace")))));
  app.get("/sessions", (c) => c.json(store.list(id.parse(c.req.query("workspace")))));
  app.post("/sessions", async (c) => {
    const body = z
      .object({ workspace: id.nullable(), title: id, room: id.nullable() })
      .strict()
      .parse(await c.req.json());
    if (body.workspace === null) {
      if (body.room !== null) throw Error("studio_room_unavailable");
      return c.json(store.createLocal(body.title));
    }
    return c.json(store.create(body.workspace, body.title, body.room));
  });
  app.post("/from-room",async c=>c.json(convertRoom(store,convertSchema.parse(await c.req.json()))));
  app.post("/:session/navigation", async c => {
    const update=navigationSchema.parse(await c.req.json());
    return c.json(organize(store,c.req.param("session"),update));
  });
  app.get("/transcript/:source/:id", (c) => {
    const source = z.enum(["session", "room"]).parse(c.req.param("source"));
    const key = id.parse(c.req.param("id"));
    const rows = source === "session" ? sessionText(store.db, key) : legacyText(store.db, key);
    c.header("Cache-Control", "no-store");
    return c.json(rows.map(({ role, content }) => role === "user"
      ? { user: content, assistant: "" }
      : { user: "", assistant: content }));
  });
  app.get("/:session/transcript", c=>{
    c.header("Cache-Control","no-store");
    return c.json(publicDialogue(store,c.req.param("session")));
  });
  app.get("/:session", (c) => {
    const s = store.session(c.req.param("session"));
    return c.json({
      session: s,
      inherited: inheritedDialogue(store,s.id),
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
  // A CLI login is local to this sidecar. A second window can share an in-flight
  // read but a later manual refresh must not receive a cached account snapshot.
  const reading = new Map<string, ReturnType<typeof readExternalQuota>>();
  app.post("/:session/quota", async (c) => {
    store.session(c.req.param("session"));
    const { runtime } = z
      .object({ runtime: z.enum(["codex", "antigravity"]) })
      .strict()
      .parse(await c.req.json());
    c.header("Cache-Control", "no-store");
    let current = reading.get(runtime);
    if (!current) {
      current = readExternalQuota(runtime).finally(() => reading.delete(runtime));
      reading.set(runtime, current);
    }
    return c.json(await current);
  });
  app.put("/:session/bindings", async (c) => {
    const body = z
      .object({
        level: z.enum(["global", "project", "session"]),
        bindings: z.partialRecord(z.enum(studioRoles), bindingSchema),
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
    app.post("/:session/messages", async (c) =>
      c.json(await tasks.message(c.req.param("session"), messageSchema.parse(await c.req.json()))),
    );
    app.post("/:session/tasks", async (c) =>
      c.json(await tasks.start(c.req.param("session"), startSchema.parse(await c.req.json()))),
    );
    app.get("/:session/tasks", (c) => c.json(tasks.history(c.req.param("session"))));
    app.get("/:session/tasks/:id", (c) => {
      const t = tasks.get(c.req.param("session"), c.req.param("id"));
      return c.json({ task: t, events: tasks.events(t) });
    });
    app.get("/:session/tasks/:id/tools/:step", (c) => {
      const { session, id, step } = c.req.param();
      c.header("Cache-Control", "no-store");
      return c.json(tasks.tools.preview(session, id, step));
    });
    app.post("/:session/tasks/:id/tools", async (c) => {
      const { session, id } = c.req.param();
      tasks.tools.decide(session, id, toolDecision.parse(await c.req.json()));
      return c.json({ ok: true });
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
        let preview = "";
        while (!stream.aborted) {
          const task = tasks.get(session, id);
          for (const event of tasks.events(task, cursor)) {
            await stream.writeSSE({ id: String(event.seq), event: "studio.event", data: JSON.stringify(event) });
            cursor = event.seq;
          }
          if (task.status !== "running") break;
          const text = tasks.partial(task);
          if (text && text !== preview) {
            preview = text;
            await stream.writeSSE({
              event: "studio.partial",
              data: JSON.stringify({ kind: "partial", runId: id, text }),
            });
          }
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
