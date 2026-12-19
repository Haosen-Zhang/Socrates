import { fileExtension } from "@socrates/core";

const languages = new Map<string, string>();
for (const group of [
  "typescript ts tsx mts cts",
  "javascript js jsx mjs cjs",
  "json jsonl jsonc geojson",
  "xml html htm xhtml svg vue svelte plist",
  "c h",
  "cpp cc cxx hpp hh",
  "csharp cs",
  "objectivec m mm",
  "rust rs",
  "bash sh zsh",
  "shell fish",
  "powershell ps1",
  "dos bat cmd",
  "yaml yml",
  "ini toml cfg conf",
  "markdown md mdx",
  "python py pyi pyw",
  "ruby rb",
  "kotlin kt kts",
  "lua luau",
  "glsl frag vert geom comp hlsl shader usf ush",
  "diff patch",
  "graphql gql",
  "protobuf proto",
  "plaintext txt log",
])
  for (const ext of group.split(" ")) languages.set(ext, group.split(" ")[0]);
export function highlightLanguage(path: string) {
  const name = path.split("/").pop()?.toLowerCase();
  if (name === "dockerfile" || name === "makefile") return name;
  if (name === "cmakelists.txt") return "cmake";
  const ext = fileExtension(path);
  return languages.get(ext) ?? ext;
}
export type HighlightToken = { value: string; style: string };
