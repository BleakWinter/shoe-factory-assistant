const PRINT_DOCUMENT = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>汇总图打印</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  html, body { margin: 0; padding: 0; }
  body { width: 276mm; display: flex; justify-content: center; align-items: flex-start; }
  img { display: block; width: auto; height: auto; max-width: 276mm; max-height: 189mm; object-fit: contain; }
</style></head><body></body></html>`;

/** 打印当前图片快照，使用独立 URL，避免预览关闭后图片被释放。 */
export function printImage(blob: Blob, title: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.title = "汇总图打印";
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:fixed;left:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
    const imageUrl = URL.createObjectURL(blob);
    let finished = false;
    let printWindow: Window | null = null;

    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      signal.removeEventListener("abort", abort);
      printWindow?.removeEventListener("afterprint", afterPrint);
      frame.remove();
      URL.revokeObjectURL(imageUrl);
      if (error) reject(error); else resolve();
    };
    const abort = () => finish(new DOMException("打印已取消", "AbortError"));
    const afterPrint = () => finish();
    frame.onload = () => {
      if (finished) return;
      printWindow = frame.contentWindow;
      const doc = frame.contentDocument;
      if (!printWindow || !doc) {
        finish(new Error("无法打开打印窗口，请重试"));
        return;
      }
      doc.title = title;
      const image = doc.createElement("img");
      image.alt = "未出货尺码汇总图";
      image.src = imageUrl;
      doc.body.appendChild(image);
      void image.decode().then(() => {
        if (finished || !printWindow) return;
        printWindow.addEventListener("afterprint", afterPrint, { once: true });
        printWindow.focus();
        printWindow.print();
      }).catch(() => finish(new Error("汇总图片加载或打印失败，请重新生成后再试")));
    };
    frame.onerror = () => finish(new Error("打印页面加载失败，请重试"));
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener("abort", abort, { once: true });
    frame.srcdoc = PRINT_DOCUMENT;
    document.body.appendChild(frame);
  });
}
