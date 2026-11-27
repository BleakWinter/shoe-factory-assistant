import type {
  ReceivingOrderStatus,
  ReceivingRecord,
  ReceivingRecordLine,
  ReceivingRecordOrder,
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

export function getOrderStats(order: ReceivingRecordOrder) {
  let totalBoxes = 0;
  let receivedBoxes = 0;
  let shortBoxes = 0;
  let missingBoxes = 0;
  let expectedPairs = 0;
  let actualPairs = 0;
  for (const line of order.lines) {
    const stats = getLineStats(line);
    totalBoxes += stats.totalBoxes;
    receivedBoxes += stats.receivedBoxes;
    shortBoxes += stats.shortBoxes;
    missingBoxes += stats.missingBoxes;
    expectedPairs += stats.expectedPairs;
    actualPairs += stats.actualPairs;
  }
  return { totalBoxes, receivedBoxes, shortBoxes, missingBoxes, expectedPairs, actualPairs };
}

export function getOrderStatus(
  order: ReceivingRecordOrder,
  shippedOrderIds: number[],
): ReceivingOrderStatus {
  if (shippedOrderIds.includes(order.orderId)) {
    return "已开单";
  }
  const stats = getOrderStats(order);
  if (stats.missingBoxes > 0) {
    return "缺箱";
  }
  if (stats.shortBoxes > 0) {
    return "未满";
  }
  return "已齐套";
}

export function getRecordStats(record: ReceivingRecord) {
  let receivedBoxCount = 0;
  let receivedPairs = 0;
  let shortBoxCount = 0;
  for (const order of record.orders) {
    const stats = getOrderStats(order);
    receivedBoxCount += stats.receivedBoxes;
    receivedPairs += stats.actualPairs;
    shortBoxCount += stats.shortBoxes;
  }
  const orderIds = new Set(record.orders.map((order) => order.orderId));
  const shippedOrderCount = record.shippedOrderIds.filter((id) => orderIds.has(id)).length;
  return {
    orderCount: record.orders.length,
    receivedBoxCount,
    receivedPairs,
    shortBoxCount,
    shippedOrderCount,
  };
}

export function getRecordStatus(record: ReceivingRecord): ReceivingRecordStatus {
  const stats = getRecordStats(record);
  if (stats.orderCount > 0 && stats.shippedOrderCount === stats.orderCount) {
    return "已完成";
  }
  if (stats.shippedOrderCount > 0) {
    return "部分开单";
  }
  return "待开单";
}

export function orderStatusColor(status: ReceivingOrderStatus) {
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
  if (status === "已完成") {
    return "green";
  }
  if (status === "部分开单") {
    return "orange";
  }
  return "blue";
}
