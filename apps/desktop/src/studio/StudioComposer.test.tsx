import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Draft } from "./model";
import { StudioComposer } from "./StudioComposer";

const en = (_zh: string, s: string) => s;
const baseDraft: Draft = { text: "", mode: "orchestrator", conversationMode: "direct", refs: [], objects: [] };

function renderComposer(over: Partial<Parameters<typeof StudioComposer>[0]> = {}) {
  return renderToStaticMarkup(
    <StudioComposer
      hs={{ port: 0, token: "t" }}
      id=""
      request={async () => ({}) as never}
      t={en}
      mode="direct"
      leadRole="orchestrator"
      lead={{ runtime: "codex", model: "gpt-5.4", effort: "high" }}
      conversation={true}
      busy={false}
      running={false}
      canSend={false}
      limit={2}
      cap={() => {}}
      draft={baseDraft}
      toolPolicy="auto_read"
      onChangeToolPolicy={() => {}}
      onSelectLeadModel={async () => {}}
      onEnsureProbeSession={async () => undefined}
      update={() => {}}
      error=""
      fail={() => {}}
      submit={() => {}}
      showSettings={() => {}}
      attach={() => {}}
      stop={() => {}}
      {...over}
    />,
  );
}

describe("StudioComposer modern harness controls", () => {
  test("renders inline Base UI popover triggers instead of raw selects in conversation mode", () => {
    const html = renderComposer({ toolPolicy: "auto_read" });
    expect(html).not.toContain("<select");
    expect(html).toContain("Direct");
    expect(html).toContain("gpt-5.4");
    expect(html).toContain("high");
    expect(html).toContain("Auto Read");
    expect(html).toContain("st-pill--ok");
    // Text attachment button is available even on a brand-new unsaved conversation.
    expect(html).toContain('aria-label="Attach file"');
  });

  test("reflects Auto policy warning badge and Stop button when running", () => {
    const html = renderComposer({ toolPolicy: "auto", running: true, mode: "swarm" });
    expect(html).toContain("st-pill--warn");
    expect(html).toContain("Auto");
    expect(html).toContain("Swarm");
    expect(html).toContain("Stop");
  });
});
