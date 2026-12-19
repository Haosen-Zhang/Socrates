/** Terminate CPU work on selection changes, close, refresh and timeout. */
export function workerJob<T>(start: () => Worker, input: unknown, signal: AbortSignal, timeout = 5000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = start();
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      worker.terminate();
    };
    const fail = (reason: string) => {
      finish();
      reject(Error(reason));
    };
    const abort = () => fail("workspace_preview_aborted");
    const timer = setTimeout(() => fail("workspace_preview_timeout"), timeout);
    signal.addEventListener("abort", abort, { once: true });
    worker.onerror = () => fail("workspace_preview_invalid");
    worker.onmessageerror = () => fail("workspace_preview_invalid");
    worker.onmessage = ({ data }: MessageEvent<{ error?: string; result: T }>) => {
      if (data.error) fail(data.error);
      else {
        finish();
        resolve(data.result);
      }
    };
    try {
      worker.postMessage(input);
    } catch {
      fail("workspace_preview_invalid");
    }
  });
}
