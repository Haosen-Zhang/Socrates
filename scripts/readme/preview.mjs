// Run from the repository root. --check is offline and needs only Bun.
// A full preview uses Playwright with the bundled Chromium or a local browser.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const pages = new Map([
  ["en", "README.md"],
  ["zh-CN", "README.zh-CN.md"],
  ["zh-TW", "README.zh-TW.md"],
  ["ja", "README.ja.md"],
]);
const checks = [];
const read = (file) => readFileSync(file, "utf8");
const showcase = (name) => `docs/showcase/${name}.png`;
const shared = ["workbench", "member", "tools", "scene"].map(showcase);
const sections = ["start", "files", "modes", "scene", "models"];
const sources = new Map();
const images = new Set(["apps/desktop/src-tauri/icons/128x128@2x.png", "doc/assets/readme/modes.svg"]);

for (const [lang, file] of pages) {
  const source = read(file);
  sources.set(lang, source);
  const badges = [...source.matchAll(/<img src="(doc\/assets\/readme\/badges\/[\w-]+\.svg)"/g)];
  for (const [, badge] of badges) images.add(badge);
  const powered = source.split("## Powered By")[1] ?? "";
  const names = [...powered.matchAll(/<img [^>]+alt="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(names.slice(0, 3), ["Codex", "Claude Code", "Antigravity"], file);
  const release = source.match(/releases\/tag\/(v[\w.-]+)/)?.[1];
  assert(release, file + " has no release link");
  for (const asset of ["Socrates-macOS-arm64.dmg", "Socrates-macOS-x86_64.dmg", "SHA256SUMS.txt"]) {
    assert(source.includes(`https://github.com/Haosen-Zhang/Socrates/releases/download/${release}/${asset}`), `${file} omits ${asset}`);
  }
  const links = [...source.matchAll(/(?:href|src)="([^"]+)"|\]\(([^)]+)\)/g)]
    .map((match) => match[1] ?? match[2])
    .filter((url) => !/^https?:/.test(url));
  for (const [other, filename] of pages) {
    if (lang !== other) assert(links.includes(filename), `${file} has no link to ${filename}`);
  }
  const suffix = lang.startsWith("zh") ? "-zh" : "";
  const local = ["asset-review", "quote", "conversation"].map((name) => showcase(name + suffix));
  for (const image of [...local, ...shared]) {
    assert(source.includes(`src="${image}"`), `${file} omits ${image}`);
    assert(source.includes(`href="${image}"`), `${file} has no full-size link for ${image}`);
    images.add(image);
  }
  for (const name of ["draft" + suffix, "atelier", "image", "csv", "pdf", "limit"]) {
    assert(links.includes(showcase(name)), `${file} omits ${name}`);
  }
  assert(links.includes("doc/workspace-preview.md"), `${file} omits the preview guide`);
  for (const id of sections) assert(links.includes("#" + id), `${file} omits #${id}`);
  for (const link of links) {
    const [target, anchor] = link.split("#");
    if (target) assert(existsSync(target), `${file} → ${target} is missing`);
    if (!anchor) continue;
    const content = target ? read(target) : source;
    const headings = [...content.matchAll(/^#{1,6} (.*)$/gm)].map((match) =>
      match[1]
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N} _-]/gu, "")
        .replaceAll(" ", "-"),
    );
    assert(content.includes(`name="${anchor}"`) || headings.includes(anchor), `${file} → ${link} is missing`);
  }
  checks.push({ file, localLinks: links.length });
}

if (process.argv.includes("--check")) {
  console.table(checks);
  process.exit(0);
}

const { chromium } = process.env.SOCRATES_PLAYWRIGHT_MODULE
  ? await import(process.env.SOCRATES_PLAYWRIGHT_MODULE)
  : createRequire(import.meta.url)("playwright");
const out = mkdtempSync(join(tmpdir(), "socrates-readme-"));
const origin = "http://127.0.0.1/";
const preview = (lang) => origin + pages.get(lang);
const responses = new Map();
for (const path of images) {
  responses.set(origin + path, { path });
}
const css = `
  * {box-sizing:border-box}
  body {margin:0;background:#fff;color:#1f2328;font:16px/1.55 system-ui,sans-serif}
  article {max-width:1012px;margin:24px auto;padding:32px;border:1px solid #d1d9e0;border-radius:8px;overflow-wrap:anywhere}
  h1,h2 {line-height:1.25;margin:24px 0 16px;padding-bottom:8px;border-bottom:1px solid #d1d9e0}
  a {color:#0969da;text-decoration:none}
  img {max-width:100%;height:auto}
  pre,kbd,code {background:#f6f8fa;border-radius:6px;font:14px/1.5 monospace}
  pre {overflow:auto;padding:16px}
  table {display:block;max-width:100%;overflow:auto;border-collapse:collapse}
  td {padding:10px 16px;border:1px solid #d1d9e0}
  summary {cursor:pointer}
  blockquote {margin:0;padding:0 1em;border-left:4px solid #d1d9e0}
  sub,blockquote {color:#59636e}
  details {margin:16px 0}
  @media(max-width:600px) {article{margin:0;padding:16px;border:0}}
`;
for (const [lang, input] of sources) {
  const html = execFileSync("bun", ["-e", "console.log(Bun.markdown.html(await Bun.stdin.text()))"], {
    input,
    encoding: "utf8",
  });
  responses.set(preview(lang), {
    contentType: "text/html; charset=utf-8",
    body: `<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Socrates · ${lang}</title><style>${css}</style><article>${html}</article></html>`,
  });
}

const browser = await chromium.launch({ executablePath: process.env.SOCRATES_CHROMIUM, headless: true });
try {
  const page = await browser.newPage();
  // All loads resolve in process. No HTTP server or third-party requests.
  await page.route("**/*", (route) => {
    const response = responses.get(route.request().url());
    return response ? route.fulfill(response) : route.abort();
  });
  for (const lang of pages.keys()) {
    for (const width of [1180, 390]) {
      await page.setViewportSize({ width, height: 950 });
      await page.goto(preview(lang));
      const status = await page.evaluate(async () => {
        await Promise.all(Array.from(document.images, (image) => image.decode()));
        return { images: document.images.length, overflow: document.documentElement.scrollWidth > innerWidth };
      });
      const expected = sources.get(lang).match(/<img\b/g).length;
      assert(!status.overflow && status.images === expected, `${lang} · ${width}px: ${JSON.stringify(status)}`);
      checks.push({ lang, width, ...status });
      await page.screenshot({ path: join(out, lang + "-" + width + ".png"), fullPage: true });
      if (width === 1180) await page.screenshot({ path: join(out, lang + "-top.png") });
    }
    for (const target of pages.keys()) {
      if (target === lang) continue;
      await page.goto(preview(lang));
      await page
        .locator(`a[href="${pages.get(target)}"]`)
        .first()
        .click();
      assert.equal(await page.locator("html").getAttribute("lang"), target);
    }
  }
  writeFileSync(join(out, "checks.json"), JSON.stringify(checks, null, 2));
  console.table(checks);
  console.log(out);
} finally {
  await browser.close();
}
