import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { subprocessEnv } from "./programs";

export type Packet = Record<string, any>;
export type Launch = { file: string; args: string[]; cwd: string; env?: NodeJS.ProcessEnv; timeout?: number };
export function failure(value: unknown) {
  const detail = JSON.stringify(value) ?? "";
  if (/quota|rate.limit|usage.limit|exhausted|429/i.test(detail)) return Error("studio_runtime_quota");
  if (/auth.required|unauthorized|not.logged|login.required|-32000/i.test(detail))
    return Error("studio_runtime_signed_out");
  if (/unsupported|method.not.found|invalid.params|-3260[12]/i.test(detail)) return Error("studio_runtime_unsupported");
  return Error("studio_runtime_offline");
}

/** Newline JSON-RPC with a bounded stream and no raw provider logs in the database. */
export class Rpc {
  private next = 0;
  private waiting = new Map<number, (err: Error | null, value?: Packet) => void>();
  private process: ChildProcessWithoutNullStreams;
  private terminal?: Error;
  notify: (method: string, params: Packet) => void = () => {};
  disconnect: (error: Error) => void = () => {};
  constructor(readonly launch: Launch) {
    const child = (this.process = spawn(launch.file, launch.args, {
      cwd: launch.cwd,
      env: launch.env ?? subprocessEnv(),
      shell: false,
      windowsHide: true,
      stdio: "pipe",
    }));
    child.stderr.resume();
    child.on("error", () => this.close(Error("studio_runtime_missing")));
    child.on("close", () => this.close(Error("studio_runtime_offline")));
    child.stdin.on("error", () => this.close(Error("studio_runtime_offline")));
    let buffer = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buffer += chunk;
      if (buffer.length > 8_000_000) return this.close(Error("studio_protocol_too_large"));
      for (let i; (i = buffer.indexOf("\n")) >= 0; ) {
        const line = buffer.slice(0, i).trim();
        buffer = buffer.slice(i + 1);
        if (!line || this.terminal) continue;
        try {
          this.receive(JSON.parse(line));
        } catch {
          this.close(Error("studio_runtime_unsupported"));
        }
      }
    });
  }
  send(packet: Packet) {
    if (!this.terminal) this.process.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...packet }) + "\n");
  }
  private receive(p: Packet) {
    if (!p.method) return this.waiting.get(p.id)?.(p.error ? failure(p.error) : null, p.result);
    if (p.id == null) return this.notify(p.method, p.params ?? {});
    // The official agents can return proposals only. Host actions have a separate approval.
    if (p.method === "session/request_permission")
      this.send({ id: p.id, result: { outcome: { outcome: "cancelled" } } });
    else if (/requestApproval$/.test(p.method)) this.send({ id: p.id, result: { decision: "decline" } });
    else this.send({ id: p.id, error: { code: -32601, message: "Client capability not granted" } });
    this.notify("host/denied", { method: p.method });
  }
  call(method: string, params: Packet = {}, timeout = this.launch.timeout ?? 20000): Promise<Packet> {
    return new Promise((resolve, reject) => {
      if (this.terminal) return reject(this.terminal);
      const id = ++this.next;
      const timer = setTimeout(() => this.close(Error("studio_runtime_timeout")), timeout);
      this.waiting.set(id, (error, result) => {
        this.waiting.delete(id);
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(result ?? {});
      });
      this.send({ id, method, params });
    });
  }
  close(reason = Error("studio_runtime_closed")) {
    if (this.terminal) return;
    this.terminal = reason;
    for (const finish of this.waiting.values()) finish(reason);
    this.disconnect(reason);
    this.process.kill();
    const force = setTimeout(() => {
      if (this.process.exitCode === null && !this.process.signalCode) this.process.kill("SIGKILL");
    }, 800);
    force.unref();
  }
}
