import { existsSync, readdirSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { homedir } from "node:os";

type Program = "codex" | "agy" | "blender" | "UnrealEditor";
// No shell, file associations, current project search or renderer-supplied executables.
export function program(name: Program, platform = process.platform, env = process.env): string | null {
  const windows = platform === "win32";
  const filename = windows ? name + ".exe" : name;
  const root = env.ProgramFiles || "C:\\Program Files";
  const home = homedir();
  const candidates = [env["SOCRATES_" + name.toUpperCase() + "_BIN"]];
  if (windows) {
    const dirs = [join(home, ".local", "bin"), join(home, ".agy", "bin")];
    const npm = join(env.APPDATA ?? join(home, "AppData", "Roaming"), "npm", "node_modules", "@openai", "codex");
    const target = (process.arch === "arm64" ? "aarch64" : "x86_64") + "-pc-windows-msvc";
    if (name === "codex")
      for (const dir of [npm, join(npm, "node_modules", "@openai", "codex-win32-" + process.arch)]) {
        dirs.push(join(dir, "vendor", target, "codex"));
      }
    if (name === "blender") {
      const folder = join(root, "Blender Foundation");
      if (existsSync(folder))
        dirs.push(
          ...readdirSync(folder)
            .filter((d) => /^Blender \d/.test(d))
            .sort()
            .reverse()
            .map((d) => join(folder, d)),
        );
    }
    if (name === "UnrealEditor") dirs.push(join(root, "Epic Games", "UE_5.5", "Engine", "Binaries", "Win64"));
    candidates.push(...dirs.map((d) => join(d, filename)));
  } else {
    candidates.push(
      ...[
        join(home, ".local/bin"),
        join(home, ".agy/bin"),
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/Applications/Blender.app/Contents/MacOS",
        "/Users/Shared/Epic Games/UE_5.5/Engine/Binaries/Mac",
        "/Users/Shared/Epic Games/UE_5.5/Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS",
      ].map((d) => join(d, filename)),
    );
  }
  candidates.push(
    ...(env.PATH ?? "")
      .split(windows ? ";" : ":")
      .filter(isAbsolute)
      .map((d) => join(d, filename)),
  );
  return candidates.find((p) => p && isAbsolute(p) && (!windows || /\.exe$/i.test(p)) && existsSync(p)) ?? null;
}

export function subprocessEnv(): NodeJS.ProcessEnv {
  const keys = [
    "PATH",
    "HOME",
    "USER",
    "USERPROFILE",
    "LOCALAPPDATA",
    "APPDATA",
    "SystemRoot",
    "TEMP",
    "TMP",
    "TMPDIR",
    "LANG",
    "LC_ALL",
    "ProgramFiles",
    "WINDIR",
    "SYSTEMDRIVE",
    "XDG_RUNTIME_DIR",
  ];
  return Object.fromEntries(keys.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
}
