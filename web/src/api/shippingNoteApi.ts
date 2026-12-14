import request from "../utils/request";
import type {
  PageResponse,
  ShippingNoteCreatePayload,
  ShippingNoteGeneratedSummary,
  ShippingNoteQueryParams,
  ShippingNoteTask,
  ShippingNoteTaskQueryParams,
  ShippingNoteUpdatePayload,
} from "../types/order";

function normalizePage<T>(
  data: PageResponse<T> | T[] | { records?: T[]; total?: number },
  page = 1,
  size = 20,
): PageResponse<T> {
  if (Array.isArray(data)) {
    return { records: data, total: data.length, page, size };
  }
  return {
    records: data.records || [],
    total: data.total || data.records?.length || 0,
    page,
    size,
  };
}

export async function createShippingNoteTask(payload: ShippingNoteCreatePayload) {
  const { data } = await request.post<ShippingNoteTask>("/shipping-note-tasks", payload);
  return data;
}

export async function fetchShippingNoteTasks(params: ShippingNoteTaskQueryParams) {
  const { data } = await request.get<
    PageResponse<ShippingNoteTask> | ShippingNoteTask[] | { records?: ShippingNoteTask[]; total?: number }
  >("/shipping-note-tasks", { params });

  return normalizePage(data, params.page, params.size);
}

export async function fetchShippingNoteTask(id: number, signal?: AbortSignal) {
  const { data } = await request.get<ShippingNoteTask>(`/shipping-note-tasks/${id}`, { signal });
  return data;
}

export async function fetchShippingNoteGeneratedSummary(orderIds: number[]) {
  if (orderIds.length === 0) {
    return { generatedDetailIds: [], fullyGeneratedOrderIds: [] };
  }
  const { data } = await request.get<ShippingNoteGeneratedSummary>("/shipping-note-tasks/generated-summary", {
    params: { orderIds: orderIds.join(",") },
  });
  return {
    generatedDetailIds: data?.generatedDetailIds || [],
    fullyGeneratedOrderIds: data?.fullyGeneratedOrderIds || [],
  };
}

export async function updateShippingNoteTask(id: number, payload: ShippingNoteUpdatePayload) {
  const { data } = await request.put<ShippingNoteTask>(`/shipping-note-tasks/${id}`, payload);
  return data;
}

export async function deleteShippingNoteTask(id: number) {
  await request.delete(`/shipping-note-tasks/${id}`);
}

export async function returnShippingLine(id: number, sourceDetailId: number, expectedItemCount: number, reason: string) {
  const { data } = await request.post<ShippingNoteTask>(`/shipping-note-tasks/${id}/rework`, {
    sourceDetailId, expectedItemCount, reason,
  });
  return data;
}

export const createShippingNote = createShippingNoteTask;
export const fetchShippingNotes = fetchShippingNoteTasks as (params: ShippingNoteQueryParams) => Promise<PageResponse<ShippingNoteTask>>;

export async function fetchOrderStyleShipments(
  params: { key: string; orderNo?: string; customerId?: number; page: number; size: number },
  signal?: AbortSignal,
) {
  const { data } = await request.get<PageResponse<ShippingNoteTask>>("/orders/styles/shipping-notes", {
    params,
    signal,
  });
  return data;
}
