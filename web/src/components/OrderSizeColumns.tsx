import { Tag, Tooltip, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import type { OrderStyleSizeColumn } from "../types/order";
import "./orderSizeColumns.css";

export function SizeType({ sizes }: { sizes?: Record<string, number> }) {
  const keys = Object.entries(sizes || {}).filter(([, count]) => count > 0).map(([size]) => size);
  if (keys.length === 0) return <Typography.Text type="secondary">—</Typography.Text>;
  return <div className="order-style-size-types">
    {keys.some((size) => !size.includes("/")) && <Tag color="blue">单码</Tag>}
    {keys.some((size) => size.includes("/")) && <Tag color="orange">双码</Tag>}
  </div>;
}

function SizeCount({ sizes, column }: { sizes?: Record<string, number>; column: OrderStyleSizeColumn }) {
  const values = sizes || {};
  const keys = Object.entries(values).filter(([, count]) => count > 0).map(([size]) => size);
  if (keys.length === 0) return null;
  const single = column.key.includes("/") ? 0 : values[column.key] || 0;
  const pairedKey = column.key.includes("/") ? column.key : column.doubleLabel ? `${column.label}/${column.doubleLabel}` : undefined;
  const paired = pairedKey ? values[pairedKey] || 0 : 0;
  if (single === 0 && paired === 0) return null;
  const count = (value: number) => value.toLocaleString("zh-CN");
  if (keys.some((size) => !size.includes("/")) && keys.some((size) => size.includes("/"))) {
    return <div className="order-style-mixed-count">
      <span>{single > 0 && <><small>单</small>{count(single)}</>}</span>
      <span>{paired > 0 && <><small>双</small>{count(paired)}</>}</span>
    </div>;
  }
  return count(single + paired);
}

export function createSizeColumns<Row>(schema: OrderStyleSizeColumn[], getSizes: (row: Row) => Record<string, number> | undefined,
  fixedType?: "left", getError?: (row: Row) => string | null | undefined): ColumnsType<Row> {
  return [
    { title: "单 / 双码", key: "sizeType", width: 80, fixed: fixedType, align: "center",
      render: (_, row) => getError?.(row) ? <Tooltip title={getError(row)}><Tag color="orange">待核对</Tag></Tooltip>
        : <SizeType sizes={getSizes(row)} /> },
    ...schema.map((column) => ({
      title: <span className="order-style-report-size-heading"
        aria-label={column.doubleLabel ? `双码 ${column.doubleLabel}，单码 ${column.label}` : `单码 ${column.label}`}>
        <span className={`order-style-report-size-top${column.doubleLabel ? " has-comparison" : ""}`}>{column.doubleLabel || "\u00a0"}</span>
        <span>{column.label}</span>
      </span>,
      key: `size:${column.key}`, width: 52, align: "right" as const, className: "order-style-size-value",
      onHeaderCell: () => ({ className: "order-style-report-size-header" }),
      render: (_: unknown, row: Row) => <SizeCount sizes={getSizes(row)} column={column} />,
    })),
  ];
}

export function mergeSizeColumns(rows: { sizeColumns?: OrderStyleSizeColumn[] }[]) {
  const columns = new Map<string, OrderStyleSizeColumn>();
  rows.forEach((row) => row.sizeColumns?.forEach((column) => {
    if (!columns.has(column.key)) columns.set(column.key, column);
  }));
  return [...columns.values()];
}

export function sizeColumnLabels(schema: OrderStyleSizeColumn[]) {
  return Object.fromEntries(schema.map((column) => [`size:${column.key}`,
    column.doubleLabel ? `${column.doubleLabel} / ${column.label}` : column.label]));
}
