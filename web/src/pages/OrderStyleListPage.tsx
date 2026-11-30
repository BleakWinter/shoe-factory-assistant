import { ArrowRightOutlined, FileTextOutlined, ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { App, Button, Cascader, Form, Image, Input, Popover, Segmented, Select, Space, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { fetchDevelopmentNoOptions, fetchOrderStyles, toAssetUrl } from "../api/orderApi";
import type { DevelopmentNoOption, OrderRecord, OrderStyleQueryParams, OrderStyleRecord, ShipmentStatusFilter } from "../types/order";
import { orderStyleSearchParams, parseOrderStyleQuery } from "../utils/orderStyleFilters";
import { useCustomers } from "../hooks/useCustomers";
import ConfigurableTable from "../components/ConfigurableTable";
import OrderStyleShipmentsDrawer from "../components/OrderStyleShipmentsDrawer";
import type { StyleShipmentScope } from "../components/OrderStyleShipmentsDrawer";
import "./orderStyleList.css";

interface FilterValues {
  customerId?: number;
  orderNo?: string;
  developmentNoPaths?: string[][];
}

const DEFAULT_HIDDEN_COLUMNS = ["upperMaterials", "liningMaterials", "outsoles"];

function formatCount(value?: number | null) {
  return value == null ? "—" : value.toLocaleString("zh-CN");
}

function MaterialValues({ values }: { values?: string[] }) {
  if (!values?.length) return "—";
  return <div className="order-style-materials">
    {values.map((value) => <div key={value}>{value}</div>)}
  </div>;
}

function OrderTags({ row }: { row: OrderStyleRecord }) {
  const orders = [...new Map(row.orders.map(({ order }) => [order.id, order])).values()];
  if (orders.length === 0) return "—";

  const label = (order: OrderRecord) => order.orderNo?.trim() || `订单 #${order.id}`;
  const renderTag = (order: OrderRecord) => <Link key={order.id} className="order-style-order-link"
    to={`/orders/${order.id}/details`} state={{ order }}>
    <Tag color="blue">{label(order)}</Tag>
  </Link>;
  const visibleOrders = orders.slice(0, 2);
  const hiddenCount = orders.length - visibleOrders.length;
  const preview = <div className="order-style-order-tags">
    {visibleOrders.map(renderTag)}
    {hiddenCount > 0 && <button type="button" className="order-style-order-more"
      aria-label={`展开其余 ${hiddenCount} 个订单号`}>+{hiddenCount}</button>}
  </div>;

  return <Popover title={`订单号（${orders.length}）`} placement="topLeft" trigger={["hover", "click"]}
    mouseEnterDelay={0.2} content={<div className="order-style-order-tags order-style-order-popover">{orders.map(renderTag)}</div>}>
    <div aria-label={`查看全部 ${orders.length} 个订单号`}>{preview}</div>
  </Popover>;
}

function ShipmentStatus({ row }: { row: OrderStyleRecord }) {
  const hasShipped = row.orders.some((order) => order.shipmentStatus === "SHIPPED");
  const hasUnshipped = row.orders.some((order) => order.shipmentStatus === "UNSHIPPED");
  if (hasShipped && hasUnshipped) return <Tag color="orange">部分出货</Tag>;
  return hasShipped ? <Tag color="green">已出货</Tag> : <Tag color="gold">未出货</Tag>;
}

export default function OrderStyleListPage() {
  const customers = useCustomers();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { message } = App.useApp();
  const [form] = Form.useForm<FilterValues>();
  const [rows, setRows] = useState<OrderStyleRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [shipmentScope, setShipmentScope] = useState<StyleShipmentScope | null>(null);
  const [developmentNoOptions, setDevelopmentNoOptions] = useState<DevelopmentNoOption[]>([]);
  const query = useMemo(() => parseOrderStyleQuery(searchParams), [searchParams]);
  const setQuery = useCallback((next: OrderStyleQueryParams | ((prev: OrderStyleQueryParams) => OrderStyleQueryParams)) => {
    setSearchParams((prev) => orderStyleSearchParams(typeof next === "function" ? next(parseOrderStyleQuery(prev)) : next));
  }, [setSearchParams]);
  const [total, setTotal] = useState(0);
  const latestRequest = useRef(0);

  const loadStyles = useCallback(async (params: OrderStyleQueryParams) => {
    const requestId = ++latestRequest.current;
    setLoading(true);
    try {
      const page = await fetchOrderStyles(params);
      if (requestId !== latestRequest.current) return;
      const lastPage = Math.max(1, Math.ceil(page.total / (params.size ?? 20)));
      if ((params.page ?? 1) > lastPage) {
        setQuery((prev) => ({ ...prev, page: lastPage }));
        return;
      }
      setRows(page.records);
      setTotal(page.total);
    } catch (error) {
      if (requestId !== latestRequest.current) return;
      setRows([]);
      setTotal(0);
      message.error(error instanceof Error ? error.message : "款号汇总加载失败");
    } finally {
      if (requestId === latestRequest.current) setLoading(false);
    }
  }, [message, setQuery]);

  useEffect(() => {
    void loadStyles(query);
  }, [loadStyles, query]);
  useEffect(() => { setShipmentScope(null); }, [query]);
  useEffect(() => {
    const developmentNoPaths = (query.developmentNos || "").split(",").filter(Boolean).map((value) => {
      const parts = value.split("-");
      return parts.map((_, index) => parts.slice(0, index + 1).join("-"));
    });
    form.setFieldsValue({ customerId: query.customerId, orderNo: query.orderNo, developmentNoPaths });
  }, [form, query]);
  useEffect(() => {
    fetchDevelopmentNoOptions().then(setDevelopmentNoOptions).catch(() => setDevelopmentNoOptions([]));
  }, []);

  const submitFilters = (values: FilterValues) => {
    setQuery((prev) => ({
      customerId: values.customerId,
      orderNo: values.orderNo,
      developmentNos: (values.developmentNoPaths || []).map((path) => path[path.length - 1]).filter(Boolean).join(","),
      shipmentStatus: prev.shipmentStatus,
      page: 1,
      size: prev.size ?? 20,
    }));
  };

  const columns = useMemo<ColumnsType<OrderStyleRecord>>(() => [
    {
      title: "款号 / 开发编号", dataIndex: "developmentNo", width: 260,
      render: (value: string, row) => <div className="order-style-identity">
        {row.imageUrl
          ? <Image src={toAssetUrl(row.imageUrl)} width={44} height={44} className="order-style-thumbnail" preview={{ mask: "查看" }} />
          : <span className="order-style-image-empty">无图</span>}
        <Typography.Text strong>{value || "款号未填写"}</Typography.Text>
      </div>,
    },
    { title: "订单号", key: "orderNos", width: 260, render: (_, row) => <OrderTags row={row} /> },
    { title: "面料", dataIndex: "upperMaterials", width: 260, render: (values?: string[]) => <MaterialValues values={values} /> },
    { title: "里料/垫脚", dataIndex: "liningMaterials", width: 220, render: (values?: string[]) => <MaterialValues values={values} /> },
    { title: "大底", dataIndex: "outsoles", width: 240, render: (values?: string[]) => <MaterialValues values={values} /> },
    { title: "总双数", dataIndex: "quantity", width: 110, align: "right", render: (value: number) => <span className="order-style-total">{formatCount(value)}</span> },
    { title: "出货状态", key: "shipmentStatus", width: 110, align: "center", render: (_, row) => <ShipmentStatus row={row} /> },
    {
      title: "相关单据", key: "orders", width: 290, align: "center",
      render: (_, row) => <div className="order-style-document-actions">
        <Button type="link" icon={<ArrowRightOutlined />} onClick={() => {
          const params = orderStyleSearchParams(query);
          params.set("style", row.key);
          navigate(`/order-styles/orders?${params}`);
        }}>查看订单（{row.orderCount}）</Button>
        <Button type="link" icon={<FileTextOutlined />}
          disabled={!row.orders.some((order) => order.shipmentStatus === "SHIPPED")}
          onClick={() => setShipmentScope({ key: row.key, developmentNo: row.developmentNo,
            customerId: query.customerId, orderNo: query.orderNo })}>查看出货单</Button>
      </div>,
    },
  ], [navigate, query]);

  return <div className="workspace order-style-page">
    <div className="page-panel order-style-heading">
      <div>
        <Typography.Title level={3}>款号列表</Typography.Title>
        <Typography.Text type="secondary">同一款号汇总一行，点击订单号查看订单明细。</Typography.Text>
      </div>
      <Space size={12} wrap>
        <Segmented<ShipmentStatusFilter> value={query.shipmentStatus ?? "ALL"}
          options={[{ label: "未出货", value: "UNSHIPPED" }, { label: "已出货", value: "SHIPPED" }, { label: "全部", value: "ALL" }]}
          onChange={(shipmentStatus) => setQuery((prev) => ({ ...prev, shipmentStatus, page: 1 }))} />
        <Button icon={<ReloadOutlined />} onClick={() => void loadStyles(query)}>刷新</Button>
      </Space>
    </div>
    <div className="page-panel order-style-list-panel">
      <Form name="order-style-filters" form={form} layout="vertical" className="order-style-filter-form" onFinish={submitFilters}>
        <Form.Item name="customerId" label="客户"><Select allowClear placeholder="全部客户" options={customers.map((c) => ({ label: c.name, value: c.id }))} /></Form.Item>
        <Form.Item name="orderNo" label="订单流水号"><Input allowClear placeholder="搜索订单流水号" /></Form.Item>
        <Form.Item name="developmentNoPaths" label="款号 / 开发编号">
          <Cascader allowClear displayRender={(labels) => labels.join("-")} maxTagCount="responsive" multiple
            options={developmentNoOptions} placeholder="全部款号" showCheckedStrategy={Cascader.SHOW_CHILD} showSearch />
        </Form.Item>
        <Form.Item className="order-style-filter-actions"><Space>
          <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>查询</Button>
          <Button onClick={() => { form.resetFields(); setQuery((prev) => ({ page: 1, size: prev.size ?? 20, shipmentStatus: "ALL" })); }}>重置</Button>
        </Space></Form.Item>
      </Form>
      {query.shipmentStatus !== "ALL" && <Typography.Paragraph type="secondary" className="order-style-filter-note">
        当前仅汇总{query.shipmentStatus === "SHIPPED" ? "已出货" : "未出货"}的订单明细。
      </Typography.Paragraph>}
      <ConfigurableTable<OrderStyleRecord> settingsKey="style-list" rowKey="key" loading={loading} columns={columns} dataSource={rows} className="order-style-summary-table"
        defaultHiddenKeys={DEFAULT_HIDDEN_COLUMNS} defaultsVersion="optional-materials-v1"
        locale={{ emptyText: "暂无符合条件的款号" }} scroll={{ x: 1100 }}
        pagination={{ current: query.page, pageSize: query.size, total, showSizeChanger: true, showTotal: (count) => `共 ${count} 个款号` }}
        onChange={(pagination) => setQuery((prev) => ({ ...prev, page: pagination.current ?? 1, size: pagination.pageSize ?? 20 }))} />
    </div>
    {shipmentScope && <OrderStyleShipmentsDrawer key={JSON.stringify(shipmentScope)} scope={shipmentScope}
      onClose={() => setShipmentScope(null)} />}
  </div>;
}
