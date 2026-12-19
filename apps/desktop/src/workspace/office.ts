import { unzipSync } from "fflate";

const maxChars = 160000;
function plain(xml: string) {
  return xml
    .replace(/<[^>]*?(?:\/(?:w:p|a:p|text:p|table:table-row|row|si)|w:br\/|text:line-break\/)>/g, "\n")
    .replace(/<(?:w:tab|text:tab)[^>]*\/>|<\/(?:w:tc|table:table-cell|c)>/g, "\t")
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

// Text only. Never execute macros, formulae or external relationships.
export function officeText(bytes: ArrayBuffer) {
  let size = 0,
    entries = 0,
    parts = 0;
  const docs = unzipSync(new Uint8Array(bytes), {
    filter(file) {
      if (++entries > 4096) throw Error();
      if (
        !/^(?:word\/document|ppt\/slides\/slide\d+|xl\/(?:sharedStrings|worksheets\/sheet\d+)|content)\.xml$/.test(
          file.name,
        )
      )
        return false;
      size += file.originalSize;
      if (
        size > 8 * 1024 * 1024 ||
        ++parts > 64 ||
        file.originalSize === 0 ||
        (file.compression === 0 && file.size !== file.originalSize)
      )
        throw Error();
      return true;
    },
  });
  const decoder = new TextDecoder();
  const shared = "xl/sharedStrings.xml";
  const strings: string[] = [];
  if (docs[shared]) {
    const xml = decoder.decode(docs[shared]);
    for (const m of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
      if (strings.length > 100000) throw Error();
      strings.push(plain(m[1]).slice(0, 4096));
    }
  }
  let result = "";
  for (const path of Object.keys(docs).sort((a, b) => a.localeCompare(b, "en", { numeric: true }))) {
    if (path === shared) continue;
    let xml = decoder.decode(docs[path]);
    if (path.startsWith("xl/")) {
      let budget = maxChars;
      xml = xml
        .replace(/<c\b([^>]*?)\bt="s"[^>]*>\s*<v>(\d+)<\/v>\s*<\/c>/g, (_, __, n) => {
          if (budget <= 0) return "";
          const value = strings[Number(n)] ?? "";
          budget -= value.length;
          return value.replace(/&/g, "&amp;").replace(/</g, "&lt;") + "\t";
        })
        .replace(/<f\b[^>]*>[\s\S]*?<\/f>/g, "");
    }
    result += plain(xml).trim() + "\n\n";
    if (result.length >= maxChars) break;
  }
  if (!result.trim()) throw Error("workspace_preview_invalid");
  return { text: result.slice(0, maxChars).trimEnd(), truncated: result.length >= maxChars };
}
