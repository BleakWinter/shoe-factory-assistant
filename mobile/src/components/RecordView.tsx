import type { ReceivingRecord } from "../types";
import { recordOrderTag } from "../lib/orders";
import { Tag } from "./Tag";

interface RecordViewProps {
  record: ReceivingRecord;
  mode: "detail" | "result";
  cancelling: boolean;
  onCancel: () => void;
}

export function RecordView({ record, mode, cancelling, onCancel }: RecordViewProps) {
  const cancelled = record.status === "已取消";
  return (
    <>
      {mode === "result" ? (
        <>
          <div className="card">
            <div className="row">
              <strong>已生成收货记录</strong>
              <Tag tone={cancelled ? "gray" : "blue"}>{record.status}</Tag>
            </div>
            <div className="row">
              <span className="orderno">{record.no}</span>
              <span className="meta">
                {record.boxCount} 箱 · {record.pairs} 双
              </span>
            </div>
            <div className="meta">
              {record.time} · {record.orders.length} 个订单 · 一次收货一张记录
            </div>
          </div>
          <div className="summary3">
            <div>
              <span>本次收货</span>
              <strong>{record.boxCount} 箱</strong>
            </div>
            <div>
              <span>涉及订单</span>
              <strong>{record.orders.length}</strong>
            </div>
            <div>
              <span>未满箱</span>
              <strong className={record.shortCount ? "red" : "green"}>
                {record.shortCount} 箱
              </strong>
            </div>
          </div>
          <div
            className={`meta small record-summary ${
              record.shortOrders || record.missingOrders ? "red" : "green"
            }`}
          >
            齐套 {record.completeOrders} 单 · 未满 {record.shortOrders} 单 · 缺箱{" "}
            {record.missingOrders} 单
          </div>
        </>
      ) : (
        <div className="card">
          <div className="row">
            <span className="orderno">{record.no}</span>
            <Tag tone={cancelled ? "gray" : "blue"}>{record.status}</Tag>
          </div>
          <div className="meta">
            {record.time} · {record.boxCount} 箱 · {record.pairs} 双 · {record.orders.length} 个订单
          </div>
          {!cancelled && record.shortCount > 0 ? (
            <div className="meta small red record-short-tip">
              未满 {record.shortCount} 箱，PC 判断这些订单能不能出
            </div>
          ) : null}
        </div>
      )}

      {cancelled ? (
        <div className="hintcard">
          这张收货记录已取消。以下保留取消前的内容，不再计入当前收货数量。
        </div>
      ) : null}

      {!cancelled ? (
        <div className="card">
          <button
            type="button"
            className="btn danger block"
            disabled={cancelling || record.cancellable === false}
            onClick={onCancel}
          >
            {cancelling ? "取消中…" : "取消收货"}
          </button>
          <div className="meta small muted record-tip">
            {record.cancellable === false
              ? "已有关联出货单，请先在 PC 处理对应出货单。"
              : "误收时可取消整张记录，本次箱子恢复为未收，记录保留。"}
          </div>
        </div>
      ) : null}

      {record.orders.map((order) => {
        const tag = cancelled ? { text: "已取消", tone: "gray" } : recordOrderTag(order);
        return (
          <div className="card" key={order.id}>
            <div className="row">
              <strong>{order.no}</strong>
              <Tag tone={tag.tone}>{tag.text}</Tag>
            </div>
            <div className="row">
              <span className="meta">{order.customer}</span>
              <span className="meta">
                {cancelled ? "取消前" : "本单"} {order.totalBoxes} 箱 · 已收 {order.receivedBoxes} ·
                缺 {order.missingBoxes}
              </span>
            </div>
            {order.lines.map((line, lineIndex) => (
              <div className="record-line" key={`${line.dev}-${lineIndex}`}>
                <div className="row">
                  <span className="meta small muted">
                    {line.dev}
                    {line.shipped ? " · 已开单" : line.complete ? " · 已齐套" : ""} · 收 {line.rec}/
                    {line.total}
                    {line.short ? ` · 未满 ${line.short} 箱` : ""}
                  </span>
                  {line.missing.length > 0 ? (
                    <span className="meta small red">缺 {line.missing.join("、")}</span>
                  ) : null}
                </div>
                {line.boxes.length > 0 ? (
                  line.boxes.map((box) => {
                    const short = box.act < box.exp;
                    return (
                      <div className="record-box-row" key={`${line.dev}-${box.no}`}>
                        <span className="lead">
                          <strong>箱 {box.no}</strong>
                          <span className="meta">
                            {line.dev} · {box.act}/{box.exp} 双
                          </span>
                        </span>
                        <Tag tone={cancelled ? "gray" : short ? "red" : "green"}>
                          {cancelled
                            ? "已取消"
                            : short
                              ? `未满 · ${box.reason || "未填原因"}`
                              : "满箱"}
                        </Tag>
                      </div>
                    );
                  })
                ) : (
                  <div className="meta small muted record-line-empty">本次未收这个款</div>
                )}
              </div>
            ))}
          </div>
        );
      })}

      {!cancelled && record.status !== "已完成" && (
        <div className="hintcard">
          {mode === "result"
            ? "到 PC 打开这张记录，勾选已收齐且满箱的款明细行开单；其他款继续等货。"
            : "PC 按款明细行开单：一行收齐且满箱即可出，不必等待同订单其他款。"}
        </div>
      )}
    </>
  );
}
