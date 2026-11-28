import { ArrowLeftOutlined, FileAddOutlined, ReloadOutlined } from "@ant-design/icons";
import { App, Button, Empty, Space, Statistic, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import type { TableRowSelection } from "antd/es/table/interface";
import type { Key } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  fetchReceivingRecord,
  cancelReceivingRecord,
  markReceivingRecordBoxFull,
} from "../api/receivingRecordApi";
import type {
  ReceivingOrderStatus,
  ReceivingRecord,
  ReceivingRecordBox,
  ReceivingRecordOrder,
} from "../types/receiving";
import {
  getLineStats,
  getOrderStats,
  getOrderStatus,
  getRecordStats,
  getRecordStatus,
  orderStatusColor,
  recordStatusColor,
} from "../utils/receiving";
import { formatDateTime, formatEmpty } from "../utils/format";

interface OrderRow {
  order: ReceivingRecordOrder;
  status: ReceivingOrderStatus;
  totalBoxes: number;
  receivedBoxes: number;
  missingBoxes: number;
  shortBoxes: number;
}

export default function ReceivingRecordDetailPage() {
  const { id } = useParams();
  const recordId = Number(id);
  const navigate = useNavigate();
  const { message, modal } = App.useApp();
  const [record, setRecord] = useState<ReceivingRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedOrderIds, setSelectedOrderIds] = useState<number[]>([]);

  const loadRecord = useCallback(async () => {
    if (!recordId) {
      setRecord(null);
      return;
    }
    setLoading(true);
    try {
      const data = await fetchReceivingRecord(recordId);
      setRecord(data);
      if (!data) {
        message.error("收货记录不存在");
      }
    } catch (error) {
      setRecord(null);
      message.error(error instanceof Error ? error.message : "收货记录加载失败");
    } finally {
      setLoading(false);
    }
  }, [message, recordId]);

  useEffect(() => {
    void loadRecord();
  }, [loadRecord]);

  const orderRows = useMemo<OrderRow[]>(() => {
    if (!record) {
      return [];
    }
    return record.orders.map((order) => ({
      order,
      status: getOrderStatus(order, record.shippedOrderIds, record.cancelled),
      ...getOrderStats(order),
    }));
  }, [record]);

  const readyOrderIds = useMemo(
    () => orderRows.filter((row) => row.status === "已齐套").map((row) => row.order.orderId),
    [orderRows],
  );

  useEffect(() => {
    if (!record) {
      setSelectedOrderIds([]);
      return;
    }
    const selectable = new Set(
      record.orders
        .filter(
          (order) => getOrderStatus(order, record.shippedOrderIds, record.cancelled) === "已齐套",
        )
        .map((order) => order.orderId),
    );
    setSelectedOrderIds((current) => current.filter((orderId) => selectable.has(orderId)));
  }, [record]);

  const recordStats = record ? getRecordStats(record) : null;
  const recordStatus = record ? getRecordStatus(record) : "待开单";

  const markFull = useCallback(
    (order: ReceivingRecordOrder, lineId: string, box: ReceivingRecordBox) => {
      if (!record || record.cancelled) {
        return;
      }
      if (record.shippedOrderIds.includes(order.orderId)) {
        message.warning("该订单已开出货单，不能再补满");
        return;
      }
      modal.confirm({
        title: `把箱 ${box.cartonNo} 标记为补满？`,
        content: `实收将从 ${box.actualPairs} 双改为 ${box.expectedPairs} 双，未满原因会清空。`,
        okText: "标记补满",
        cancelText: "取消",
        onOk: async () => {
          try {
            await markReceivingRecordBoxFull(record.id, order.orderId, lineId, box.cartonNo);
            message.success(`箱 ${box.cartonNo} 已标记补满`);
            await loadRecord();
          } catch (error) {
            message.error(error instanceof Error ? error.message : "标记补满失败");
            throw error;
          }
        },
      });
    },
    [loadRecord, message, modal, record],
  );

  const columns = useMemo<ColumnsType<OrderRow>>(
    () => [
      {
        title: "订单号",
        dataIndex: ["order", "orderNo"],
        width: 140,
        render: (value?: string) => formatEmpty(value),
      },
      {
        title: "客户",
        dataIndex: ["order", "customerName"],
        width: 120,
        render: (value?: string) => formatEmpty(value),
      },
      {
        title: "款数",
        width: 80,
        align: "right",
        render: (_, row) => row.order.lines.length,
      },
      {
        title: "应收 / 实收箱",
        width: 130,
        align: "right",
        render: (_, row) => `${row.totalBoxes} / ${row.receivedBoxes}`,
      },
      {
        title: "缺箱",
        dataIndex: "missingBoxes",
        width: 80,
        align: "right",
      },
      {
        title: "未满",
        dataIndex: "shortBoxes",
        width: 80,
        align: "right",
        render: (value: number) =>
          value > 0 ? <span className="receiving-warning">{value}</span> : value,
      },
      {
        title: "状态",
        dataIndex: "status",
        width: 100,
        render: (status: ReceivingOrderStatus) => (
          <Tag color={orderStatusColor(status)}>{status}</Tag>
        ),
      },
    ],
    [],
  );

  const rowSelection: TableRowSelection<OrderRow> = {
    selectedRowKeys: selectedOrderIds,
    onChange: (keys: Key[]) => setSelectedOrderIds(keys.map(Number)),
    getCheckboxProps: (row) => ({
      disabled: row.status !== "已齐套",
    }),
  };

  const openShippingNote = () => {
    if (!record || record.cancelled || selectedOrderIds.length === 0) {
      return;
    }
    const selectedRows = orderRows.filter((row) => selectedOrderIds.includes(row.order.orderId));
    if (selectedRows.some((row) => row.status !== "已齐套")) {
      message.warning("只有已齐套的订单可以开出货单");
      return;
    }
    navigate(
      `/tasks/shipping-note?receivingRecordId=${record.id}&orderIds=${selectedOrderIds.join(",")}`,
    );
  };

  const cancelRecord = () => {
    if (!record || record.cancelled) return;
    modal.confirm({
      title: "取消这张收货记录？",
      content: `本次 ${record.receivedBoxCount} 箱将恢复为未收，可重新收货。记录保留为“已取消”。`,
      okText: "取消收货",
      okButtonProps: { danger: true },
      cancelText: "保留记录",
      onOk: async () => {
        setLoading(true);
        try {
          const cancelled = await cancelReceivingRecord(record.id);
          setRecord(cancelled);
          setSelectedOrderIds([]);
          message.success("收货已取消，可重新收货");
        } catch (error) {
          message.error(error instanceof Error ? error.message : "取消失败，请重试");
          throw error;
        } finally {
          setLoading(false);
        }
      },
    });
  };

  if (!record) {
    return (
      <div className="workspace">
        <div className="toolbar-band">
          <div>
            <Typography.Title level={3}>收货记录详情</Typography.Title>
            <Typography.Text type="secondary">加载收货记录中</Typography.Text>
          </div>
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate("/receiving-records")}>
            返回列表
          </Button>
        </div>
        <div className="page-panel">
          <Empty description={loading ? "加载中" : "收货记录不存在"} />
        </div>
      </div>
    );
  }

  return (
    <div className="workspace">
      <div className="toolbar-band">
        <div>
          <Space align="center" wrap>
            <Typography.Title level={3}>{record.recordNo}</Typography.Title>
            <Tag color={recordStatusColor(recordStatus)}>{recordStatus}</Tag>
          </Space>
          <Typography.Text type="secondary">
            收货时间 {formatDateTime(record.finishedAt)} · 收货人 {formatEmpty(record.operator)}
          </Typography.Text>
        </div>
        <Space wrap>
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate("/receiving-records")}>
            返回列表
          </Button>
          {!record.cancelled && (
            <Button
              danger
              disabled={loading || record.cancellable === false}
              onClick={cancelRecord}
              title={record.cancellable === false ? "请先处理关联出货单" : undefined}
            >
              取消收货
            </Button>
          )}
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadRecord()}>
            刷新
          </Button>
          <Button icon={<FileAddOutlined />} onClick={() => navigate("/tasks/shipping-note")}>
            手工开出货单
          </Button>
        </Space>
      </div>

      {recordStats ? (
        <div className="statistics-summary-grid">
          <div className="statistics-metric">
            <Statistic title="订单数" value={recordStats.orderCount} />
          </div>
          <div className="statistics-metric">
            <Statistic title="实收箱" value={recordStats.receivedBoxCount} />
          </div>
          <div className="statistics-metric">
            <Statistic title="实收双" value={recordStats.receivedPairs} />
          </div>
          <div className="statistics-metric">
            <Statistic
              title="未满箱"
              value={recordStats.shortBoxCount}
              valueStyle={recordStats.shortBoxCount > 0 ? { color: "#b42318" } : undefined}
            />
          </div>
          <div className="statistics-metric">
            <Statistic
              title="开单进度"
              value={`${recordStats.shippedOrderCount} / ${recordStats.orderCount}`}
            />
          </div>
        </div>
      ) : null}

      <div className="page-panel receiving-record-orders">
        <div className="receiving-table-heading">
          <div>
            <Typography.Title level={4}>订单</Typography.Title>
            <Typography.Text type="secondary">
              {record.cancelled
                ? "记录已取消，以下为取消前的收货内容，不计入当前收货数量。"
                : "只有已齐套的订单可以开单；未满箱先标记补满，缺箱订单等下次收货。"}
            </Typography.Text>
          </div>
          <Space wrap>
            <Button
              size="small"
              disabled={readyOrderIds.length === 0}
              onClick={() => setSelectedOrderIds(readyOrderIds)}
            >
              全选可出
            </Button>
            <Button
              size="small"
              disabled={selectedOrderIds.length === 0}
              onClick={() => setSelectedOrderIds([])}
            >
              清空选择
            </Button>
          </Space>
        </div>

        <Table
          rowKey={(row) => row.order.orderId}
          loading={loading}
          columns={columns}
          dataSource={orderRows}
          rowSelection={rowSelection}
          scroll={{ x: 860 }}
          className="data-table"
          expandable={{
            expandedRowRender: (row) => (
              <OrderBoxDetail
                order={row.order}
                onMarkFull={
                  row.status === "已开单" || row.status === "已取消"
                    ? undefined
                    : (lineId, box) => markFull(row.order, lineId, box)
                }
              />
            ),
            rowExpandable: (row) => row.order.lines.length > 0,
          }}
        />
      </div>

      <div className="receiving-action-bar">
        <span>
          已选 <strong>{selectedOrderIds.length}</strong> 单
        </span>
        <Space>
          <Button
            disabled={readyOrderIds.length === 0}
            onClick={() => setSelectedOrderIds(readyOrderIds)}
          >
            全选可出
          </Button>
          <Button
            type="primary"
            icon={<FileAddOutlined />}
            disabled={selectedOrderIds.length === 0}
            onClick={openShippingNote}
          >
            开出货单
          </Button>
        </Space>
      </div>
    </div>
  );
}

function OrderBoxDetail({
  order,
  onMarkFull,
}: {
  order: ReceivingRecordOrder;
  onMarkFull?: (lineId: string, box: ReceivingRecordBox) => void;
}) {
  return (
    <div className="receiving-box-detail">
      {order.lines.map((line) => {
        const stats = getLineStats(line);
        return (
          <div className="receiving-line" key={line.id}>
            <div className="receiving-line-head">
              <strong>{line.developmentNo}</strong>
              <span className="receiving-line-meta">
                收 {stats.receivedBoxes}/{stats.totalBoxes} 箱
                {stats.missingBoxes ? ` · 缺 ${stats.missingBoxes} 箱` : ""}
                {stats.shortBoxes ? ` · 未满 ${stats.shortBoxes} 箱` : ""}
              </span>
            </div>
            {line.boxes.map((box) => {
              const short = box.received && box.actualPairs < box.expectedPairs;
              const state = !box.received ? "未收" : short ? "未满" : "满箱";
              return (
                <div className="receiving-box-row" key={`${line.id}-${box.cartonNo}`}>
                  <strong>箱 {box.cartonNo}</strong>
                  <span>
                    {box.actualPairs} / {box.expectedPairs} 双
                  </span>
                  <span
                    className={`receiving-box-state${short ? " short" : ""}${
                      !box.received ? " missing" : ""
                    }`}
                  >
                    {state}
                    {short && box.shortReason ? ` · ${box.shortReason}` : ""}
                  </span>
                  <span>
                    {short && onMarkFull ? (
                      <Button size="small" onClick={() => onMarkFull(line.id, box)}>
                        标记补满
                      </Button>
                    ) : null}
                  </span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
