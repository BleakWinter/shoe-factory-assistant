import { Alert, Button, Space, Tag, Typography } from "antd";
import { useNavigate } from "react-router-dom";
import type { ReceivingRework } from "../types/receiving";
import { formatDateTime } from "../utils/format";

export default function ReworkHistory({ rows, receipt = false }: { rows?: ReceivingRework[]; receipt?: boolean }) {
  const navigate = useNavigate();
  if (!rows?.length) return null;
  return (
    <Alert
      type="warning"
      style={{ marginBlock: 16 }}
      message={receipt
        ? "退回的箱子已从本次实收扣除，重做后请在手机重新收货。"
        : "以下问题款保留在原单明细中，不打印，也不计入本单出货合计。"}
      description={rows.map((row) => {
        const query = `?orderId=${row.orderId}&detailId=${row.detailId}`;
        return (
          <div key={row.detailId} style={{ marginTop: 12 }}>
            <Space wrap>
              <Tag color="error">问题款 · 已退回重做</Tag>
              <Typography.Text strong>{row.orderNo} / {row.developmentNo}</Typography.Text>
              <span>{row.cartonNos.length} 箱 · {row.pairs} 双</span>
              {receipt ? <span>原出货单 {row.taskNo}</span> : (
                <>
                  <Button size="small" onClick={() => navigate(`/tasks/outer-carton-label${query}`)}>重打外箱贴</Button>
                  <Button size="small" onClick={() => navigate(`/tasks/inner-box-label${query}`)}>重打内盒贴</Button>
                </>
              )}
            </Space>
            <div style={{ overflowWrap: "anywhere" }}>
              {formatDateTime(row.returnedAt)} · 箱号 {[...row.cartonNos].sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true })).join("、")}
              {row.reason && <div>退回原因　{row.reason}</div>}
            </div>
          </div>
        );
      })}
    />
  );
}
