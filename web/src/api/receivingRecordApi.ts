import type { PageResponse } from "../types/order";
import type {
  ReceivingRecord,
  ReceivingRecordBox,
  ReceivingRecordQueryParams,
} from "../types/receiving";
import { getRecordStatus } from "../utils/receiving";

const STORAGE_KEY = "shoe-factory-receiving-records-v1";

function createInitialRecords(): ReceivingRecord[] {
  let nextBoxId = 1;
  const createBox = (
    cartonNo: string,
    expectedPairs: number,
    actualPairs: number,
    received: boolean,
    shortReason?: string,
  ): ReceivingRecordBox => ({
    id: nextBoxId++,
    cartonNo,
    expectedPairs,
    actualPairs,
    received,
    shortReason,
  });

  return [
    {
      id: 1,
      recordNo: "R001",
      operator: "张三",
      finishedAt: "2026-11-27 15:56:00",
      createdAt: "2026-11-27 15:56:00",
      shippedOrderIds: [],
      orders: [
        {
          orderId: 1,
          orderNo: "26251",
          customerName: "华美",
          lines: [
            {
              id: "1-A102",
              developmentNo: "A102",
              boxes: [
                createBox("001", 9, 9, true),
                createBox("002", 9, 0, false),
                createBox("003", 9, 0, false),
                createBox("004", 9, 0, false),
                createBox("005", 9, 7, true, "缺码"),
              ],
            },
            {
              id: "1-A103",
              developmentNo: "A103",
              boxes: [
                createBox("006", 10, 0, false),
                createBox("007", 10, 0, false),
                createBox("008", 10, 0, false),
                createBox("009", 10, 0, false),
                createBox("010", 10, 0, false),
                createBox("011", 10, 0, false),
              ],
            },
          ],
        },
        {
          orderId: 3,
          orderNo: "26240",
          customerName: "达为",
          lines: [
            {
              id: "3-B205",
              developmentNo: "B205",
              boxes: [
                createBox("001", 10, 10, true),
                createBox("002", 10, 10, true),
                createBox("003", 10, 10, true),
              ],
            },
          ],
        },
      ],
    },
    {
      id: 2,
      recordNo: "R002",
      operator: "李四",
      finishedAt: "2026-11-27 16:20:00",
      createdAt: "2026-11-27 16:20:00",
      shippedOrderIds: [],
      orders: [
        {
          orderId: 2,
          orderNo: "26248",
          customerName: "立丰",
          lines: [
            {
              id: "2-A118",
              developmentNo: "A118",
              boxes: [
                createBox("001", 10, 10, true),
                createBox("002", 10, 10, true),
                createBox("003", 10, 10, true),
                createBox("004", 10, 10, true),
                createBox("005", 10, 10, true),
                createBox("006", 10, 10, true),
                createBox("007", 10, 10, true),
                createBox("008", 10, 10, true),
              ],
            },
          ],
        },
      ],
    },
    {
      id: 3,
      recordNo: "R003",
      operator: "张三",
      finishedAt: "2026-11-26 10:12:00",
      createdAt: "2026-11-26 10:12:00",
      shippedOrderIds: [4],
      orders: [
        {
          orderId: 4,
          orderNo: "26260",
          customerName: "新客户",
          lines: [
            {
              id: "4-A201",
              developmentNo: "A201",
              boxes: [
                createBox("001", 12, 12, true),
                createBox("002", 12, 12, true),
              ],
            },
          ],
        },
      ],
    },
  ];
}

function saveRecords(records: ReceivingRecord[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // local demo persistence is best-effort
  }
}

function loadRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ReceivingRecord[];
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch {
    // fall through to seed data
  }
  const seeded = createInitialRecords();
  saveRecords(seeded);
  return seeded;
}

export async function fetchReceivingRecords(
  params: ReceivingRecordQueryParams,
): Promise<PageResponse<ReceivingRecord>> {
  const records = loadRecords();
  const keyword = params.keyword?.trim().toLowerCase();
  const filtered = records
    .filter((record) => {
      if (params.status && getRecordStatus(record) !== params.status) {
        return false;
      }
      const finishedDate = record.finishedAt?.slice(0, 10);
      if (params.startDate && finishedDate && finishedDate < params.startDate) {
        return false;
      }
      if (params.endDate && finishedDate && finishedDate > params.endDate) {
        return false;
      }
      if (!keyword) {
        return true;
      }
      return (
        record.recordNo.toLowerCase().includes(keyword) ||
        record.operator?.toLowerCase().includes(keyword) ||
        record.orders.some(
          (order) =>
            order.orderNo.toLowerCase().includes(keyword) ||
            order.customerName?.toLowerCase().includes(keyword) ||
            order.lines.some((line) => line.developmentNo.toLowerCase().includes(keyword)),
        )
      );
    })
    .sort((left, right) => (right.finishedAt || "").localeCompare(left.finishedAt || ""));

  const page = params.page || 1;
  const size = params.size || 20;
  const start = (page - 1) * size;
  return {
    records: filtered.slice(start, start + size),
    total: filtered.length,
    page,
    size,
  };
}

export async function fetchReceivingRecord(recordId: number) {
  return loadRecords().find((record) => record.id === recordId) || null;
}

export async function markReceivingRecordBoxFull(
  recordId: number,
  orderId: number,
  lineId: string,
  cartonNo: string,
) {
  const records = loadRecords();
  const record = records.find((item) => item.id === recordId);
  if (!record) {
    throw new Error("收货记录不存在");
  }
  const line = record.orders
    .find((order) => order.orderId === orderId)
    ?.lines.find((item) => item.id === lineId);
  const box = line?.boxes.find((item) => item.cartonNo === cartonNo);
  if (!box) {
    throw new Error("箱不存在");
  }
  box.received = true;
  box.actualPairs = box.expectedPairs;
  box.shortReason = undefined;
  saveRecords(records);
  return record;
}

export async function markReceivingRecordOrdersShipped(recordId: number, orderIds: number[]) {
  const records = loadRecords();
  const record = records.find((item) => item.id === recordId);
  if (!record) {
    return null;
  }
  const validOrderIds = new Set(record.orders.map((order) => order.orderId));
  const shipped = new Set(record.shippedOrderIds.filter((id) => validOrderIds.has(id)));
  orderIds.forEach((id) => {
    if (validOrderIds.has(id)) {
      shipped.add(id);
    }
  });
  record.shippedOrderIds = Array.from(shipped);
  saveRecords(records);
  return record;
}
