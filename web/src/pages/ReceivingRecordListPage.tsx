import {
  FileAddOutlined,
  ReloadOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { App, Button, Form, Input, Select, Space, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchReceivingRecords } from "../api/receivingRecordApi";
import type {
  ReceivingRecord,
  ReceivingRecordQueryParams,
  ReceivingRecordStatus,
} from "../types/receiving";
import {
  getRecordStats,
  getRecordStatus,
  recordStatusColor,
} from "../utils/receiving";
import { formatDateTime, formatEmpty } from "../utils/format";

interface ReceivingRecordRow {
  record: ReceivingRecord;
  status: ReceivingRecordStatus;
  orderCount: number;
  receivedBoxCount: number;
  receivedPairs: number;
  shortBoxCount: number;
  shippedOrderCount: number;
  lineCount: number;
  shippedLineCount: number;
}

const statusOptions = [
  { value: "待开单", label: "待开单" },
  { value: "部分开单", label: "部分开单" },
  { value: "已完成", label: "已完成" },
  { value: "已取消", label: "已取消" },
];

export default function ReceivingRecordListPage() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [form] = Form.useForm<ReceivingRecordQueryParams>();
  const [rows, setRows] = useState<ReceivingRecordRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [total, setTotal] = useState(0);

  const loadRecords = useCallback(
    async (nextPage = page, nextSize = size) => {
      setLoading(true);
      try {
        const result = await fetchReceivingRecords({
          ...form.getFieldsValue(),
          page: nextPage,
          size: nextSize,
        });
        setRows(
          result.records.map((record) => ({
            record,
            status: getRecordStatus(record),
            ...getRecordStats(record),
          })),
        );
        setPage(result.page || nextPage);
        setSize(result.size || nextSize);
        setTotal(result.total);
      } catch (error) {
        setRows([]);
        message.error(error instanceof Error ? error.message : "收货记录加载失败");
      } finally {
        setLoading(false);
      }
    },
    [form, message, page, size],
  );

  useEffect(() => {
    void loadRecords(1, size);
  }, []);

  const columns = useMemo<ColumnsType<ReceivingRecordRow>>(
    () => [
      {
        title: "收货时间",
        dataIndex: ["record", "finishedAt"],
        width: 170,
        render: (value?: string) => formatDateTime(value),
      },
      {
        title: "记录号",
        dataIndex: ["record", "recordNo"],
        width: 110,
        render: (value?: string) => formatEmpty(value),
      },
      {
        title: "收货人",
        dataIndex: ["record", "operator"],
        width: 100,
        render: (value?: string) => formatEmpty(value),
      },
      {
        title: "订单数",
        dataIndex: "orderCount",
        width: 90,
        align: "right",
      },
      {
        title: "实收箱",
        dataIndex: "receivedBoxCount",
        width: 90,
        align: "right",
      },
      {
        title: "实收双",
        dataIndex: "receivedPairs",
        width: 90,
        align: "right",
      },
      {
        title: "未满箱",
        dataIndex: "shortBoxCount",
        width: 90,
        align: "right",
        render: (value: number) => (value > 0 ? <span className="receiving-warning">{value}</span> : value),
      },
      {
        title: "已开款 / 总款",
        width: 100,
        align: "right",
        render: (_, row) => `${row.shippedLineCount} / ${row.lineCount}`,
      },
      {
        title: "状态",
        dataIndex: "status",
        width: 100,
        render: (status: ReceivingRecordStatus) => (
          <Tag color={recordStatusColor(status)}>{status}</Tag>
        ),
      },
      {
        title: "操作",
        key: "actions",
        width: 100,
        fixed: "right",
        render: (_, row) => (
          <Button
            type="link"
            size="small"
            onClick={() => navigate(`/receiving-records/${row.record.id}`)}
          >
            查看
          </Button>
        ),
      },
    ],
    [navigate],
  );

  return (
    <div className="workspace">
      <div className="toolbar-band">
        <div>
          <Typography.Title level={3}>收货记录</Typography.Title>
          <Typography.Text type="secondary">
            手机收货结束后生成；PC 在这里补满箱、勾选已收齐满箱的款明细行开出货单。
          </Typography.Text>
        </div>
        <Space wrap>
          <Button
            icon={<FileAddOutlined />}
            onClick={() => navigate("/tasks/shipping-note")}
          >
            手工开出货单
          </Button>
          <Button icon={<ReloadOutlined />} onClick={() => void loadRecords(1, size)}>
            刷新
          </Button>
        </Space>
      </div>

      <div className="page-panel">
        <Form
          className="filter-form"
          form={form}
          layout="vertical"
          onFinish={() => void loadRecords(1, size)}
        >
          <Form.Item label="记录号 / 订单号 / 开发编号" name="keyword">
            <Input allowClear placeholder="输入记录号、订单号或开发编号" />
          </Form.Item>
          <Form.Item label="状态" name="status">
            <Select allowClear placeholder="全部状态" options={statusOptions} />
          </Form.Item>
          <Form.Item label="开始日期" name="startDate">
            <Input allowClear type="date" />
          </Form.Item>
          <Form.Item label="结束日期" name="endDate">
            <Input allowClear type="date" />
          </Form.Item>
          <Form.Item label=" " colon={false}>
            <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>
              查询
            </Button>
          </Form.Item>
        </Form>

        <Table
          rowKey={(row) => row.record.id}
          loading={loading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 1080 }}
          className="data-table receiving-record-table"
          pagination={{
            current: page,
            pageSize: size,
            total,
            showSizeChanger: true,
            onChange: (nextPage, nextSize) => void loadRecords(nextPage, nextSize),
          }}
        />
      </div>
    </div>
  );
}
