/** Keep clipboard.write in the user event on WebKit. Path validation and
 * transcript extraction may finish later. Never write a placeholder if either fails. */
export async function copyText(source: string | Promise<string>): Promise<boolean> {
  if (typeof source !== "string" && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    const contents = source.then((text) => new Blob([text], { type: "text/plain" }));
    // Older engines can throw before accepting a Promise-valued ClipboardItem.
    void contents.catch(() => {});
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": contents })]);
      return true;
    } catch {
      // A source failure must still reach the caller. Only retry with actual validated text.
    }
  }
  const text = typeof source === "string" ? source : await source;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (typeof document === "undefined") return false;
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.pointerEvents = "none";
    document.body.appendChild(ta);
    try {
      ta.select();
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      ta.remove();
    }
  }
}
