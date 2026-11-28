import { FileAddOutlined, ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { App, Button, Form, Input, Select, Space, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import type { Key } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchReceivedLines, markReceivingRecordBoxFull } from "../api/receivingRecordApi";
import type { ReceivedLine, ReceivedLineQuery, ReceivingRecordBox } from "../types/receiving";
import { getLineStats, getLineStatus, orderStatusColor } from "../utils/receiving";
import { formatDateTime, formatEmpty } from "../utils/format";

function readiness(row: ReceivedLine) {
  if (row.shippingStatus === "已开单") return "已收货" as const;
  return getLineStatus(
    row.line,
    {
      shippedOrderIds: [],
      shippedDetailIds: [],
    },
    row.orderId,
  );
}

export default function ReceivingRecordListPage() {
  const { message, modal } = App.useApp();
  const navigate = useNavigate();
  const [form] = Form.useForm<ReceivedLineQuery>();
  const loadSequence = useRef(0);
  const [rows, setRows] = useState<ReceivedLine[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1),
    [size, setSize] = useState(20),
    [total, setTotal] = useState(0);

  const loadLines = async (nextPage = page, nextSize = size, resetSelection = false) => {
    const sequence = ++loadSequence.current;
    setLoading(true);
    try {
      const data = await fetchReceivedLines({
        ...form.getFieldsValue(),
        page: nextPage,
        size: nextSize,
      });
      if (sequence !== loadSequence.current) return;
      setRows(data.records);
      setPage(data.page);
      setSize(data.size);
      setTotal(data.total);
      if (resetSelection) setSelected([]);
    } catch (error) {
      if (sequence !== loadSequence.current) return;
      setRows([]);
      setTotal(0);
      setSelected([]);
      message.error(error instanceof Error ? error.message : "收货明细加载失败");
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  };
  useEffect(() => {
    void loadLines(1, 20);
  }, []);

  const readyIds = useMemo(
    () =>
      rows
        .filter(
          (row) => row.shippingStatus === "未开单" && readiness(row) === "已齐套" && !row.issue,
        )
        .map((row) => row.line.orderDetailId!),
    [rows],
  );
  const markFull = (row: ReceivedLine, box: ReceivingRecordBox) => {
    if (!box.receivedRecordId || row.shippingStatus === "已开单") return;
    modal.confirm({
      title: `把箱 ${box.cartonNo} 标记为补满？`,
      content: `实收从 ${box.actualPairs} 双改为 ${box.expectedPairs} 双，未满原因会清空。`,
      okText: "标记补满",
      cancelText: "取消",
      onOk: async () => {
        try {
          await markReceivingRecordBoxFull(
            box.receivedRecordId!,
            row.orderId,
            row.line.id,
            box.cartonNo,
          );
          message.success("已标记补满");
          await loadLines(page, size, true);
        } catch (error) {
          message.error(error instanceof Error ? error.message : "补满失败");
          throw error;
        }
      },
    });
  };
  const columns: ColumnsType<ReceivedLine> = [
    { title: "订单号", dataIndex: "orderNo", width: 150, render: formatEmpty },
    { title: "客户", dataIndex: "customerName", width: 120, render: formatEmpty },
    {
      title: "款号 / 明细行",
      dataIndex: ["line", "developmentNo"],
      width: 170,
      render: (value, row) => (
        <>
          <div>{formatEmpty(value)}</div>
          {row.issue && <Typography.Text type="danger">{row.issue}</Typography.Text>}
        </>
      ),
    },
    {
      title: "收货编号",
      width: 240,
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          {row.receipts.map((source) => (
            <div key={source.recordId}>
              <Typography.Link onClick={() => navigate(`/receiving-records/${source.recordId}`)}>
                {source.recordNo}
              </Typography.Link>
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {formatDateTime(source.receivedAt)} · {source.boxCount} 箱 / {source.pairs} 双
                </Typography.Text>
              </div>
            </div>
          ))}
        </Space>
      ),
    },
    {
      title: "应收 / 实收箱",
      width: 115,
      align: "right",
      render: (_, row) => {
        const s = getLineStats(row.line);
        return `${s.totalBoxes} / ${s.receivedBoxes}`;
      },
    },
    {
      title: "实收双",
      width: 90,
      align: "right",
      render: (_, row) => getLineStats(row.line).actualPairs,
    },
    {
      title: "收货状态",
      width: 110,
      render: (_, row) => {
        const s = getLineStats(row.line),
          status = readiness(row);
        return (
          <>
            <Tag color={status === "已收货" ? "green" : orderStatusColor(status)}>{status}</Tag>
            {(s.missingBoxes > 0 || s.shortBoxes > 0) && (
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  缺 {s.missingBoxes} 箱 · 未满 {s.shortBoxes} 箱
                </Typography.Text>
              </div>
            )}
          </>
        );
      },
    },
    {
      title: "开单状态",
      dataIndex: "shippingStatus",
      width: 95,
      render: (value) => <Tag color={value === "已开单" ? "green" : "blue"}>{value}</Tag>,
    },
  ];

  return (
    <div className="workspace">
      <div className="toolbar-band">
        <div>
          <Typography.Title level={3}>收货明细</Typography.Title>
          <Typography.Text type="secondary">
            已收货的款统一列出，按开单状态筛选；勾选齐套满箱的款即可开出货单。
          </Typography.Text>
        </div>
        <Space wrap>
          <Button icon={<FileAddOutlined />} onClick={() => navigate("/tasks/shipping-note")}>
            手工开出货单
          </Button>
          <Button icon={<ReloadOutlined />} onClick={() => void loadLines(page, size, true)}>
            刷新
          </Button>
        </Space>
      </div>
      <div className="page-panel">
        <Form
          form={form}
          initialValues={{ shippingStatus: "未开单" }}
          className="filter-form"
          layout="vertical"
          onFinish={() => void loadLines(1, size, true)}
        >
          <Form.Item name="keyword" label="收货编号 / 订单号 / 款号">
            <Input allowClear placeholder="输入收货编号、订单号、款号或客户" />
          </Form.Item>
          <Form.Item name="shippingStatus" label="开单状态">
            <Select
              allowClear
              placeholder="全部状态"
              options={[
                { value: "未开单", label: "未开单" },
                { value: "已开单", label: "已开单" },
              ]}
            />
          </Form.Item>
          <Form.Item label=" ">
            <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>
              查询
            </Button>
          </Form.Item>
        </Form>
        <Table
          rowKey={(row) => row.line.orderDetailId ?? row.line.id}
          className="data-table receiving-ledger-table"
          loading={loading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 1250 }}
          rowSelection={{
            selectedRowKeys: selected,
            preserveSelectedRowKeys: true,
            onChange: (keys: Key[]) => {
              if (keys.length > 100) {
                message.warning("每次最多选择 100 款");
                return;
              }
              setSelected(keys.map(Number));
            },
            getCheckboxProps: (row) => ({
              disabled:
                readiness(row) !== "已齐套" || Boolean(row.issue) || !row.line.orderDetailId,
            }),
          }}
          expandable={{
            rowExpandable: (row) => row.line.boxes.length > 0,
            expandedRowRender: (row) => (
              <div className="receiving-box-detail">
                {row.line.boxes.map((box) => (
                  <div className="receiving-box-row" key={box.cartonNo}>
                    <strong>箱 {box.cartonNo}</strong>
                    <span>
                      {box.actualPairs} / {box.expectedPairs} 双
                    </span>
                    <span>
                      {!box.received
                        ? "未收"
                        : box.actualPairs < box.expectedPairs
                          ? "未满"
                          : "满箱"}
                    </span>
                    <span>
                      {row.shippingStatus === "未开单" &&
                        box.received &&
                        box.actualPairs < box.expectedPairs &&
                        box.receivedRecordId && (
                          <Button size="small" onClick={() => markFull(row, box)}>
                            标记补满
                          </Button>
                        )}
                    </span>
                  </div>
                ))}
              </div>
            ),
          }}
          pagination={{
            current: page,
            pageSize: size,
            total,
            showSizeChanger: true,
            onChange: (p, s) => void loadLines(p, s),
          }}
          locale={{ emptyText: "暂无符合条件的收货明细" }}
        />
      </div>
      <div className="receiving-action-bar">
        <span>
          已选 <strong>{selected.length}</strong> 款
        </span>
        <Space>
          <Button
            disabled={!readyIds.length}
            onClick={() => {
              const next = [...new Set([...selected, ...readyIds])];
              if (next.length > 100) {
                message.warning("每次最多选择 100 款");
                return;
              }
              setSelected(next);
            }}
          >
            选择本页可出
          </Button>
          <Button disabled={!selected.length} onClick={() => setSelected([])}>
            清空选择
          </Button>
          <Button
            type="primary"
            icon={<FileAddOutlined />}
            disabled={!selected.length}
            onClick={() =>
              navigate(`/tasks/shipping-note?receivingLines=1&detailIds=${selected.join(",")}`)
            }
          >
            开出货单
          </Button>
        </Space>
      </div>
    </div>
  );
}
