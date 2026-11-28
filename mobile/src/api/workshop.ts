import type { Order, ReceivingRecord, SessionBox } from "../types";

interface ServerBox {
  id: number;
  cartonNo: string;
  expectedPairs: number;
  actualPairs: number;
  received: boolean;
  shortReason?: string;
  receivedAt?: string;
  receivedRecordId?: number;
}
interface ServerOrder {
  orderId: number;
  orderNo: string;
  customerName?: string;
  lines: { developmentNo: string; boxes: ServerBox[] }[];
}
interface ServerRecord {
  id: number;
  recordNo: string;
  operator?: string;
  finishedAt: string;
  receivedBoxCount: number;
  receivedPairs: number;
  shortBoxCount: number;
  shippedOrderIds: number[];
  cancelled?: boolean;
  cancellable?: boolean;
  orders: ServerOrder[];
}
interface Page<T> {
  records: T[];
  total: number;
}
async function request<T>(
  url: string,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
): Promise<T> {
  const response = await fetch(`/api${url}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const result = (await response.json()) as { success: boolean; message?: string; data: T };
  if (!response.ok || !result.success) throw new Error(result.message || "请求失败");
  return result.data;
}
async function allPages<T>(url: string): Promise<T[]> {
  const result: T[] = [];
  for (let page = 1; ; page++) {
    const data = await request<Page<T>>(`${url}?page=${page}&size=100`);
    result.push(...data.records);
    if (result.length >= data.total || !data.records.length) return result;
  }
}
function toRecord(record: ServerRecord): ReceivingRecord {
  const orders = record.orders.map((order) => {
    const boxes = order.lines.flatMap((line) => line.boxes);
    const missingBoxes = boxes.filter((box) => !box.received).length;
    const shortBoxes = boxes.filter(
      (box) => box.received && box.actualPairs < box.expectedPairs,
    ).length;
    return {
      id: order.orderId,
      no: order.orderNo,
      customer: order.customerName || "",
      totalBoxes: boxes.length,
      receivedBoxes: boxes.filter((box) => box.received).length,
      missingBoxes,
      shortBoxes,
      complete:
        boxes.length > 0 &&
        !missingBoxes &&
        !shortBoxes &&
        order.lines.every((line) => line.boxes.length > 0),
      shipped: record.shippedOrderIds.includes(order.orderId),
      lines: order.lines.map((line) => ({
        dev: line.developmentNo,
        total: line.boxes.length,
        rec: line.boxes.filter((box) => box.received).length,
        short: line.boxes.filter((box) => box.received && box.actualPairs < box.expectedPairs)
          .length,
        missing: line.boxes.filter((box) => !box.received).map((box) => box.cartonNo),
        boxes: line.boxes
          .filter((box) => box.receivedRecordId === record.id)
          .map((box) => ({
            no: box.cartonNo,
            exp: box.expectedPairs,
            act: box.actualPairs,
            reason: box.shortReason || "",
            receivedAt: box.receivedAt,
          })),
      })),
    };
  });
  return {
    id: String(record.id),
    no: record.recordNo,
    cancellable: record.cancellable ?? (!record.cancelled && !record.shippedOrderIds.length),
    status: record.cancelled
      ? "已取消"
      : record.shippedOrderIds.length === orders.length && orders.length > 0
        ? "已完成"
        : record.shippedOrderIds.length
          ? "部分开单"
          : "待开单",
    time: record.finishedAt.replace("T", " ").slice(0, 16),
    boxCount: record.receivedBoxCount,
    pairs: record.receivedPairs,
    shortCount: record.shortBoxCount,
    completeOrders: record.cancelled ? 0 : orders.filter((order) => order.complete).length,
    missingOrders: record.cancelled ? 0 : orders.filter((order) => order.missingBoxes > 0).length,
    shortOrders: record.cancelled
      ? 0
      : orders.filter((order) => !order.missingBoxes && order.shortBoxes > 0).length,
    shippedOrderIds: record.shippedOrderIds,
    orders,
  };
}
export async function loadWorkshop() {
  const [orders, records] = await Promise.all([
    allPages<Order>("/workshop/orders"),
    allPages<ServerRecord>("/receiving-records"),
  ]);
  return { orders, records: records.map(toRecord) };
}
export async function submitReceipt(requestId: string, boxes: SessionBox[], operator: string) {
  return toRecord(
    await request<ServerRecord>("/receiving-records", {
      requestId,
      operator,
      boxes: boxes.map((box) => ({
        orderId: box.orderId,
        cartonNo: box.boxNo,
        actualPairs: box.actualPairs,
        shortReason: box.shortReason,
      })),
    }),
  );
}
export async function cancelReceipt(recordId: string) {
  return toRecord(
    await request<ServerRecord>(
      `/receiving-records/${encodeURIComponent(recordId)}/cancel`,
      undefined,
      "POST",
    ),
  );
}
export function applySession(orders: Order[], session: SessionBox[]): Order[] {
  return orders.map((order) => ({
    ...order,
    lines: order.lines.map((line) => ({
      ...line,
      boxes: line.boxes.map((box) => {
        const pending = session.find((item) => item.orderId === order.id && item.boxNo === box.no);
        return pending && !box.receivedAt
          ? {
              ...box,
              act: pending.actualPairs,
              reason: pending.shortReason,
              receivedAt: "本次待提交",
            }
          : box;
      }),
    })),
  }));
}
