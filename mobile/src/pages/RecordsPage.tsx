import { useMemo } from "react";
import type { Order, ReceivingRecord, RecordSegment } from "../types";
import { lineReceiving } from "../lib/orders";
import { Tag } from "../components/Tag";

interface RecordsPageProps {
  orders: Order[];
  records: ReceivingRecord[];
  segment: RecordSegment;
  loading?: boolean;
  ordersLoading?: boolean;
  recordsTotal?: number;
  onSegmentChange: (segment: RecordSegment) => void;
  onOpenRecord: (recordId: string) => void;
  onGoReceiveOrder: (orderNo: string) => void;
}

export function RecordsPage({
  orders,
  records,
  segment,
  loading = false,
  ordersLoading = false,
  recordsTotal,
  onSegmentChange,
  onOpenRecord,
  onGoReceiveOrder,
}: RecordsPageProps) {
  const owed = useMemo(
    () =>
      orders.flatMap((order) =>
        order.lines
          .map((line) => ({ order, line, receiving: lineReceiving(line) }))
          .filter(
            ({ receiving }) =>
              receiving.receivedBoxes < receiving.totalBoxes || receiving.shortBoxes > 0,
          ),
      ),
    [orders],
  );

  return (
    <>
      <div className="seg seg-two">
        <button
          type="button"
          className={segment === "records" ? "on" : ""}
          onClick={() => onSegmentChange("records")}
        >
          收货记录 {recordsTotal ?? ""}
        </button>
        <button
          type="button"
          className={segment === "owed" ? "on" : ""}
          onClick={() => onSegmentChange("owed")}
        >
          欠箱 {ordersLoading ? "" : owed.length}
        </button>
      </div>

      {segment === "records" ? (
        records.length === 0 ? (
          <div className="empty">
            {loading ? (
              "正在加载收货记录…"
            ) : (
              <>
                还没有收货记录
                <br />
                收货结束后，这一批货自动生成一张记录
              </>
            )}
          </div>
        ) : (
          records.map((record) => {
            const summary: string[] = [];
            if (record.completeOrders) {
              summary.push(`齐套 ${record.completeOrders} 单`);
            }
            if (record.shortOrders) {
              summary.push(`未满 ${record.shortOrders} 单`);
            }
            if (record.missingOrders) {
              summary.push(`缺箱 ${record.missingOrders} 单`);
            }
            return (
              <div
                key={record.id}
                className="card tap"
                role="button"
                tabIndex={0}
                onClick={() => onOpenRecord(record.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onOpenRecord(record.id);
                  }
                }}
              >
                <div className="row">
                  <span className="orderno">{record.no}</span>
                  <Tag tone={record.status === "已取消" ? "gray" : "blue"}>{record.status}</Tag>
                </div>
                <div className="meta">
                  {record.time} · {record.boxCount} 箱 · {record.pairs} 双 · {record.orders.length}{" "}
                  个订单
                </div>
                {summary.length > 0 ? (
                  <div
                    className={`meta small record-summary ${
                      record.shortOrders || record.missingOrders ? "red" : "green"
                    }`}
                  >
                    {summary.join(" · ")}
                  </div>
                ) : null}
                <div
                  className={`meta small record-tip ${
                    record.status === "已取消" ? "muted" : record.shortCount ? "red" : "green"
                  }`}
                >
                  {record.status === "已取消"
                    ? "收货已取消，本次箱子可重新收货"
                    : record.shortCount
                      ? `本次有 ${record.shortCount} 箱未满 · 到 PC 查看哪些款已齐套`
                      : "本次箱子已满 · 到 PC 按款明细开单"}
                </div>
                <div className="row record-card-foot">
                  <span className="meta small muted">一次收货 = 一张收货记录</span>
                  <span className="linkbtn">查看明细 ›</span>
                </div>
              </div>
            );
          })
        )
      ) : owed.length === 0 ? (
        <div className="empty">{ordersLoading ? "正在查找欠箱…" : "没有欠箱"}</div>
      ) : (
        owed.map(({ order, line, receiving }) => {
          const missing = line.boxes.filter((box) => !box.receivedAt).map((box) => box.no);
          const shorts = line.boxes.filter((box) => box.receivedAt && box.act < box.exp);
          return (
            <div className="card" key={`${order.id}-${line.id}`}>
              <div className="row">
                <span className="orderno owed-title">
                  {order.no} · {line.dev}
                </span>
                <Tag tone={receiving.shortBoxes ? "red" : "dark"}>
                  {receiving.shortBoxes ? "未满" : "待收"}
                </Tag>
              </div>
              <div className="row">
                <span className="meta">
                  收 {receiving.receivedBoxes} / {receiving.totalBoxes} 箱
                </span>
                <span className="meta">{order.customer}</span>
              </div>
              {missing.length > 0 ? (
                <div className="meta small red owed-missing">未收整箱：{missing.join("、")}</div>
              ) : null}
              {shorts.length > 0 ? (
                <div className="meta small red owed-missing">
                  未满：
                  {shorts
                    .map(
                      (box) => `${box.no} · ${box.exp - box.act} 双 · ${box.reason || "未填原因"}`,
                    )
                    .join("；")}
                </div>
              ) : null}
              <div className="row owed-foot">
                <span className="meta small muted">交期 {order.due}</span>
                <button
                  type="button"
                  className="linkbtn"
                  onClick={() => onGoReceiveOrder(order.no)}
                >
                  去收货 ›
                </button>
              </div>
            </div>
          );
        })
      )}
    </>
  );
}
