import type {
  Box,
  Line,
  Order,
  ReceivingRecord,
  RecordOrder,
  SessionBox,
} from "../types";

export function nowTime() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

export function findOrder(orders: Order[], orderId: number) {
  return orders.find((order) => order.id === orderId);
}

export function findBox(orders: Order[], orderId: number, boxNo: string) {
  const order = findOrder(orders, orderId);
  if (!order) {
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
  const stats = orderStats(order);
  if (stats.missingBoxes > 0) {
    return "待满箱";
  }
  const hasRecord = records.some((record) =>
    record.orders.some((recordOrder) => recordOrder.id === order.id),
  );
  if (hasRecord) {
    return "待开单";
  }
  if (stats.shortBoxes > 0) {
    return "未满";
  }
  return "已收货";
}

export function tagTone(text: string) {
  if (text === "待开单") {
    return "blue";
  }
  if (["已收齐", "已收货", "已齐套", "满箱"].includes(text)) {
    return "green";
  }
  if (["待满箱", "收货中", "缺箱"].includes(text)) {
    return "dark";
  }
  if (text === "未满") {
    return "red";
  }
  return "gray";
}

export function recordOrderTag(order: RecordOrder) {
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

function cloneBox(box: Box): Box {
  return { ...box };
}

export function buildReceivingRecord(
  orders: Order[],
  session: SessionBox[],
  records: ReceivingRecord[],
): ReceivingRecord | null {
  const groups = new Map<number, { order: Order; boxes: Array<{ line: Line; box: Box }> }>();

  for (const item of session) {
    const found = findBox(orders, item.orderId, item.boxNo);
    if (!found) {
      continue;
    }
    let group = groups.get(item.orderId);
    if (!group) {
      group = { order: found.order, boxes: [] };
      groups.set(item.orderId, group);
    }
    group.boxes.push({ line: found.line, box: found.box });
  }

  if (groups.size === 0) {
    return null;
  }

  const recordOrders: RecordOrder[] = [];
  let boxCount = 0;
  let pairs = 0;
  let shortCount = 0;

  for (const group of groups.values()) {
    const stats = orderStats(group.order);
    const lines = group.order.lines.map((line) => {
      const receiving = lineReceiving(line);
      return {
        dev: line.dev,
        total: receiving.totalBoxes,
        rec: receiving.receivedBoxes,
        short: receiving.shortBoxes,
        missing: line.boxes.filter((box) => !box.receivedAt).map((box) => box.no),
        boxes: group.boxes
          .filter((item) => item.line.id === line.id)
          .map((item) => cloneBox(item.box))
          .sort((left, right) =>
            left.no.localeCompare(right.no, "zh-CN", { numeric: true }),
          ),
      };
    });
    recordOrders.push({
      id: group.order.id,
      no: group.order.no,
      customer: group.order.customer,
      totalBoxes: stats.totalBoxes,
      receivedBoxes: stats.receivedBoxes,
      missingBoxes: stats.missingBoxes,
      shortBoxes: stats.shortBoxes,
      complete: stats.missingBoxes === 0 && stats.shortBoxes === 0,
      lines,
    });
    for (const item of group.boxes) {
      boxCount += 1;
      pairs += item.box.act;
      if (item.box.act < item.box.exp) {
        shortCount += 1;
      }
    }
  }

  const completeOrders = recordOrders.filter((order) => order.complete).length;
  const missingOrders = recordOrders.filter((order) => order.missingBoxes > 0).length;
  const shortOrders = recordOrders.filter(
    (order) => order.missingBoxes === 0 && order.shortBoxes > 0,
  ).length;

  return {
    id: `R${Date.now()}`,
    no: `R${String(records.length + 1).padStart(3, "0")}`,
    status: "待开单",
    time: nowTime(),
    boxCount,
    pairs,
    shortCount,
    completeOrders,
    shortOrders,
    missingOrders,
    orders: recordOrders,
  };
}
