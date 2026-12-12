import { expect, test } from "bun:test";
import { streamText } from "ai";
import { createAiSdkModel } from "../gateway-aisdk";
import { toAiSdkModelMessages } from "../runtime/native-agent-runtime";
import { openDb } from "../db";
import { WorkspaceManager } from "../workspace/manager";
import { AttachmentResolver } from "../attachments/resolver";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("two different images reach the AI SDK HTTP request and recovered references stay scoped", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vision-")),
    db = openDb(":memory:");
  try {
    const workspaces = new WorkspaceManager(db),
      a = workspaces.select(dir);
    mkdirSync(join(dir, "b"));
    const b = workspaces.select(join(dir, "b"));
    const store = new AttachmentResolver(db, dir);
    const images = [
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    ];
    const parts = images.map((data) => ({
      type: "image" as const,
      mediaType: "image/png",
      attachmentId: store.importClipboardBytes(a.id, "view.png", Buffer.from(data, "base64")).id,
    }));
    const history = [{ role: "user" as const, messageId: "1", content: "compare", sequence: 1, parts }];
    expect(() => toAiSdkModelMessages(history)).toThrow("image_not_supported");
    expect(() => store.image(b.id, parts[0]!.attachmentId)).toThrow("not_found");
    expect(() => store.image(a.id, parts[1]!.attachmentId, "image/jpeg")).toThrow("invalid_image");
    let payload = "";
    const model = createAiSdkModel({
      providerType: "openai_compatible",
      modelId: "vision",
      baseUrl: "https://fixture.invalid/v1",
      apiKey: "fixture",
      fetchImpl: async (_, init) => {
        payload = String(init?.body);
        return new Response(
          'data: {"id":"evt","object":"chat.completion.chunk","created":0,"model":"vision","choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
          { headers: { "content-type": "text/event-stream" } },
        );
      },
    });
    const request = streamText({
      model,
      maxRetries: 0,
      messages: toAiSdkModelMessages(JSON.parse(JSON.stringify(history)), (id, mime) => store.image(a.id, id, mime)),
    });
    expect(await request.text).toBe("ok");
    for (const data of images) expect(payload).toContain("data:image/png;base64," + data);
    expect(payload).not.toContain(parts[0]!.attachmentId);
    db.run("UPDATE attachments SET status='failed'");
    expect(() => store.image(a.id, parts[0]!.attachmentId)).toThrow();
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
