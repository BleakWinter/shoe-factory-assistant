import { useState } from "react";
import type { ReceivingRecord } from "../types";
import { recordOrderTag } from "../lib/orders";
import { Tag } from "./Tag";

interface RecordViewProps {
  record: ReceivingRecord;
  mode: "detail" | "result";
  cancelling: boolean;
  onCancel: () => void;
  onGoReceiving: (orderNo: string) => void;
}

type ShippingFilter = "all" | "shipped" | "unshipped";

export function RecordView({ record, mode, cancelling, onCancel, onGoReceiving }: RecordViewProps) {
  const [filter, setFilter] = useState<ShippingFilter>("all");
  const cancelled = record.status === "已取消";
  const returned = cancelled && !!record.reworks?.length && !record.boxCount;
  const { shippedLineCount, unshippedLineCount } = record;
  const filters = [
    ["all", "全部", shippedLineCount + unshippedLineCount],
    ["shipped", "已开单", shippedLineCount],
    ["unshipped", "未开单", unshippedLineCount],
  ] as const;
  const activeFilter = cancelled ? "all" : filter;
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
              <span className="orderno record-no">{record.no}</span>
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
            <span className="orderno record-no">{record.no}</span>
            <Tag tone={cancelled ? "gray" : "blue"}>{returned ? "全部退回" : record.status}</Tag>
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

      {record.reworks?.map((row) => (
        <div className="card" key={row.detailId} style={{ overflowWrap: "anywhere" }}>
          <div className="row">
            <strong>{row.orderNo} · {row.developmentNo}</strong>
            <Tag tone="red">问题款 · 已退回重做</Tag>
          </div>
          <div className="meta">本批退回 {row.cartonNos.length} 箱 · {row.pairs} 双，已从实收扣除</div>
          <div className="meta">箱号 {row.cartonNos.join("、")}</div>
          {row.reason && <div className="meta">退回原因　{row.reason}</div>}
          <div className="meta small muted">原出货单 {row.taskNo}</div>
          <button type="button" className="btn sm block" style={{ marginTop: 10 }}
            onClick={() => onGoReceiving(row.orderNo)}>去收货页</button>
        </div>
      ))}

      {returned ? (
        <div className="hintcard">本批已全部退回，重做后请重新收货。</div>
      ) : cancelled ? (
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
              ? "已关联出货单。如有问题款，请在电脑的出货单明细中选择「退回重做」。"
              : "误收时可取消整张记录，本次箱子恢复为未收，记录保留。"}
          </div>
        </div>
      ) : null}

      {!cancelled && (
        <div className="seg seg-three" role="group" aria-label="款明细开单状态">
          {filters.map(([key, label, count]) => (
            <button
              type="button"
              key={key}
              className={filter === key ? "on" : ""}
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {label} {count} 条
            </button>
          ))}
        </div>
      )}

      {record.orders.map((order) => {
        const lines = order.lines.filter(
          (line) => activeFilter === "all" || line.shipped === (activeFilter === "shipped"),
        );
        if (lines.length === 0) return null;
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
            {lines.map((line, lineIndex) => (
              <section
                className="record-line"
                key={line.id ?? `${line.dev}-${lineIndex}`}
                aria-label={`款号 ${line.dev || "未填写"}`}
              >
                <div className="record-line-heading">
                  <div className="row">
                    <strong className="record-style-no">
                      {line.dev ? `款号 ${line.dev}` : "未填写款号"}
                    </strong>
                    {!cancelled && (
                      <Tag tone={line.shipped ? "blue" : "gray"}>
                        {line.shipped ? "已开单" : "未开单"}
                      </Tag>
                    )}
                  </div>
                  {line.boxes.length > 0 && (
                    <div className="meta small">
                      {cancelled ? "取消前实收" : "本次实收"} {line.boxes.length} 箱
                    </div>
                  )}
                </div>
                <div className="record-line-body">
                  {line.boxes.length > 0 ? (
                    <ul className="record-carton-grid" aria-label="本次收货箱号">
                      {line.boxes.map((box) => {
                        const short = box.act < box.exp;
                        return (
                          <li className="record-carton" key={box.no}>
                            <div className="row">
                              <strong className="record-carton-no">箱 {box.no}</strong>
                              <Tag tone={cancelled ? "gray" : short ? "red" : "green"}>
                                {cancelled ? "已取消" : short ? "未满" : "满箱"}
                              </Tag>
                            </div>
                            <div className="meta">实收 {box.act}/{box.exp} 双</div>
                            {short && !cancelled && (
                              <div className="meta small red">{box.reason || "未填原因"}</div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="meta small muted">暂无本次箱号</div>
                  )}
                  <div className="meta small record-line-summary">
                    {cancelled ? "取消前已收" : "累计已收"} {line.rec} / {line.total} 箱
                    {!line.shipped && line.complete ? " · 已齐套" : ""}
                    {line.short ? ` · 未满 ${line.short} 箱` : ""}
                    {line.missing.length > 0 ? (
                      <span className="red"> · 缺 {line.missing.join("、")}</span>
                    ) : null}
                  </div>
                </div>
              </section>
            ))}
          </div>
        );
      })}

      {activeFilter !== "all" && filters.find(([key]) => key === activeFilter)?.[2] === 0 && (
        <div className="empty">本次没有{activeFilter === "shipped" ? "已开单" : "未开单"}的款明细</div>
      )}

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
