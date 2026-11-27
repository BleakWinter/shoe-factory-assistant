import type { OrderStyleQueryParams } from "../types/order";

export function parseOrderStyleQuery(params: URLSearchParams): OrderStyleQueryParams {
  const customerId = Number(params.get("customerId"));
  const page = Number(params.get("page"));
  const size = Number(params.get("size"));
  const status = params.get("shipmentStatus");
  return {
    customerId: Number.isSafeInteger(customerId) && customerId > 0 ? customerId : undefined,
    orderNo: params.get("orderNo") || undefined,
    developmentNos: params.get("developmentNos") || undefined,
    shipmentStatus: status === "SHIPPED" || status === "UNSHIPPED" ? status : "ALL",
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    size: Number.isSafeInteger(size) && size > 0 ? Math.min(size, 100) : 20,
  };
}

export function orderStyleSearchParams(query: OrderStyleQueryParams): URLSearchParams {
  const params = new URLSearchParams();
  if (query.customerId) params.set("customerId", String(query.customerId));
  if (query.orderNo) params.set("orderNo", query.orderNo);
  if (query.developmentNos) params.set("developmentNos", query.developmentNos);
  if (query.shipmentStatus && query.shipmentStatus !== "ALL") params.set("shipmentStatus", query.shipmentStatus);
  if ((query.page ?? 1) > 1) params.set("page", String(query.page));
  if (query.size && query.size !== 20) params.set("size", String(query.size));
  return params;
}

export function orderStyleListPath(params: URLSearchParams): string {
  const query = orderStyleSearchParams(parseOrderStyleQuery(params)).toString();
  return `/order-styles${query ? `?${query}` : ""}`;
}
