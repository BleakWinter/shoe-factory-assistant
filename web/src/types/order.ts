import type { ReceivingRework } from "./receiving";

export interface ApiResponse<T> {
  // 后端统一响应外壳，axios 拦截器会把 data 拆出来。
  success: boolean;
  message: string;
  data: T;
  timestamp: string;
}

export interface PageResponse<T> {
  // Ant Design 表格分页需要 records 和 total。
  records: T[];
  total: number;
  page: number;
  size: number;
}

export const PRINT_TYPES = {
  ORDER: "ORDER",
  PACKING: "PACKING",
} as const;
export type PrintType = (typeof PRINT_TYPES)[keyof typeof PRINT_TYPES];

// 打印任务状态和后端 PrintTaskStatus 枚举保持一致。
export type PrintTaskStatus =
  | "PENDING"
  | "PRINTED"
  | "FAILED"
  | "INVALID";

export interface OrderUploadResult {
  // 上传成功后后端返回的摘要，用于提示“解析了哪条订单”。
  orderId: number;
  orderNo?: string;
  customerName?: string;
  lineCount?: number;
  totalPairs?: number;
  printTaskId?: number;
  printTaskNo?: string;
}

export interface OrderRecord {
  customerId?: number;
  orderDate?: string;
  // 对应 order_record 主表，订单列表和打印列表都展示它。
  id: number;
  orderNo?: string;
  customerName?: string;
  boxImageUrl?: string;
  developmentNos?: string;
  developmentNoList?: string[];
  totalQuantity?: number;
  totalCartonCount?: number;
  sourceType?: number;
  sourceTypeText?: string;
  orderRecognitionStatus?: number;
  orderRecognitionStatusText?: string;
  packingRecognitionStatus?: number;
  packingRecognitionStatusText?: string;
  remark?: string;
  errorMessage?: string;
  orderErrorMessage?: string;
  packingErrorMessage?: string;
  createdAt?: string;
  partCount?: number;
  partOrderIds?: number[];
}

export interface OrderRecordQueryParams {
  sourceType?: number;
  customerId?: number;
  // 订单主表筛选参数，字段名和后端 /api/orders 对齐。
  orderNo?: string;
  developmentNos?: string;
  recognitionStatus?: string;
  unfinishedProcessType?: number;
  page?: number;
  size?: number;
}

export interface DevelopmentNoOption {
  value: string;
  label: string;
  children?: DevelopmentNoOption[];
}

export type ShipmentStatusFilter = "ALL" | "UNSHIPPED" | "SHIPPED";

export interface OrderStyleQueryParams {
  customerId?: number;
  orderNo?: string;
  developmentNos?: string;
  recognitionStatus?: string;
  shipmentStatus?: ShipmentStatusFilter;
  page?: number;
  size?: number;
}

export interface OrderStyleOrder {
  key: string;
  order: OrderRecord;
  detailId?: number | null;
  partNo: number;
  lineNo?: number | null;
  developmentNo: string;
  imageUrl?: string;
  upperMaterial?: string | null;
  liningMaterial?: string | null;
  outsole?: string | null;
  quantity?: number | null;
  shippedQuantity?: number | null;
  unshippedQuantity?: number | null;
  cartonCount?: number | null;
  shipmentStatus: "UNSHIPPED" | "SHIPPED";
  hasSizeQuantities: boolean;
  sizeQuantities?: Record<string, number>;
  sizeQuantitiesError?: string | null;
}

export interface OrderStyleSizeColumn {
  key: string;
  label: string;
  doubleLabel?: string | null;
}

export interface OrderStyleRecord {
  key: string;
  developmentNo: string;
  imageUrl?: string;
  upperMaterials?: string[];
  liningMaterials?: string[];
  outsoles?: string[];
  quantity: number;
  shippedQuantity: number;
  unshippedQuantity: number;
  orderCount: number;
  sizeColumns: OrderStyleSizeColumn[];
  orders: OrderStyleOrder[];
}

export interface DevelopmentNoOrderReference {
  orderId?: number;
  invoiceNo?: string;
  orderNo?: string;
  pairCount?: number;
  shippedPairCount?: number;
  unshippedPairCount?: number;
  detailCount?: number;
}

export interface DevelopmentNoStatisticNode {
  key: string;
  label: string;
  fullDevelopmentNo?: string;
  level: number;
  pairCount: number;
  shippedPairCount?: number;
  unshippedPairCount?: number;
  detailCount: number;
  styleCount: number;
  orderReferences?: DevelopmentNoOrderReference[];
  children?: DevelopmentNoStatisticNode[];
}

export interface StatisticsTimePoint {
  date: string;
  value: number;
}

export interface UnshippedInvoiceStatistic {
  orderId?: number;
  invoiceNo?: string;
  createdAt?: string;
  pairCount?: number;
  shippedPairCount?: number;
  unshippedPairCount?: number;
  detailCount?: number;
}

export interface UnshippedStyleStatistic {
  orderId?: number;
  invoiceNo?: string;
  developmentNo?: string;
  deliveryDate?: string;
  defaultDeliveryDate?: boolean;
  createdAt?: string;
  pairCount?: number;
  shippedPairCount?: number;
  unshippedPairCount?: number;
  detailCount?: number;
}

export interface UnpricedShippedStyle {
  developmentNo: string;
  shippingDate: string;
  shippedPairs: number;
}

export interface UnpricedUnshippedStyle {
  developmentNo: string;
  unshippedPairs: number;
}

export interface ShippedOrderStatistic {
  shippingDate: string;
  orderNo?: string;
  developmentNo?: string;
  shippedPairs: number;
}

export interface OrderStatistics {
  totalPairs: number;
  shippedPairs: number;
  unshippedPairs: number;
  styleCount: number;
  detailCount: number;
  totalPaymentAmount?: number;
  unpricedShippedPairs?: number;
  unpricedShippedStyles?: UnpricedShippedStyle[];
  unpricedUnshippedPairs?: number;
  unpricedUnshippedStyles?: UnpricedUnshippedStyle[];
  orderCreatedTrend?: StatisticsTimePoint[];
  shippedPairsTrend?: StatisticsTimePoint[];
  shippedOrderStatistics?: ShippedOrderStatistic[];
  paymentAmountTrend?: StatisticsTimePoint[];
  unshippedInvoiceStatistics?: UnshippedInvoiceStatistic[];
  unshippedStyleStatistics?: UnshippedStyleStatistic[];
  developmentNoTree: DevelopmentNoStatisticNode[];
  topDevelopmentNos: DevelopmentNoStatisticNode[];
}

export interface OrderDetailProcess {
  // 对应 order_detail_process。
  id: number;
  orderId: number;
  orderDetailId: number;
  processType?: number;
  processTypeText?: string;
  processStatus?: number;
  processStatusText?: string;
  processCount?: number;
  lastProcessAt?: string;
  remark?: string;
  createdAt?: string;
}

export interface OrderRecordDetail {
  // 对应 order_record_detail。
  id: number;
  orderId: number;
  orderNo?: string;
  partNo?: number;
  lineNo?: number;
  lastNo?: string;
  developmentNo?: string;
  customerName?: string;
  customerOrderNo?: string;
  warehouseStoreNo?: string;
  deliveryDate?: string;
  poNo?: string;
  customerStyleNo?: string;
  imageUrl?: string;
  englishColor?: string;
  englishMaterial?: string;
  upperMaterial?: string;
  liningMaterial?: string;
  accessory?: string;
  insolePlatform?: string;
  outsole?: string;
  trademark?: string;
  sizeQuantities?: Record<string, number>;
  displaySizeQuantities?: Record<string, number>;
  sizeColumns?: OrderStyleSizeColumn[];
  sizeQuantitiesError?: string | null;
  quantity?: number;
  cartonCount?: number;
  cartonStart?: string;
  cartonEnd?: string;
  boxSpec?: string;
  sourceSheetName?: string;
  rowIndex?: number;
  remark?: string;
  processes?: OrderDetailProcess[];
  createdAt?: string;
}

export interface OrderPackingDetail {
  // 对应 order_packing_detail。
  id: number;
  orderId: number;
  partNo?: number;
  lineNo?: number;
  imageUrl?: string;
  companyStyleNo?: string;
  customerName?: string;
  customerOrderNo?: string;
  warehouseStoreNo?: string;
  poNo?: string;
  customerStyleNo?: string;
  customerColor?: string;
  material?: string;
  itemNumber?: string;
  trademark?: string;
  sizeQuantities?: Record<string, number>;
  displaySizeQuantities?: Record<string, number>;
  sizeColumns?: OrderStyleSizeColumn[];
  sizeQuantitiesError?: string | null;
  cartonCount?: number;
  totalPairs?: number;
  cartonStart?: string;
  cartonEnd?: string;
  sourceSheetName?: string;
  rowIndex?: number;
  remark?: string;
  createdAt?: string;
}

export interface PrintTask {
  // 一行就是一个可打印项，例如订单 sheet 或装箱单 sheet。
  id: number;
  taskNo?: string;
  orderId: number;
  orderNo?: string;
  customerName?: string;
  originalFileName?: string;
  styleNos?: string[];
  totalPairs?: number;
  printType: PrintType;
  printTypeText?: string;
  status: PrintTaskStatus;
  statusText?: string;
  previewUrl?: string;
  printCount?: number;
  pdfGeneratedAt?: string;
  lastPrintTime?: string;
  errorMessage?: string;
  createdAt?: string;
}

export interface PrintPreview {
  // PDF 预览信息，previewUrl 可直接放进 iframe。
  id: number;
  previewNo: string;
  orderId: number;
  orderNo?: string;
  printType: PrintType;
  previewUrl: string;
  status: "READY" | "FAILED";
  errorMessage?: string;
  createdAt?: string;
}

export interface ShippingNoteItem {
  sourceDetailId: number;
  orderId?: number;
  orderNo?: string;
  developmentNo?: string;
  customerName?: string;
  customerStyleNo?: string;
  englishColor?: string;
  englishMaterial?: string;
  colorMaterial?: string;
  trademark?: string;
  sizeQuantities?: Record<string, number>;
  pairCount?: number;
  cartonCount?: number;
  totalPairs?: number;
  cartonStart?: string;
  cartonEnd?: string;
  packingItems?: ShippingNoteItem[];
}

export interface ShippingNoteTask {
  fromReceiving?: boolean;
  voided?: boolean;
  returnedItemCount?: number;
  reworks?: ReceivingRework[];
  receivingRecordId?: number;
  receivingRecordIds?: number[];
  id: number;
  taskNo?: string;
  printNo: string;
  recipientName?: string;
  shippingDate?: string;
  invoiceNos?: string;
  developmentNos?: string;
  itemCount?: number;
  totalPairs?: number;
  totalCartonCount?: number;
  items: ShippingNoteItem[];
  createdAt?: string;
}

export interface ShippingNoteGeneratedSummary {
  generatedDetailIds: number[];
  fullyGeneratedOrderIds: number[];
}

export type ShippingNoteRecord = ShippingNoteTask;

export interface ShippingNoteCreatePayload {
  receivingRecordId?: number;
  receivingRecordIds?: number[];
  receivingOrderIds?: number[];
  receivingDetailIds?: number[];
  requestId?: string;
  recipientName?: string;
  shippingDate?: string;
  items: ShippingNoteItem[];
}

export interface ShippingNoteUpdatePayload {
  recipientName?: string;
  shippingDate?: string;
  items?: ShippingNoteItem[];
}

export interface ShippingNoteQueryParams {
  orderNo?: string;
  developmentNo?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  size?: number;
}

export type ShippingNoteTaskQueryParams = ShippingNoteQueryParams;

export interface ComponentOrderTaskItem {
  sourceDetailId: number;
  orderId?: number;
  orderNo?: string;
  developmentNo?: string;
  lastNo?: string;
  sizeQuantities?: Record<string, number>;
  quantity?: number;
  cartonCount?: number;
  cartonStart?: string;
  cartonEnd?: string;
}

export interface ComponentOrderTask {
  id: number;
  taskNo: string;
  processType: 1 | 2 | 3 | 4;
  processTypeText?: string;
  orderNos?: string;
  developmentNos?: string;
  itemCount?: number;
  totalPairs?: number;
  totalCartonCount?: number;
  items: ComponentOrderTaskItem[];
  createdAt?: string;
}

export interface ComponentOrderCreatePayload {
  processType: 1 | 2 | 3 | 4;
  items: Array<{ sourceDetailId: number }>;
}

export interface ComponentOrderTaskQueryParams {
  processType: 1 | 2 | 3 | 4;
  orderNo?: string;
  developmentNo?: string;
  page?: number;
  size?: number;
}
