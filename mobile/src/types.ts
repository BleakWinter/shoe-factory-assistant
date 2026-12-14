export type Tab = "orders" | "receiving" | "records" | "more";
export type DetailSegment = "styles" | "packing" | "history";
export type RecordStatusFilter = "" | ReceivingRecord["status"];

export type View =
  | { kind: "list" }
  | { kind: "orderDetail"; orderId: number }
  | { kind: "recordDetail"; recordId: string }
  | { kind: "receiveDraft" }
  | { kind: "receiveResult"; recordId: string };

export interface Box {
  no: string;
  exp: number;
  act: number;
  reason: string;
  receivedAt?: string;
}

export interface Line {
  shipped?: boolean;
  id: string;
  dev: string;
  pairs: number;
  sizes: Record<string, number>;
  boxes: Box[];
}

export interface Order {
  id: number;
  no: string;
  customer: string;
  due: string;
  receivingError?: string | null;
  lines: Line[];
}

export interface SessionBox {
  actualPairs: number;
  shortReason: string;
  orderId: number;
  boxNo: string;
  details?: {
    orderNo: string;
    customer: string;
    developmentNo: string;
    expectedPairs: number;
  };
}

export interface ReceiveSheetState {
  orderId: number;
  boxNo: string;
  exp: number;
  act: number;
  reason: string;
}

export interface RecordLine {
  id?: string;
  shipped: boolean;
  complete?: boolean;
  dev: string;
  total: number;
  rec: number;
  short: number;
  missing: string[];
  boxes: Box[];
}

export interface RecordOrder {
  id: number;
  no: string;
  customer: string;
  totalBoxes: number;
  receivedBoxes: number;
  missingBoxes: number;
  shortBoxes: number;
  complete: boolean;
  shipped?: boolean;
  lines: RecordLine[];
}

export interface ReceivingRecord {
  reworks?: {
    orderId: number;
    orderNo: string;
    detailId: number;
    developmentNo: string;
    cartonNos: string[];
    pairs: number;
    reason?: string;
    taskNo: string;
  }[];
  id: string;
  no: string;
  status: "待开单" | "部分开单" | "已完成" | "已取消";
  cancellable?: boolean;
  shippedOrderIds?: number[];
  shippedDetailIds?: number[];
  time: string;
  boxCount: number;
  pairs: number;
  shortCount: number;
  shippedLineCount: number;
  unshippedLineCount: number;
  completeOrders: number;
  shortOrders: number;
  missingOrders: number;
  orders: RecordOrder[];
}
