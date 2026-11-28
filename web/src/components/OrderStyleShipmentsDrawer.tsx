import { EyeOutlined, ReloadOutlined } from "@ant-design/icons";
import { Alert, Button, Drawer, Empty, List, Pagination, Tag, Typography } from "antd";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchOrderStyleShipments } from "../api/shippingNoteApi";
import type { ShippingNoteTask } from "../types/order";
import { formatEmpty } from "../utils/format";

export interface StyleShipmentScope {
  key: string;
  developmentNo: string;
  orderNo?: string;
  customerId?: number;
}

export default function OrderStyleShipmentsDrawer({
  scope,
  onClose,
}: {
  scope: StyleShipmentScope;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [records, setRecords] = useState<ShippingNoteTask[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetchOrderStyleShipments(
      {
        key: scope.key,
        orderNo: scope.orderNo,
        customerId: scope.customerId,
        page,
        size: 20,
      },
      controller.signal,
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        const lastPage = Math.max(1, Math.ceil(data.total / 20));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setRecords(data.records);
        setTotal(data.total);
      })
      .catch((reason) => {
        if (controller.signal.aborted) return;
        setRecords([]);
        setTotal(0);
        setError(reason instanceof Error ? reason.message : "关联出货单加载失败");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [scope.key, scope.orderNo, scope.customerId, page, refresh]);

  return (
    <Drawer
      open
      width={760}
      onClose={onClose}
      className="order-style-shipments-drawer"
      title={`${scope.developmentNo || "款号未填写"} · 出货单`}
      extra={
        <Button
          icon={<ReloadOutlined />}
          disabled={loading}
          onClick={() => setRefresh((value) => value + 1)}
        >
          刷新
        </Button>
      }
    >
      <div className="order-style-shipment-scope">
        <Typography.Text type="secondary">当前筛选范围内，该款关联的出货单</Typography.Text>
        {scope.orderNo && <Tag>订单筛选：{scope.orderNo}</Tag>}
      </div>
      {error ? (
        <Alert
          type="error"
          showIcon
          message="关联出货单加载失败"
          description={error}
          action={<Button onClick={() => setRefresh((value) => value + 1)}>重试</Button>}
        />
      ) : (
        <>
          {!loading && (
            <Typography.Paragraph type="secondary">共 {total} 张出货单</Typography.Paragraph>
          )}
          <List
            loading={loading}
            split={false}
            dataSource={records}
            locale={{
              emptyText: (
                <Empty
                  description={
                    <>
                      <div>暂无关联出货单</div>
                      <Typography.Text type="secondary">
                        手工标记的出货记录可在订单明细中查看
                      </Typography.Text>
                    </>
                  }
                />
              ),
            }}
            renderItem={(task) => (
              <List.Item className="order-style-shipment-card">
                <div className="order-style-shipment-head">
                  <Typography.Text strong>{task.taskNo || task.printNo}</Typography.Text>
                  <Button
                    type="link"
                    icon={<EyeOutlined />}
                    onClick={() => {
                      onClose();
                      navigate(`/tasks/shipping-note?previewTask=${task.id}`);
                    }}
                  >
                    查看出货单
                  </Button>
                </div>
                <div className="order-style-shipment-meta">
                  <span>
                    出货日期 <strong>{formatEmpty(task.shippingDate)}</strong>
                  </span>
                  <span>
                    收货单位 <strong>{formatEmpty(task.recipientName)}</strong>
                  </span>
                </div>
                <div className="order-style-shipment-orders">
                  订单号：{formatEmpty(task.invoiceNos)}
                </div>
                <div className="order-style-shipment-totals">
                  <span>
                    整单 <strong>{task.totalCartonCount ?? "—"}</strong> 箱 ·{" "}
                    <strong>{task.totalPairs ?? "—"}</strong> 双
                  </span>
                  <Typography.Text type="secondary">{task.itemCount ?? "—"} 条明细</Typography.Text>
                </div>
              </List.Item>
            )}
          />
          {total > 20 && (
            <Pagination
              current={page}
              pageSize={20}
              total={total}
              showSizeChanger={false}
              onChange={setPage}
              className="order-style-shipment-pagination"
            />
          )}
        </>
      )}
    </Drawer>
  );
}
