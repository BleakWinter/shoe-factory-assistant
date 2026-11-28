import request from "../utils/request";
import type { PrintPreview, PrintTask } from "../types/order";

function normalizeList<T>(data: T[] | { records?: T[]; list?: T[] }): T[] {
  if (Array.isArray(data)) {
    return data;
  }
  return data.records || data.list || [];
}

export async function fetchPrintTasks() {
  const { data } = await request.get<
    PrintTask[] | { records?: PrintTask[]; list?: PrintTask[] }
  >("/print-tasks");
  return normalizeList(data);
}

export async function generatePrintTaskPreview(id: number) {
  const { data } = await request.post<PrintPreview>(`/print-tasks/${id}/preview`);
  return data;
}

export async function regeneratePrintTaskPreview(id: number) {
  const { data } = await request.post<PrintPreview>(`/print-tasks/${id}/preview/regenerate`);
  return data;
}

export async function markPrintTaskPrinted(id: number) {
  const { data } = await request.patch<PrintTask>(`/print-tasks/${id}/printed`);
  return data;
}

export async function downloadPrintTaskOriginal(id: number, signal?: AbortSignal) {
  const response = await request.get<Blob>(`/print-tasks/${id}/original`, {
    responseType: "blob",
    signal,
  });
  const header = response.headers["content-disposition"] as string | undefined;
  const encoded = header?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const plain = header?.match(/filename="([^"]*)"/i)?.[1];
  let filename = plain || `订单原稿-${id}.xlsx`;
  if (encoded) {
    try { filename = decodeURIComponent(encoded); } catch { /* Use the fallback filename. */ }
  }
  if (!response.data.size) throw new Error("原始 Excel 文件为空，请重新上传订单");
  return { blob: response.data, filename };
}
