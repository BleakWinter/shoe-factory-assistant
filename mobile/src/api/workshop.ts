import type { Order, ReceivingRecord, RecordStatusFilter, SessionBox } from "../types";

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
  lines: {
    id?: string;
    developmentNo: string;
    orderDetailId?: number;
    readyToShip?: boolean;
    receivedInRecord?: boolean;
    boxes: ServerBox[];
  }[];
}
interface ServerRecord {
  reworks?: ReceivingRecord["reworks"];
  id: number;
  recordNo: string;
  operator?: string;
  finishedAt: string;
  receivedBoxCount: number;
  receivedPairs: number;
  shortBoxCount: number;
  shippedOrderIds: number[];
  shippedDetailIds?: number[];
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
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api${url}`, {
    method,
    signal,
    ...(body === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const result = (await response.json()) as { success: boolean; message?: string; data: T };
  if (!response.ok || !result.success) throw new Error(result.message || "请求失败");
  return result.data;
}
function toRecord(record: ServerRecord): ReceivingRecord {
  const sourceOrders = record.orders
    .map((order) => ({
      ...order,
      lines: order.lines.filter(
        (line) => line.receivedInRecord ?? line.boxes.some((box) => box.received),
      ),
    }))
    .filter((order) => order.lines.length > 0);
  const isShipped = (order: ServerOrder, line: ServerOrder["lines"][number]) =>
    record.shippedOrderIds.includes(order.orderId) ||
    Boolean(record.shippedDetailIds?.includes(line.orderDetailId ?? 0));
  const shippedLines = sourceOrders.flatMap((order) =>
    order.lines.filter((line) => isShipped(order, line)),
  ).length;
  const totalLines = sourceOrders.flatMap((order) => order.lines).length;
  const orders = sourceOrders.map((order) => {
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
        order.lines.every(
          (line) => line.boxes.length > 0 && (line.readyToShip !== false || isShipped(order, line)),
        ),
      shipped: order.lines.length > 0 && order.lines.every((line) => isShipped(order, line)),
      lines: order.lines.map((line) => ({
        id: line.id,
        dev: line.developmentNo,
        shipped: isShipped(order, line),
        complete:
          line.readyToShip ??
          (line.boxes.length > 0 &&
            line.boxes.every((box) => box.received && box.actualPairs === box.expectedPairs)),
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
    reworks: record.reworks,
    cancellable: record.cancellable ?? (!record.cancelled && !record.shippedOrderIds.length),
    status: record.cancelled
      ? "已取消"
      : shippedLines === totalLines && totalLines > 0
        ? "已完成"
        : shippedLines
          ? "部分开单"
          : "待开单",
    time: record.finishedAt.replace("T", " ").slice(0, 16),
    boxCount: record.receivedBoxCount,
    pairs: record.receivedPairs,
    shortCount: record.shortBoxCount,
    shippedLineCount: shippedLines,
    unshippedLineCount: totalLines - shippedLines,
    completeOrders: record.cancelled ? 0 : orders.filter((order) => order.complete).length,
    missingOrders: record.cancelled ? 0 : orders.filter((order) => order.missingBoxes > 0).length,
    shortOrders: record.cancelled
      ? 0
      : orders.filter((order) => !order.missingBoxes && order.shortBoxes > 0).length,
    shippedOrderIds: record.shippedOrderIds,
    shippedDetailIds: record.shippedDetailIds,
    orders,
  };
}
export function fetchWorkshopOrders(
  page: number,
  keyword = "",
  includeCartons = false,
  signal?: AbortSignal,
  orderId?: number,
) {
  const params = new URLSearchParams({
    page: String(page),
    size: "20",
    keyword,
    includeCartons: String(includeCartons),
  });
  if (orderId !== undefined) params.set("orderId", String(orderId));
  return request<Page<Order>>(`/workshop/orders?${params}`, undefined, "GET", signal);
}
export async function fetchWorkshopRecords(
  page: number,
  orderId?: number,
  signal?: AbortSignal,
  status: RecordStatusFilter = "",
) {
  const params = new URLSearchParams({ page: String(page), size: "20" });
  if (orderId !== undefined) params.set("orderId", String(orderId));
  if (status) params.set("status", status);
  const data = await request<Page<ServerRecord>>(
    `/receiving-records?${params}`,
    undefined,
    "GET",
    signal,
  );
  return { records: data.records.map(toRecord), total: data.total };
}
export async function fetchWorkshopRecord(id: string, signal?: AbortSignal) {
  return toRecord(
    await request<ServerRecord>(
      `/receiving-records/${encodeURIComponent(id)}`,
      undefined,
      "GET",
      signal,
    ),
  );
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
