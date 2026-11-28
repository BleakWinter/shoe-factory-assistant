import request from "../utils/request";
import type {
  OrderRecord,
  OrderRecordDetail,
  OrderPackingDetail,
  PageResponse,
} from "../types/order";
import type {
  ReceivedLine,
  ReceivedLineQuery,
  ReceivingRecord,
  ReceivingRecordQueryParams,
} from "../types/receiving";

export interface ReceivingShippingDraft {
  recordId: number;
  recordNo: string;
  recordIds: number[];
  orderIds: number[];
  detailIds: number[];
  orders: OrderRecord[];
  details: OrderRecordDetail[];
  packingDetails: OrderPackingDetail[];
}
export async function fetchReceivingRecords(params: ReceivingRecordQueryParams) {
  const { data } = await request.get<PageResponse<ReceivingRecord>>("/receiving-records", {
    params,
  });
  return data;
}
export async function fetchReceivingRecord(id: number) {
  const { data } = await request.get<ReceivingRecord>(`/receiving-records/${id}`);
  return data;
}
export async function markReceivingRecordBoxFull(
  recordId: number,
  orderId: number,
  _lineId: string,
  cartonNo: string,
) {
  const { data } = await request.put<ReceivingRecord>(`/receiving-records/${recordId}/boxes/fill`, {
    orderId,
    cartonNo,
  });
  return data;
}
export async function fetchReceivingShippingDraft(recordId: number, detailIds: number[]) {
  const { data } = await request.post<ReceivingShippingDraft>(
    `/receiving-records/${recordId}/shipping-draft`,
    { detailIds },
  );
  return data;
}

export async function cancelReceivingRecord(id: number) {
  const { data } = await request.post<ReceivingRecord>(`/receiving-records/${id}/cancel`);
  return data;
}

export async function fetchReceivedLines(params: ReceivedLineQuery) {
  const { data } = await request.get<PageResponse<ReceivedLine>>("/receiving-lines", { params });
  return data;
}
export async function fetchReceivedLinesDraft(detailIds: number[]) {
  const { data } = await request.post<ReceivingShippingDraft>("/receiving-lines/shipping-draft", {
    detailIds,
  });
  return data;
}
