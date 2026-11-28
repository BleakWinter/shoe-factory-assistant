import { useMemo } from "react";
import type { Order, ReceivingRecord } from "../types";
import { orderStats, orderStatus, tagTone } from "../lib/orders";
import { SearchIcon } from "../components/Icons";
import { Tag } from "../components/Tag";

interface OrdersPageProps {
  orders: Order[];
  records: ReceivingRecord[];
  query: string;
  loading?: boolean;
  onQueryChange: (value: string) => void;
  onOpenOrder: (orderId: number) => void;
}

export function OrdersPage({
  orders,
  records,
  query,
  loading = false,
  onQueryChange,
  onOpenOrder,
}: OrdersPageProps) {
  const filteredOrders = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) {
      return orders;
    }
    return orders.filter((order) => {
      return (
        order.no.toLowerCase().includes(keyword) ||
        order.customer.toLowerCase().includes(keyword) ||
        order.lines.some((line) => line.dev.toLowerCase().includes(keyword))
      );
    });
  }, [orders, query]);

  return (
    <>
      <label className="search">
        <SearchIcon size={16} />
        <input
          value={query}
          placeholder="搜索单号 / 客户 / 开发编号"
          inputMode="search"
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </label>

      {filteredOrders.length === 0 ? (
        <div className="empty">{loading ? "正在查找订单…" : "没有匹配的订单"}</div>
      ) : (
        filteredOrders.map((order) => {
          const stats = orderStats(order);
          const status = orderStatus(order, records);
          const progress = stats.totalBoxes
            ? Math.round((stats.receivedBoxes / stats.totalBoxes) * 100)
            : 0;
          return (
            <div
              key={order.id}
              className="card tap"
              role="button"
              tabIndex={0}
              onClick={() => onOpenOrder(order.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onOpenOrder(order.id);
                }
              }}
            >
              <div className="row">
                <span className="orderno">{order.no}</span>
                <Tag tone={tagTone(status)}>{status}</Tag>
              </div>
              <div className="row">
                <span className="meta">
                  {order.customer} · {order.lines.length} 款 · <b>{stats.pairs} 双</b>
                </span>
                <span className="meta small">
                  {order.receivingError ? (
                    "暂不能收货"
                  ) : (
                    <>
                      箱 收 {stats.receivedBoxes} / 共 {stats.totalBoxes}
                    </>
                  )}
                </span>
              </div>
              {order.receivingError ? (
                <div className="order-issue" role="note">
                  {order.receivingError}
                </div>
              ) : (
                <div className="row">
                  <div className="prog">
                    <span>交期 {order.due}</span>
                    <span className="bar">
                      <i style={{ width: `${progress}%` }} />
                    </span>
                    <span>{progress}%</span>
                  </div>
                </div>
              )}
            </div>
          );
        })
      )}
    </>
  );
}
