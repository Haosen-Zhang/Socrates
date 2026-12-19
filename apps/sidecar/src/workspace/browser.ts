import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  opendirSync,
  readSync,
  realpathSync,
  type BigIntStats,
} from "node:fs";
import { join } from "node:path";
import {
  fileExtension,
  isUnsupportedAsset,
  previewByteLimits,
  previewFormat,
  type WorkspaceDirectoryListing,
  type WorkspaceFilePreview,
} from "@socrates/core";
import { imageSize } from "image-size";
import { openPinnedWorkspaceEntry, withPinnedWorkspaceParent } from "./native-fs";
import { isSecretWorkspacePath, WorkspacePathPolicy, type WorkspaceDirectoryEntry } from "./path-policy";

const DEFAULT_LIMIT = 500;

// Do not accept ambiguous spellings (including Windows device names, ADS,
// short-name aliases and trailing dots). Keep the same rules for tree/actions.
function safeName(input: string) {
  return (
    !isSecretWorkspacePath(input) &&
    !/[:\\\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(input) &&
    !input.split("/").some((p) => /[. ]$|~\d|^(?:nul|aux|con|prn|com\d|lpt\d)(?:\.|$)/i.test(p))
  );
}

function entry(policy: WorkspacePathPolicy, input: string) {
  if (!safeName(input)) throw Error("workspace_preview_denied");
  const { absolutePath, relativePath } = policy.resolveExisting(input);
  if (
    input !== relativePath ||
    absolutePath !== join(policy.canonicalRoot, input).normalize("NFC") ||
    realpathSync(policy.canonicalRoot).normalize("NFC") !== policy.canonicalRoot
  )
    throw Error("workspace_path_changed");
  const info = lstatSync(absolutePath, { bigint: true });
  if (!info.isDirectory() && !(info.isFile() && info.nlink === 1n)) throw Error("workspace_preview_denied");
  return { absolutePath, info };
}

export function browserPolicy(canonicalPath: string) {
  const policy = new WorkspacePathPolicy(canonicalPath);
  if (policy.canonicalRoot !== canonicalPath) throw Error("workspace_path_changed");
  return policy;
}

export function resolveBrowserPath(policy: WorkspacePathPolicy, input: string) {
  return entry(policy, input).absolutePath;
}

function same(before: BigIntStats, after: BigIntStats) {
  if (
    before.dev !== after.dev ||
    before.ino !== after.ino ||
    before.mode !== after.mode ||
    before.nlink !== after.nlink ||
    before.size !== after.size ||
    before.ctimeNs !== after.ctimeNs ||
    before.mtimeNs !== after.mtimeNs
  )
    throw Error("workspace_path_changed");
}

function portableListing(directory: string, limit: number) {
  const entries: WorkspaceDirectoryEntry[] = [];
  const handle = opendirSync(directory);
  try {
    for (let i = 0; i <= limit; i++) {
      const item = handle.readSync();
      if (!item) return { entries, truncated: false };
      if (i === limit) break;
      if (item.isSymbolicLink() || !safeName(item.name)) continue;
      try {
        const stat = lstatSync(join(directory, item.name));
        if (stat.isDirectory()) entries.push({ name: item.name, kind: "directory" });
        else if (stat.isFile() && stat.nlink === 1) entries.push({ name: item.name, kind: "file" });
      } catch {
        // Entries can vanish between readdir and lstat.
      }
    }
    return { entries, truncated: true };
  } finally {
    handle.closeSync();
  }
}

export function listWorkspaceDirectory(
  policy: WorkspacePathPolicy,
  input: string,
  maxEntries = DEFAULT_LIMIT,
): WorkspaceDirectoryListing {
  const limit = Math.max(1, Math.min(maxEntries, DEFAULT_LIMIT));
  const { absolutePath, info } = entry(policy, input);
  if (!info.isDirectory()) throw Error("workspace_not_directory");
  const listed =
    process.platform === "darwin" ? policy.listDirectory(input || ".", limit) : portableListing(absolutePath, limit);
  same(info, entry(policy, input).info);
  const entries = listed.entries
    .filter((e) => safeName(e.name))
    .map((e) => ({ ...e, relativePath: [input, e.name].filter(Boolean).join("/") }))
    .sort((left, right) =>
      left.kind === right.kind
        ? left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" })
        : left.kind === "directory"
          ? -1
          : 1,
    );
  return { path: input, entries, truncated: listed.truncated };
}

function checkImage(bytes: Buffer, extension: string) {
  try {
    const { width, height, type, images } = imageSize(bytes);
    const expected = extension === "jpeg" || extension === "jfif" ? "jpg" : extension;
    if (!(type === expected || (expected === "avif" && type === "heif"))) throw Error();
    for (const size of [{ width, height }, ...(images ?? [])]) {
      if (
        !(
          size.width > 0 &&
          size.height > 0 &&
          size.width <= 8192 &&
          size.height <= 8192 &&
          size.width * size.height <= 16 * 1024 * 1024
        )
      )
        throw Error();
    }
  } catch {
    throw Error("workspace_image_invalid");
  }
}

// Unlike a tool read, a preview must never hash the tail of a huge file.
// Never expose a general binary-file endpoint or serve active types as HTTP.
export function readWorkspacePreview(policy: WorkspacePathPolicy, path: string): WorkspaceFilePreview | Buffer<ArrayBuffer> {
  const { absolutePath, info } = entry(policy, path);
  if (!info.isFile()) throw Error("workspace_not_file");
  const { kind } = previewFormat(path);
  const limit = previewByteLimits[kind];
  if (kind !== "text" && info.size > BigInt(limit)) throw Error("workspace_preview_too_large");
  if (isUnsupportedAsset(path)) throw Error("workspace_model_invalid");
  const byteSize = Number(info.size);
  const truncated = byteSize > limit;
  const read = (fd: number) => {
    try {
      same(info, fstatSync(fd, { bigint: true }));
      const bytes = Buffer.alloc(Math.min(limit, byteSize));
      for (let offset = 0; offset < bytes.length; ) {
        const n = readSync(fd, bytes, offset, bytes.length - offset, offset);
        if (!n) throw Error("workspace_path_changed");
        offset += n;
      }
      same(info, fstatSync(fd, { bigint: true }));
      same(info, entry(policy, path).info);
      return bytes;
    } finally {
      closeSync(fd);
    }
  };
  const flags = constants.O_RDONLY | (constants.O_NONBLOCK ?? 0);
  const bytes =
    process.platform === "darwin"
      ? withPinnedWorkspaceParent(policy.canonicalRoot, path, (parent, name) =>
          read(openPinnedWorkspaceEntry(parent, name, flags)),
        )
      : read(openSync(absolutePath, flags | (constants.O_NOFOLLOW ?? 0)));
  if (kind === "image") checkImage(bytes, fileExtension(path));
  if (kind !== "text") return bytes;
  if (bytes.includes(0)) throw Error("workspace_binary_file");
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: truncated });
    return { relativePath: path, text, byteSize, truncated };
  } catch {
    throw Error("workspace_non_utf8_file");
  }
}
