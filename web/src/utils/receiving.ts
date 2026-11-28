import type {
  ReceivingOrderStatus,
  ReceivingRecord,
  ReceivingRecordLine,
  ReceivingRecordStatus,
} from "../types/receiving";

export function getLineStats(line: ReceivingRecordLine) {
  let totalBoxes = 0;
  let receivedBoxes = 0;
  let shortBoxes = 0;
  let expectedPairs = 0;
  let actualPairs = 0;
  for (const box of line.boxes) {
    totalBoxes += 1;
    expectedPairs += box.expectedPairs;
    actualPairs += box.actualPairs;
    if (box.received) {
      receivedBoxes += 1;
      if (box.actualPairs < box.expectedPairs) {
        shortBoxes += 1;
      }
    }
  }
  return {
    totalBoxes,
    receivedBoxes,
    missingBoxes: totalBoxes - receivedBoxes,
    shortBoxes,
    expectedPairs,
    actualPairs,
  };
}

export function getLineStatus(
  line: ReceivingRecordLine,
  record: Pick<ReceivingRecord, "cancelled" | "shippedOrderIds" | "shippedDetailIds">,
  orderId: number,
): ReceivingOrderStatus {
  if (record.cancelled) return "已取消";
  if (
    record.shippedDetailIds?.includes(line.orderDetailId ?? 0) ||
    record.shippedOrderIds.includes(orderId)
  )
    return "已开单";
  const stats = getLineStats(line);
  if (!stats.totalBoxes || stats.missingBoxes) return "缺箱";
  if (stats.shortBoxes) return "未满";
  if (line.readyToShip === false) return "待核对";
  return "已齐套";
}

export function hasRecordReceipt(line: ReceivingRecordLine) {
  return line.receivedInRecord ?? line.boxes.some((box) => box.received);
}

export function getRecordStats(record: ReceivingRecord) {
  const orderIds = new Set(record.orders.map((order) => order.orderId));
  const shippedOrderCount = record.shippedOrderIds.filter((id) => orderIds.has(id)).length;
  const lines = record.orders.flatMap((order) => order.lines.filter(hasRecordReceipt));
  const shippedLineCount = record.orders
    .flatMap((order) =>
      order.lines
        .filter(hasRecordReceipt)
        .map((line) => getLineStatus(line, record, order.orderId)),
    )
    .filter((status) => status === "已开单").length;
  return {
    lineCount: lines.length,
    shippedLineCount,
    orderCount: record.orders.length,
    receivedBoxCount: record.receivedBoxCount,
    receivedPairs: record.receivedPairs,
    shortBoxCount: record.shortBoxCount,
    shippedOrderCount,
  };
}

export function getRecordStatus(record: ReceivingRecord): ReceivingRecordStatus {
  if (record.cancelled) return "已取消";
  const stats = getRecordStats(record);
  if (stats.lineCount > 0 && stats.shippedLineCount === stats.lineCount) {
    return "已完成";
  }
  if (stats.shippedLineCount > 0) {
    return "部分开单";
  }
  return "待开单";
}

export function orderStatusColor(status: ReceivingOrderStatus) {
  if (status === "已取消") return "default";
  if (status === "待核对") return "red";
  if (status === "已齐套") {
    return "green";
  }
  if (status === "未满") {
    return "orange";
  }
  if (status === "缺箱") {
    return "red";
  }
  return "blue";
}

export function recordStatusColor(status: ReceivingRecordStatus) {
  if (status === "已取消") return "default";
  if (status === "已完成") {
    return "green";
  }
  if (status === "部分开单") {
    return "orange";
  }
  return "blue";
}
