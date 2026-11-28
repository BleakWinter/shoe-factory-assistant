export interface ReceivingRecordBox {
  id: number;
  cartonNo: string;
  expectedPairs: number;
  actualPairs: number;
  received: boolean;
  shortReason?: string;
  receivedAt?: string;
  receivedRecordId?: number;
}

export interface ReceivingRecordLine {
  id: string;
  developmentNo: string;
  orderDetailId?: number;
  packingDetailId?: number;
  readyToShip?: boolean;
  boxes: ReceivingRecordBox[];
}

export interface ReceivingRecordOrder {
  orderId: number;
  orderNo: string;
  customerName?: string;
  lines: ReceivingRecordLine[];
}

export interface ReceivingRecord {
  cancelled?: boolean;
  cancellable?: boolean;
  receivedBoxCount: number;
  receivedPairs: number;
  shortBoxCount: number;
  id: number;
  recordNo: string;
  operator?: string;
  finishedAt?: string;
  createdAt?: string;
  shippedOrderIds: number[];
  shippedDetailIds?: number[];
  orders: ReceivingRecordOrder[];
}

export type ReceivingOrderStatus = "已齐套" | "未满" | "缺箱" | "已开单" | "已取消" | "待核对";
export type ReceivingRecordStatus = "待开单" | "部分开单" | "已完成" | "已取消";

export interface ReceivingRecordQueryParams {
  keyword?: string;
  status?: ReceivingRecordStatus | "";
  startDate?: string;
  endDate?: string;
  page?: number;
  size?: number;
}
