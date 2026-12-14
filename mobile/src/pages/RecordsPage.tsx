import type { ReceivingRecord, RecordStatusFilter } from "../types";
import { Tag } from "../components/Tag";

interface RecordsPageProps {
  records: ReceivingRecord[];
  status: RecordStatusFilter;
  loading?: boolean;
  recordsTotal?: number;
  onStatusChange: (status: RecordStatusFilter) => void;
  onOpenRecord: (recordId: string) => void;
}

export function RecordsPage({
  records,
  status,
  loading = false,
  recordsTotal,
  onStatusChange,
  onOpenRecord,
}: RecordsPageProps) {
  return (
    <>
      <div className="record-filters">
        <label>
          <span className="meta">状态</span>
          <select
            aria-label="收货记录状态"
            value={status}
            onChange={(event) => onStatusChange(event.target.value as RecordStatusFilter)}
          >
            <option value="">全部</option>
            <option value="待开单">待开单</option>
            <option value="部分开单">部分开单</option>
            <option value="已完成">已完成</option>
            <option value="已取消">已取消</option>
          </select>
        </label>
        <span className="meta">{recordsTotal === undefined ? "" : `共 ${recordsTotal} 条`}</span>
      </div>
      {records.length === 0 ? (
        <div className="empty">
          {loading ? (
            "正在加载收货记录…"
          ) : status ? (
            `暂无${status}的收货记录`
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
                <span className="orderno record-no">{record.no}</span>
                <Tag tone={record.status === "已取消" ? "gray" : "blue"}>{record.status}</Tag>
              </div>
              <div className="meta">
                {record.time} · {record.boxCount} 箱 · {record.pairs} 双 · {record.orders.length}{" "}
                个订单
              </div>
              {record.status !== "已取消" && (
                <div className="meta small record-summary">
                  已开单 {record.shippedLineCount} 条 · 未开单 {record.unshippedLineCount} 条
                </div>
              )}
              {summary.length > 0 ? (
                <div
                  className={`meta small record-summary ${
                    record.shortOrders || record.missingOrders ? "red" : "green"
                  }`}
                >
                  {summary.join(" · ")}
                </div>
              ) : null}
              {!!record.reworks?.length && (
                <div className="meta small red record-tip">
                  问题款已退回重做 · {record.reworks.map(row => row.developmentNo).join("、")}
                </div>
              )}
              {record.status === "已取消" && record.boxCount > 0 ? (
                <div className="meta small muted record-tip">收货已取消，本次箱子可重新收货</div>
              ) : record.shortCount > 0 && (
                <div className="meta small red record-tip">本次有 {record.shortCount} 箱未满</div>
              )}
              <div className="row record-card-foot">
                <span className="meta small muted">一次收货 = 一张收货记录</span>
                <span className="linkbtn">查看明细 ›</span>
              </div>
            </div>
          );
        })
      )}
    </>
  );
}
