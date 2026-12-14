import type { DetailSegment, Order, ReceivingRecord } from "../types";
import {
  lineReceiveLabel,
  lineReceiving,
  lineStats,
  orderStats,
  orderStatus,
  sortSizes,
  tagTone,
} from "../lib/orders";
import { Tag } from "../components/Tag";

interface OrderDetailPageProps {
  order: Order;
  records: ReceivingRecord[];
  recordsLoading?: boolean;
  segment: DetailSegment;
  expandedLine: string | null;
  onSegmentChange: (segment: DetailSegment) => void;
  onToggleLine: (lineId: string) => void;
  onGoReceiving: () => void;
  onOpenRecord: (recordId: string) => void;
}

export function OrderDetailPage({
  order,
  records,
  recordsLoading = false,
  segment,
  expandedLine,
  onSegmentChange,
  onToggleLine,
  onGoReceiving,
  onOpenRecord,
}: OrderDetailPageProps) {
  const stats = orderStats(order);
  const status = orderStatus(order, records);
  const progress = stats.totalBoxes
    ? Math.round((stats.receivedBoxes / stats.totalBoxes) * 100)
    : 0;

  return (
    <>
      <div className="card">
        <div className="row">
          <span className="meta">
            {order.customer} · 交期 {order.due}
          </span>
          <Tag tone={tagTone(status)}>{status}</Tag>
        </div>
        <div className="row">
          <span className="orderno">{stats.pairs} 双</span>
          <span className="meta">
            {order.lines.length} 款
            {order.receivingError ? " · 装箱待修正" : ` · ${stats.totalBoxes} 箱`}
          </span>
        </div>
        {order.receivingError ? (
          <div className="order-issue" role="note">
            {order.receivingError}
          </div>
        ) : (
          <div className="prog">
            <span className="bar">
              <i style={{ width: `${progress}%` }} />
            </span>
            <span>
              已收 {stats.receivedBoxes} / {stats.totalBoxes} 箱
            </span>
          </div>
        )}
      </div>

      <div className="seg seg-three">
        {(
          [
            ["styles", "款号"],
            ["packing", "装箱单"],
            ["history", "收货记录"],
          ] as const
        ).map(([key, label]) => (
          <button
            type="button"
            key={key}
            className={segment === key ? "on" : ""}
            onClick={() => onSegmentChange(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {segment === "styles"
        ? order.lines.map((line) => {
            const stats = lineStats(line);
            const receiving = lineReceiving(line);
            const label = order.receivingError
              ? { text: "待修正", tone: "red" }
              : lineReceiveLabel(line);
            const expanded = expandedLine === line.id;
            return (
              <div
                key={line.id}
                className="card tap"
                role="button"
                tabIndex={0}
                onClick={() => onToggleLine(line.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onToggleLine(line.id);
                  }
                }}
              >
                <div className="row">
                  <span className="lead">
                    <span className="orderno line-dev">{line.dev}</span>
                    <Tag tone={label.tone}>{label.text}</Tag>
                  </span>
                  <span className="meta small">{expanded ? "收起 ⌃" : "展开 ⌄"}</span>
                </div>
                <div className="row">
                  <span className="meta">
                    {line.pairs} 双
                    {order.receivingError ? " · 装箱待修正" : ` · ${stats.totalBoxes} 箱`}
                  </span>
                  {!order.receivingError && (
                    <span className="meta">
                      收 {receiving.receivedBoxes} / {receiving.totalBoxes} · 满 {stats.fullBoxes}
                    </span>
                  )}
                </div>
                {expanded ? (
                  <div className="sizes">
                    {sortSizes(line.sizes).map(([size, count]) => (
                      <div className="size" key={size}>
                        {size}
                        <b>{count}</b>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })
        : null}

      {segment === "packing" && !order.receivingError
        ? order.lines.map((line) => (
            <div className="card packing-card" key={line.id}>
              <div className="row packing-card-title">
                <span className="strong">{line.dev}</span>
                <span className="meta small">{line.boxes.length} 箱</span>
              </div>
              {line.boxes.map((box) => {
                const received = Boolean(box.receivedAt);
                const short = box.act < box.exp;
                return (
                  <div className="packing-box-row" key={box.no}>
                    <span className="lead">
                      <span className="strong">箱 {box.no}</span>
                      <span className="meta">
                        {line.dev} · {box.act} 双{short && box.reason ? ` · ${box.reason}` : ""}
                      </span>
                    </span>
                    <span className="lead">
                      <Tag tone={short ? "red" : "green"}>
                        {short ? `未满 ${box.act}/${box.exp}` : "满箱"}
                      </Tag>
                      <Tag tone={received ? "green" : "gray"}>{received ? "已收" : "未收"}</Tag>
                    </span>
                  </div>
                );
              })}
            </div>
          ))
        : null}

      {segment === "history" ? (
        <>
          {records.filter((record) =>
            record.orders.some((recordOrder) => recordOrder.id === order.id),
          ).length === 0 ? (
            <div className="empty">
              {recordsLoading ? (
                "正在加载收货记录…"
              ) : (
                <>
                  这单还没有收货记录
                  <br />
                  收完货结束收货后自动生成
                </>
              )}
            </div>
          ) : (
            records
              .filter((record) => record.orders.some((recordOrder) => recordOrder.id === order.id))
              .map((record) => (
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
                    <span className="orderno record-no">{record.no}</span>
                    <Tag tone={record.status === "已取消" ? "gray" : "blue"}>{record.status}</Tag>
                  </div>
                  <div className="meta">
                    {record.time} · {record.boxCount} 箱 · {record.pairs} 双
                    {record.reworks?.some(row => row.orderId === order.id) && (
                      <span className="red"> · 有问题款退回重做</span>
                    )}
                    {record.shortCount ? (
                      <span className="red"> · 未满 {record.shortCount} 箱</span>
                    ) : null}
                  </div>
                </div>
              ))
          )}
        </>
      ) : null}

      {segment === "styles" || segment === "packing" ? (
        <button
          type="button"
          className="btn block page-action"
          onClick={onGoReceiving}
          disabled={Boolean(order.receivingError)}
        >
          {order.receivingError ? "请先在 PC 修正装箱单" : "去收货页"}
        </button>
      ) : null}
    </>
  );
}
