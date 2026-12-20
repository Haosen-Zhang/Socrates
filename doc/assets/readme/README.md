# README artwork and captures

The four root READMEs share the [desktop icon](../../../apps/desktop/src-tauri/icons/128x128@2x.png), an original [diagram of the three modes](modes.svg) and light-mode [workbench screenshots](../../../docs/showcase). Capture the main conversation, a member thread, a pending tool request and the rendered Blender scene using an isolated sample project. Use controlled clients for example replies and keep credentials, private projects, and personal paths out of the screenshots.

The static badges in [badges](badges) come from [Shields.io](https://shields.io/badges) and include project marks from [Simple Icons](https://simpleicons.org/). They are served locally so that previews work offline. When updating the Mac release, update the release badge, both download targets and the checksum link together in all four languages.

Capture [Atelier](../../../docs/showcase/atelier.png) separately with a new local profile and no connected models. Check all three sample conversations and select `models/Suzanne.fbx` in Files. Keep images linked from the README in light mode as well.

Run the offline link, language and asset checks from the repository root.

```sh
bun scripts/readme/preview.mjs --check
```

For a visual check, run `node scripts/readme/preview.mjs` with Playwright and Chromium installed. Set `SOCRATES_PLAYWRIGHT_MODULE` to Playwright's `index.mjs` if installed elsewhere and `SOCRATES_CHROMIUM` to a local Chromium executable if needed. The script renders each document with Bun Markdown and exercises every language link in a browser. It checks image decoding and horizontal overflow at 1180 and 390 pixels. It writes screenshots and a JSON summary to a temporary directory and prints the path. This approximates GitHub layout locally. Check the final rendering on GitHub as well.

## Earlier room and character examples

The earlier hero, workflow and character SVGs are original, self-contained illustrations. They use the same local
identity renderer as the application, without external fonts or avatar services.

Regenerate the English and Chinese artwork from the repository root:

```bash
bun scripts/readme/generate-assets.ts
```

The PNGs in this folder show the actual React application with **fictional demonstration data**.
They are not evidence of real model outputs or completed workspace changes.
Model names identify the illustrative cast, not benchmarked capabilities.

To recreate captures, start a fresh isolated fixture and the development UI in
separate terminals:

```bash
SOCRATES_README_PREVIEW=1 bun apps/sidecar/scripts/chat-work-preview.ts
bun run --cwd apps/desktop dev --host 127.0.0.1 --port 45328
```

With Playwright and Chrome available, run:

```bash
node scripts/readme/capture.mjs
```

If Playwright is installed outside the repository, set
`SOCRATES_PLAYWRIGHT_MODULE` to its `index.mjs` path. The capture script also
checks identity generation, uploads, persistence and the compact editor layout.
It writes screenshots here and verification results to
`output/playwright/personas/`. Restart the fixture before rerunning; it uses
an in-memory database and a temporary workspace, with no real API credentials.
