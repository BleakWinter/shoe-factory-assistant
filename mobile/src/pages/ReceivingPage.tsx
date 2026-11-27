import { useMemo } from "react";
import type { Order, ReceivingRecord } from "../types";
import { orderStats, orderStatus, tagTone } from "../lib/orders";
import { SearchIcon } from "../components/Icons";
import { Tag } from "../components/Tag";

interface ReceivingPageProps {
  orders: Order[];
  records: ReceivingRecord[];
  query: string;
  onQueryChange: (value: string) => void;
  onOpenReceive: (orderId: number, boxNo: string) => void;
}

export function ReceivingPage({
  orders,
  records,
  query,
  onQueryChange,
  onOpenReceive,
}: ReceivingPageProps) {
  const keyword = query.trim().toLowerCase();

  const result = useMemo(() => {
    if (!keyword) {
      return { orderMatches: [], boxMatches: [] };
    }
    const orderMatches = orders.filter(
      (order) =>
        order.no.toLowerCase().includes(keyword) || order.customer.toLowerCase().includes(keyword),
    );
    const boxMatches: Array<{
      order: Order;
      line: Order["lines"][number];
      box: Order["lines"][number]["boxes"][number];
    }> = [];
    orders.forEach((order) => {
      if (order.receivingError) return;
      order.lines.forEach((line) => {
        line.boxes.forEach((box) => {
          if (box.no.toLowerCase().includes(keyword) || line.dev.toLowerCase().includes(keyword)) {
            boxMatches.push({ order, line, box });
          }
        });
      });
    });
    return { orderMatches, boxMatches };
  }, [keyword, orders]);

  if (!keyword) {
    return (
      <>
        <label className="search">
          <SearchIcon size={16} />
          <input
            value={query}
            placeholder="输入箱号或订单号"
            inputMode="search"
            onChange={(event) => onQueryChange(event.target.value)}
          />
        </label>
        <div className="hintcard">
          箱子是乱放的：拿起一箱，输箱号就能找到它属于哪张单。
          <br />
          不满的箱在确认时改数量、选原因。
          <br />
          试试输入 <b>005</b> 或 <b>26251</b>。
        </div>
        <div className="section-title">
          <strong>最近订单</strong>
          <span>点一下切单</span>
        </div>
        <div className="chips">
          {orders.map((order) => (
            <button
              type="button"
              key={order.id}
              className="chip"
              onClick={() => onQueryChange(order.no)}
            >
              {order.no}
            </button>
          ))}
        </div>
        <div className="empty">输箱号或订单号开始收货</div>
      </>
    );
  }

  return (
    <>
      <label className="search">
        <SearchIcon size={16} />
        <input
          value={query}
          placeholder="输入箱号或订单号"
          inputMode="search"
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </label>

      {result.orderMatches.map((order) => {
        const stats = orderStats(order);
        const status = orderStatus(order, records);
        return (
          <div className="card" key={order.id}>
            <div className="row">
              <span className="orderno">{order.no}</span>
              <Tag tone={tagTone(status)}>{status}</Tag>
            </div>
            <div className="row">
              <span className="meta">
                {order.customer} · {order.lines.length} 款 · {stats.pairs} 双
              </span>
              <span className="meta">
                {order.receivingError ? (
                  "暂不能收货"
                ) : (
                  <>
                    收 {stats.receivedBoxes} / {stats.totalBoxes} 箱
                  </>
                )}
              </span>
            </div>
            {order.receivingError ? (
              <div className="order-issue" role="note">
                {order.receivingError}
              </div>
            ) : (
              <div className="boxgrid">
                {order.lines.flatMap((line) =>
                  line.boxes.map((box) => {
                    const received = Boolean(box.receivedAt);
                    const short = box.act < box.exp;
                    const className = `bch${received ? " on" : short ? " miss" : ""}${
                      received && short ? " short" : ""
                    }`;
                    return (
                      <button
                        type="button"
                        key={`${line.id}-${box.no}`}
                        className={className}
                        onClick={() => onOpenReceive(order.id, box.no)}
                      >
                        {box.no}
                        <small>
                          {box.act}/{box.exp}
                        </small>
                      </button>
                    );
                  }),
                )}
              </div>
            )}
          </div>
        );
      })}

      {result.boxMatches.length > 0 ? (
        <>
          <div className="section-title">
            <strong>箱号结果</strong>
            <span>{result.boxMatches.length} 箱</span>
          </div>
          {result.boxMatches.slice(0, 20).map(({ order, line, box }) => {
            const received = Boolean(box.receivedAt);
            const short = box.act < box.exp;
            const statusText = received ? (short ? "已收·未满" : "已收") : short ? "未满" : "未收";
            const tone = short ? "red" : received ? "green" : "gray";
            return (
              <div className="card" key={`${order.id}-${line.id}-${box.no}`}>
                <div className="row">
                  <span className="orderno box-result-title">
                    {order.no} · {line.dev}
                  </span>
                  <Tag tone={tone}>{statusText}</Tag>
                </div>
                <div className="row">
                  <span className="meta">
                    箱 {box.no} · {box.act} 双 · {order.customer}
                  </span>
                  {received ? (
                    <span className="meta small">{box.receivedAt}</span>
                  ) : (
                    <button
                      type="button"
                      className="btn sm dark"
                      onClick={() => onOpenReceive(order.id, box.no)}
                    >
                      确认已收
                    </button>
                  )}
                </div>
                {short ? (
                  <div className="meta small red box-short-tip">
                    未满 {box.act}/{box.exp} 双 · {box.reason || "未填原因"}
                  </div>
                ) : null}
              </div>
            );
          })}
        </>
      ) : result.orderMatches.length === 0 ? (
        <div className="empty">
          没有找到「{query}」
          <br />
          箱号可能重复，试试带上订单号
        </div>
      ) : null}
    </>
  );
}
