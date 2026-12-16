import request from "../utils/request";
import type { OrderStatistics, UnshippedStyleStatistic } from "../types/order";

export async function fetchOrderStatistics(customerId?: number) {
  const { data } = await request.get<OrderStatistics>("/orders/statistics", {params:{customerId}});
  return data;
}

export async function fetchUnshippedStylesThrough(
  deliveryDateThrough: string,
  customerId: number | undefined,
  signal: AbortSignal,
) {
  const { data } = await request.get<UnshippedStyleStatistic[]>("/orders/statistics/unshipped", {
    params: { deliveryDateThrough, customerId },
    signal,
  });
  return data;
}
