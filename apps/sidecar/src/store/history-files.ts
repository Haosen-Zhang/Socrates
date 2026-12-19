import { dlopen, FFIType, ptr } from "bun:ffi";
import { closeSync, constants, fsyncSync, openSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, toNamespacedPath } from "node:path";

// Win32 does not offer POSIX directory fsync. Flush new files through a
// writable handle, then publish their names with a synchronous, same-volume
// move. The same rule applies to staging and restoring a session directory.
const windows =
  process.platform === "win32"
    ? dlopen("kernel32.dll", {
        MoveFileExW: { args: [FFIType.ptr, FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
        GetLastError: { args: [], returns: FFIType.u32 },
      })
    : null;

export function moveHistoryEntry(from: string, to: string) {
  if (!windows) return renameSync(from, to);
  if (from.includes("\0") || to.includes("\0")) throw Error("history_path_invalid");
  const source = Buffer.from(toNamespacedPath(from) + "\0", "utf16le");
  const target = Buffer.from(toNamespacedPath(to) + "\0", "utf16le");
  const MOVEFILE_WRITE_THROUGH = 0x08; // No replacement or cross-volume copies.
  if (!windows.symbols.MoveFileExW(ptr(source), ptr(target), MOVEFILE_WRITE_THROUGH))
    throw Error("history_move_failed_" + windows.symbols.GetLastError());
}

export function syncHistoryDirectory(path: string) {
  if (windows) return; // Windows publications use MOVEFILE_WRITE_THROUGH above.
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY);
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

export function createHistoryFile(path: string, contents: Uint8Array | string) {
  const temp = windows ? join(dirname(path), ".pending-" + crypto.randomUUID()) : path;
  const fd = openSync(temp, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, contents);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (windows) moveHistoryEntry(temp, path);
    else syncHistoryDirectory(dirname(path));
  } catch (error) {
    if (windows) rmSync(temp, { force: true });
    throw error;
  }
}
