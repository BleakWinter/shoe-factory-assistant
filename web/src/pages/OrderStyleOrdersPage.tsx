import { ArrowLeftOutlined, DownloadOutlined, FileImageOutlined, PrinterOutlined, ReloadOutlined } from "@ant-design/icons";
import { Alert, App, Button, Image, Modal, Segmented, Space, Tag, Tooltip, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { fetchOrderStyle, generateSizeSummary } from "../api/orderApi";
import { useCustomers } from "../hooks/useCustomers";
import type { OrderStyleOrder, OrderStyleRecord, ShipmentStatusFilter } from "../types/order";
import { formatEmpty } from "../utils/format";
import { orderStyleListPath, parseOrderStyleQuery } from "../utils/orderStyleFilters";
import { printImage } from "../utils/printImage";
import ConfigurableTable from "../components/ConfigurableTable";
import { createSizeColumns, sizeColumnLabels } from "../components/OrderSizeColumns";
import "./orderStyleList.css";

function formatCount(value?: number | null) {
  return value == null ? "—" : value.toLocaleString("zh-CN");
}

const DEFAULT_HIDDEN_COLUMNS = ["upperMaterial", "liningMaterial", "outsole"];

export default function OrderStyleOrdersPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const customers = useCustomers();
  const [searchParams, setSearchParams] = useSearchParams();
  const styleKey = searchParams.get("style") || "";
  const query = useMemo(() => parseOrderStyleQuery(searchParams), [searchParams]);
  const [summary, setSummary] = useState<OrderStyleRecord>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [visibleColumns, setVisibleColumns] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const [preview, setPreview] = useState<{ url: string; filename: string; blob: Blob }>();
  const [printing, setPrinting] = useState(false);
  const printController = useRef<AbortController>();
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; printController.current?.abort(); };
  }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  useEffect(() => {
    let active = true;
    setSummary(undefined);
    setSelectedKeys([]);
    setError("");
    setLoading(Boolean(styleKey));
    if (!styleKey) {
      setError("请从款号列表选择要查看的款号");
      return;
    }
    fetchOrderStyle(styleKey, { customerId: query.customerId, orderNo: query.orderNo, shipmentStatus: query.shipmentStatus })
      .then((value) => {
        if (active) {
          setSummary(value);
          setSelectedKeys(value.orders.filter((row) => row.shipmentStatus === "UNSHIPPED" && row.hasSizeQuantities && row.detailId != null).map((row) => row.key));
        }
      })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "关联订单加载失败"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [styleKey, query.customerId, query.orderNo, query.shipmentStatus, refresh]);

  const selected = (summary?.orders || []).filter((row) => selectedKeys.includes(row.key)
    && row.shipmentStatus === "UNSHIPPED" && row.hasSizeQuantities && row.detailId != null);
  const sizeColumns = summary?.sizeColumns;

  async function generateImage() {
    if (!summary || selected.length === 0) return;
    setGenerating(true);
    try {
      const result = await generateSizeSummary(summary.developmentNo, selected.map((row) => row.detailId as number), visibleColumns);
      if (mounted.current) setPreview({ url: URL.createObjectURL(result.blob), filename: result.filename, blob: result.blob });
    } catch (reason) {
      if (mounted.current) message.error(reason instanceof Error ? reason.message : "尺码汇总图生成失败");
    } finally {
      if (mounted.current) setGenerating(false);
    }
  }

  function downloadImage() {
    if (!preview) return;
    const link = document.createElement("a");
    link.href = preview.url;
    link.download = preview.filename;
    link.click();
  }

  async function printPreview() {
    if (!preview || printing) return;
    const controller = new AbortController();
    printController.current = controller;
    setPrinting(true);
    try {
      await printImage(preview.blob, preview.filename, controller.signal);
    } catch (reason) {
      if (mounted.current && !controller.signal.aborted) {
        message.error(reason instanceof Error ? reason.message : "汇总图片打印失败，请重试");
      }
    } finally {
      if (printController.current === controller) printController.current = undefined;
      if (mounted.current) setPrinting(false);
    }
  }

  const columns = useMemo<ColumnsType<OrderStyleOrder>>(() => {
    const sizeHeaders = createSizeColumns<OrderStyleOrder>(sizeColumns || [], (row) => row.sizeQuantities, "left");
    return [
      {
        title: "订单流水号", key: "orderNo", width: 180, fixed: "left",
        render: (_, row) => <div className="order-style-order-info">
          <Typography.Text strong>{formatEmpty(row.order.orderNo)}</Typography.Text>
          <Typography.Text type="secondary">
            {customers.find((c) => c.id === row.order.customerId)?.name || row.order.customerName || "—"}
            {row.order.orderDate ? ` · ${row.order.orderDate}` : ""}
          </Typography.Text>
          <Typography.Text type="secondary">
            {(row.order.partCount || 0) > 1 ? `第${row.partNo}份 · ` : ""}
            {row.lineNo != null ? `第${row.lineNo}行` : `#${row.detailId}`}
          </Typography.Text>
          {row.sizeQuantitiesError ? <Tooltip title={row.sizeQuantitiesError}><Tag color="orange">尺码待核对</Tag></Tooltip>
            : !row.hasSizeQuantities && <Typography.Text type="secondary">暂无尺码</Typography.Text>}
        </div>,
      },
      { title: "款号", dataIndex: "developmentNo", width: 220, render: formatEmpty },
      { title: "面料", dataIndex: "upperMaterial", width: 260,
        render: (value?: string | null) => <div className="order-style-materials">{formatEmpty(value)}</div> },
      { title: "里料/垫脚", dataIndex: "liningMaterial", width: 220,
        render: (value?: string | null) => <div className="order-style-materials">{formatEmpty(value)}</div> },
      { title: "大底", dataIndex: "outsole", width: 240,
        render: (value?: string | null) => <div className="order-style-materials">{formatEmpty(value)}</div> },
      ...sizeHeaders,
      ...(!sizeColumns?.length ? [{ title: "尺码数量（双）", key: "emptySizes", width: 160,
        render: () => <Typography.Text type="secondary">暂无尺码</Typography.Text> }] : []),
      { title: "订单双数", dataIndex: "quantity", width: 90, fixed: "right", align: "right", render: formatCount },
      {
        title: "出货状态", dataIndex: "shipmentStatus", width: 90, fixed: "right", align: "center",
        render: (value: OrderStyleOrder["shipmentStatus"]) => value === "SHIPPED"
          ? <Tag color="green">已出货</Tag> : <Tag color="gold">未出货</Tag>,
      },
    ];
  }, [customers, sizeColumns]);

  return <div className="workspace order-style-page">
    <div className="page-panel order-style-heading">
      <div>
        <Button type="link" icon={<ArrowLeftOutlined />} className="order-style-back"
          onClick={() => navigate(orderStyleListPath(searchParams))}>返回款号列表</Button>
        <Typography.Title level={3}>{summary?.developmentNo || (styleKey.startsWith("UNNAMED:") ? "款号未填写" : styleKey) || "款号"} · 关联订单</Typography.Title>
        <Typography.Text type="secondary">{summary ? `${summary.orderCount} 笔订单，${summary.orders.length} 条明细` : "查看该款号对应的各条订单明细"}</Typography.Text>
      </div>
      <Space size={12} wrap>
        <Segmented<ShipmentStatusFilter> disabled={generating} value={query.shipmentStatus ?? "ALL"}
          options={[{ label: "未出货", value: "UNSHIPPED" }, { label: "已出货", value: "SHIPPED" }, { label: "全部", value: "ALL" }]}
          onChange={(shipmentStatus) => setSearchParams((prev) => {
            const next = new URLSearchParams(prev);
            if (shipmentStatus === "ALL") next.delete("shipmentStatus");
            else next.set("shipmentStatus", shipmentStatus);
            return next;
          })} />
        <Button disabled={generating} icon={<ReloadOutlined />} onClick={() => setRefresh((prev) => prev + 1)}>刷新</Button>
      </Space>
    </div>
    <div className="page-panel order-style-list-panel">
      {error && <Alert type="info" showIcon message={error} className="order-style-detail-message" />}
      <div className="order-style-detail-totals">
        <span>总双数 <strong>{formatCount(summary?.quantity)}</strong></span>
        <span>已出货 <strong className="order-style-shipped">{formatCount(summary?.shippedQuantity)}</strong></span>
        <span>未出货 <strong className="order-style-unshipped">{formatCount(summary?.unshippedQuantity)}</strong></span>
      </div>
      <div className="order-style-export-bar">
        <div>
          <Typography.Text>已选 {selected.length} 条未出货明细，共 {formatCount(selected.reduce((count, row) => count + (row.quantity || 0), 0))} 双</Typography.Text>
          <Typography.Text type="secondary">仅可选择已有尺码数据的未出货明细；表内各尺码数量单位为双</Typography.Text>
          <Typography.Text type="secondary">图片和打印按当前「显示列」生成</Typography.Text>
        </div>
        <Button type="primary" icon={<FileImageOutlined />} loading={generating}
          disabled={loading || selected.length === 0 || !summary?.developmentNo || visibleColumns.length === 0} onClick={() => void generateImage()}>生成未出货尺码汇总图</Button>
      </div>
      <ConfigurableTable<OrderStyleOrder> settingsKey="style-order-details" columnLabels={sizeColumnLabels(sizeColumns || [])}
        defaultHiddenKeys={DEFAULT_HIDDEN_COLUMNS} defaultsVersion="optional-materials-v1"
        onVisibleColumnsChange={setVisibleColumns} columnSettingsDisabled={generating}
        rowKey="key" loading={loading} columns={columns} dataSource={summary?.orders || []}
        className="order-style-summary-table size-quantity-table" size="middle"
        scroll={{ x: 480 + ((sizeColumns?.length || 0) * 52 || 160) }}
        rowSelection={{ fixed: true, selectedRowKeys: selectedKeys, onChange: (keys) => setSelectedKeys(keys.map(String)),
          getCheckboxProps: (row) => ({ disabled: generating || row.shipmentStatus !== "UNSHIPPED" || !row.hasSizeQuantities || row.detailId == null,
            title: row.shipmentStatus === "SHIPPED" ? "已出货明细不计入未出货汇总"
              : row.sizeQuantitiesError || (!row.hasSizeQuantities ? "该明细暂无尺码数据" : undefined) }) }}
        locale={{ emptyText: "暂无符合条件的订单明细" }}
        pagination={{ pageSize: 20, showSizeChanger: false, showTotal: (count) => `共 ${count} 条明细` }} />
    </div>
    <Modal open={Boolean(preview)} title="未出货尺码汇总图" width="min(1200px, 95vw)" onCancel={() => setPreview(undefined)}
      footer={<Space><Button onClick={() => setPreview(undefined)}>关闭</Button>
        <Button icon={<DownloadOutlined />} onClick={downloadImage}>下载图片</Button>
        <Button type="primary" icon={<PrinterOutlined />} loading={printing} onClick={() => void printPreview()}>打印</Button></Space>}>
      {preview && <Image src={preview.url} alt="未出货尺码汇总图" style={{ width: "100%" }} />}
    </Modal>
  </div>;
}
