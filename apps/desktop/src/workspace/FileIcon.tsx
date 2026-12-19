import type { ComponentType, ComponentProps } from "react";
import {
  Audio,
  Babel,
  Biome,
  BracketsYellow,
  Bun,
  CLang,
  Clapper,
  CMake,
  CodeBlue,
  CodePink,
  Compressed,
  Cplus,
  Csharp,
  Csv,
  Dart,
  Database,
  Docker,
  Document,
  EditorConfig,
  Eslint,
  Font,
  Gear,
  Gif,
  Git,
  Go,
  Graphql,
  H,
  Image,
  Java,
  Js,
  Kotlin,
  License,
  Lock,
  Lua,
  Markdown,
  MDX,
  NPM,
  Notebook,
  PDF,
  PHP,
  Photoshop,
  Prettier,
  Python,
  Reactjs,
  Reactts,
  Readme,
  Ruby,
  Rust,
  SVG,
  Sass,
  Shell,
  Swift,
  TypeScript,
  UnityAsset,
  UnityPrefab,
  UnityScene,
  UnityShader,
  Video,
  Vite,
  Vue,
  XML,
  Yaml,
  Zip,
} from "@react-symbols/icons/files";
import {
  Box,
  Boxes,
  Cuboid,
  Pyramid,
  ScatterChart,
  Torus,
  FileSpreadsheet,
  Folder,
  FolderOpen,
  Layers3,
  Presentation,
  Shapes,
  Triangle,
} from "lucide-react";
import { fileExtension } from "@socrates/core";

type Icon = ComponentType<ComponentProps<"svg">>;
const extensions = new Map<string, Icon>();
for (const [keys, icon] of [
  ["js mjs cjs", Js],
  ["ts mts cts", TypeScript],
  ["jsx", Reactjs],
  ["tsx", Reactts],
  ["vue", Vue],
  ["css less", CodeBlue],
  ["sass scss", Sass],
  ["html htm xhtml", CodePink],
  ["xml xsl plist", XML],
  ["json jsonc jsonl geojson", BracketsYellow],
  ["yaml yml", Yaml],
  ["ini cfg conf toml properties", Gear],
  ["md markdown", Markdown],
  ["mdx", MDX],
  ["txt rtf doc docx odt", Document],
  ["csv tsv", Csv],
  ["pdf", PDF],
  ["py pyw pyi", Python],
  ["lua luau", Lua],
  ["ipynb", Notebook],
  ["c", CLang],
  ["h hpp", H],
  ["cpp cc cxx mm", Cplus],
  ["cs", Csharp],
  ["rs", Rust],
  ["swift", Swift],
  ["java", Java],
  ["kt kts", Kotlin],
  ["go", Go],
  ["rb", Ruby],
  ["php", PHP],
  ["dart", Dart],
  ["sh bash zsh bat ps1 cmd fish", Shell],
  ["sql db sqlite sqlite3", Database],
  ["gql graphql", Graphql],
  ["lock", Lock],
  ["jpg jpeg jfif png bmp avif webp ico heic tif tiff tga hdr exr dds ktx ktx2", Image],
  ["gif", Gif],
  ["svg svgz", SVG],
  ["psd psb", Photoshop],
  ["otf ttf woff woff2", Font],
  ["mp3 ogg oga opus wav aac m4a flac aiff mid", Audio],
  ["mp4 mov webm ogv avi mkv m4v", Video],
  ["aep prproj", Clapper],
  ["zip", Zip],
  ["7z rar tar bz2 gz tgz xz zst", Compressed],
  ["unity", UnityScene],
  ["prefab", UnityPrefab],
  ["asset meta", UnityAsset],
  ["shader glsl hlsl vert frag wgsl usf ush", UnityShader],
] as const)
  for (const ext of keys.split(" ")) extensions.set(ext, icon);

const names = new Map<string, Icon>([
  ["readme.md", Readme],
  ["license", License],
  ["license.md", License],
  ["dockerfile", Docker],
  ["docker-compose.yml", Docker],
  [".gitignore", Git],
  [".gitattributes", Git],
  ["cmakelists.txt", CMake],
  ["package.json", NPM],
  ["bun.lock", Bun],
  ["bun.lockb", Bun],
  ["vite.config.ts", Vite],
  [".editorconfig", EditorConfig],
  ["eslint.config.js", Eslint],
  [".prettierrc", Prettier],
  [".babelrc", Babel],
  ["biome.json", Biome],
]);
export function FileIcon({
  path,
  folder = false,
  expanded = false,
}: {
  path: string;
  folder?: boolean;
  expanded?: boolean;
}) {
  const ext = fileExtension(path);
  const name = path.split("/").pop()?.toLowerCase() ?? "";
  if (folder) {
    const EntryIcon = expanded ? FolderOpen : Folder;
    return <EntryIcon aria-hidden size={16} className="fx-folder" />;
  }
  const EntryIcon = names.get(name) ?? extensions.get(ext);
  if (EntryIcon) return <EntryIcon aria-hidden width={17} height={17} />;
  const [Glyph, color] = /^(glb|gltf|usd|usda|usdc|usdz|abc|3mf|dae|3ds)$/.test(ext)
    ? [Boxes, "#6e86ee"]
    : ext === "stl"
      ? [Pyramid, "#3983c5"]
      : ext === "ply"
        ? [ScatterChart, "#9670d9"]
        : ext === "fbx"
          ? [Cuboid, "#2698ab"]
          : ext === "obj"
            ? [Box, "#29a294"]
            : /^(step|stp|dxf|dwg|iges|ifc)$/.test(ext)
              ? [Box, "#29a294"]
              : /^(blend|blend1)$/.test(ext)
                ? [Torus, "#e98536"]
                : /^(uasset|umap|uproject|uplugin)$/.test(ext)
                  ? [Layers3, "#538cc8"]
                  : /^(max|c4d|ma|mb|spp|ztl|vdb|sbsar|hip|hiplc|hda)$/.test(ext)
                    ? [Shapes, "#af7cdc"]
                    : /^(ppt|pptx|odp)$/.test(ext)
                      ? [Presentation, "#dd764a"]
                      : /^(xls|xlsx|ods)$/.test(ext)
                        ? [FileSpreadsheet, "#229a76"]
                        : name.startsWith("cmake")
                          ? [Triangle, "#e98536"]
                          : [Document, undefined];
  return <Glyph aria-hidden width={16} height={16} color={color} />;
}
