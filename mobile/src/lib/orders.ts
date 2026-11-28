import type { Line, Order, ReceivingRecord, RecordOrder } from "../types";

export function nowTime() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

export function findOrder(orders: Order[], orderId: number) {
  return orders.find((order) => order.id === orderId);
}

export function findBox(orders: Order[], orderId: number, boxNo: string) {
  const order = findOrder(orders, orderId);
  if (!order || order.receivingError) {
    return undefined;
  }
  for (const line of order.lines) {
    const box = line.boxes.find((item) => item.no === boxNo);
    if (box) {
      return { order, line, box };
    }
  }
  return undefined;
}

export function lineStats(line: Line) {
  let expectedPairs = 0;
  let actualPairs = 0;
  let fullBoxes = 0;
  for (const box of line.boxes) {
    expectedPairs += box.exp;
    actualPairs += box.act;
    if (box.act >= box.exp) {
      fullBoxes += 1;
    }
  }
  return {
    expectedPairs,
    actualPairs,
    fullBoxes,
    totalBoxes: line.boxes.length,
    shortBoxes: line.boxes.filter((box) => box.act < box.exp),
  };
}

export function lineReceiving(line: Line) {
  let receivedBoxes = 0;
  let shortBoxes = 0;
  for (const box of line.boxes) {
    if (box.receivedAt) {
      receivedBoxes += 1;
      if (box.act < box.exp) {
        shortBoxes += 1;
      }
    }
  }
  return { totalBoxes: line.boxes.length, receivedBoxes, shortBoxes };
}

export function lineReceiveLabel(line: Line) {
  if (line.shipped) return { text: "已开单", tone: "blue" };
  const { totalBoxes, receivedBoxes, shortBoxes } = lineReceiving(line);
  if (receivedBoxes === 0) {
    return { text: "待收", tone: "gray" };
  }
  if (shortBoxes > 0) {
    return { text: "未满", tone: "red" };
  }
  if (receivedBoxes === totalBoxes) {
    return { text: "已收齐", tone: "green" };
  }
  return { text: "收货中", tone: "dark" };
}

export function orderStats(order: Order) {
  let pairs = 0;
  let totalBoxes = 0;
  let receivedBoxes = 0;
  let shortBoxes = 0;
  let missingBoxes = 0;
  for (const line of order.lines) {
    const receiving = lineReceiving(line);
    pairs += line.pairs;
    totalBoxes += receiving.totalBoxes;
    receivedBoxes += receiving.receivedBoxes;
    shortBoxes += receiving.shortBoxes;
    missingBoxes += receiving.totalBoxes - receiving.receivedBoxes;
  }
  return { pairs, totalBoxes, receivedBoxes, shortBoxes, missingBoxes };
}

export function orderStatus(order: Order, records: ReceivingRecord[]) {
  if (order.receivingError) return "待修正";
  if (order.lines.length && order.lines.every((line) => line.shipped)) return "已开单";
  if (order.lines.some((line) => line.shipped)) return "部分开单";
  const stats = orderStats(order);
  const hasLineStatus = order.lines.every((line) => line.shipped !== undefined);
  if (stats.totalBoxes === 0) return "待装箱单";
  if (
    !hasLineStatus &&
    records.some(
      (record) => record.status !== "已取消" && record.shippedOrderIds?.includes(order.id),
    )
  )
    return "已开单";
  if (stats.shortBoxes > 0) return "未满";
  if (stats.missingBoxes > 0) {
    return "待满箱";
  }
  const hasRecord = records.some(
    (record) =>
      record.status !== "已取消" &&
      record.orders.some((recordOrder) => recordOrder.id === order.id),
  );
  const hasSubmittedReceipt = order.lines.some((line) =>
    line.boxes.some((box) => box.receivedAt && box.receivedAt !== "本次待提交"),
  );
  if (hasSubmittedReceipt || (!hasLineStatus && hasRecord)) {
    return "待开单";
  }
  if (stats.shortBoxes > 0) {
    return "未满";
  }
  return "已收货";
}

export function tagTone(text: string) {
  if (text === "待开单" || text === "部分开单" || text === "已开单") {
    return "blue";
  }
  if (["已收齐", "已收货", "已齐套", "满箱"].includes(text)) {
    return "green";
  }
  if (["待满箱", "收货中", "缺箱"].includes(text)) {
    return "dark";
  }
  if (text === "未满" || text === "待修正") {
    return "red";
  }
  return "gray";
}

export function recordOrderTag(order: RecordOrder) {
  if (order.shipped) return { text: "已开单", tone: "blue" };
  if (order.lines.some((line) => line.shipped)) return { text: "部分开单", tone: "blue" };
  if (order.complete) {
    return { text: "已齐套", tone: "green" };
  }
  if (order.missingBoxes > 0) {
    return { text: "缺箱", tone: "dark" };
  }
  return { text: "未满", tone: "red" };
}

export function sortSizes(sizes: Record<string, number>) {
  return Object.entries(sizes).sort(([left], [right]) =>
    left.localeCompare(right, "zh-CN", { numeric: true }),
  );
}
