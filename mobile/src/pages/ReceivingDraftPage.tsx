import { useEffect, useState } from "react";
import { fetchWorkshopOrders } from "../api/workshop";
import { Tag } from "../components/Tag";
import { findBox } from "../lib/orders";
import type { Order, SessionBox } from "../types";

interface ReceivingDraftPageProps {
  orders: Order[];
  boxes: SessionBox[];
  totalPairs: number;
}

export function ReceivingDraftPage({ orders, boxes, totalPairs }: ReceivingDraftPageProps) {
  const [legacyOrders, setLegacyOrders] = useState<Order[]>([]);

  useEffect(() => {
    // Drafts saved before the details view contain only order IDs and carton numbers.
    const ids = new Set(boxes.filter((box) => !box.details).map((box) => box.orderId));
    if (ids.size === 0) return;

    const controller = new AbortController();
    void Promise.allSettled(
      [...ids].map((id) => fetchWorkshopOrders(1, "", true, controller.signal, id)),
    ).then((results) => {
      if (controller.signal.aborted) return;
      setLegacyOrders(
        results.flatMap((result) => result.status === "fulfilled" ? result.value.records : []),
      );
    });
    return () => controller.abort();
  }, [boxes]);

  const orderById = new Map([...orders, ...legacyOrders].map((order) => [order.id, order]));
  const byOrder = new Map<number, SessionBox[]>();
  for (const box of boxes) {
    const group = byOrder.get(box.orderId);
    if (group) group.push(box);
    else byOrder.set(box.orderId, [box]);
  }

  return (
    <>
      <div className="summary3">
        <div>
          <span>涉及订单</span>
          <strong>{byOrder.size} 单</strong>
        </div>
        <div>
          <span>本次已收</span>
          <strong>{boxes.length} 箱</strong>
        </div>
        <div>
          <span>实收双数</span>
          <strong>{totalPairs} 双</strong>
        </div>
      </div>
      {Array.from(byOrder, ([orderId, group]) => {
        const order = orderById.get(orderId);
        const details = group.find((box) => box.details)?.details;
        const orderNo = details?.orderNo || order?.no || `订单 ID ${orderId}`;
        const customer = details?.customer || order?.customer;
        const pairs = group.reduce((sum, box) => sum + box.actualPairs, 0);

        return (
          <section className="card draft-order" key={orderId} aria-label={orderNo}>
            <div className="row draft-order-heading">
              <div>
                <strong className="orderno">{orderNo}</strong>
                {customer && <div className="meta">{customer}</div>}
              </div>
              <span className="meta">{group.length} 箱 · {pairs} 双</span>
            </div>
            {group.map((box) => {
              const previous = !box.details && order ? findBox([order], orderId, box.boxNo) : undefined;
              const developmentNo = box.details?.developmentNo ?? previous?.line.dev;
              const expected = box.details?.expectedPairs ?? previous?.box.exp;
              return (
                <div className="record-box-row" key={box.boxNo}>
                  <span className="lead">
                    <strong>箱 {box.boxNo}</strong>
                    {developmentNo && <span className="meta">{developmentNo}</span>}
                  </span>
                  <span className="draft-box-quantity">
                    <strong>
                      {box.actualPairs}{expected === undefined ? "" : `/${expected}`} 双
                    </strong>
                    {box.shortReason && <Tag tone="red">未满 · {box.shortReason}</Tag>}
                  </span>
                </div>
              );
            })}
          </section>
        );
      })}
    </>
  );
}
