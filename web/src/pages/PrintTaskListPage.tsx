import {
  CheckCircleOutlined,
  DownloadOutlined,
  FileExcelOutlined,
  InboxOutlined,
  PrinterOutlined,
  ReloadOutlined,
} from "@ant-design/icons";
import { App, Button, Modal, Popover, Select, Space, Table, Tag, Typography, Upload } from "antd";
import type { ColumnsType } from "antd/es/table";
import type { UploadProps } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { appendOrderFile, reuploadOrderFile, uploadOrderFile } from "../api/orderApi";
import OrderExcelViewer from "../components/OrderExcelViewer";
import {
  fetchPrintTasks,
  downloadPrintTaskOriginal,
  generatePrintTaskPreview,
  markPrintTaskPrinted,
  regeneratePrintTaskPreview,
} from "../api/printTaskApi";
import PdfPreview from "../components/PdfPreview";
import { PRINT_TYPES } from "../types/order";
import type { PrintTask, PrintTaskStatus, PrintType } from "../types/order";
import { formatDateTime, formatEmpty } from "../utils/format";

const allowedExtensions = ["xlsx", "xls"];
const STYLE_NO_PREVIEW_LIMIT = 1;

function isAllowedFile(file: File) {
  // 前端先做一次扩展名校验，后端仍会再校验一遍。
  const extension = file.name.split(".").pop()?.toLowerCase();
  return Boolean(extension && allowedExtensions.includes(extension));
}

function renderTaskStatus(status: PrintTaskStatus) {
  // 后端存英文枚举，页面转成爸妈看得懂的中文状态。
  const map: Record<PrintTaskStatus, { color: string; label: string }> = {
    PENDING: { color: "gold", label: "待打印" },
    PRINTED: { color: "green", label: "已打印" },
    FAILED: { color: "red", label: "失败" },
    INVALID: { color: "default", label: "已失效" },
  };
  const item = map[status] || { color: "default", label: status };
  return <Tag color={item.color}>{item.label}</Tag>;
}

interface PrintTaskRow {
  key: string;
  orderId?: number;
  orderNo?: string;
  customerName?: string;
  originalFileName?: string;
  styleNos?: string[];
  totalPairs?: number;
  createdAt?: string;
  partNo?: number;
  partCount?: number;
  orderTask?: PrintTask;
  packingTask?: PrintTask;
}

function renderStyleNos(styleNos?: string[]) {
  // 一个订单可能有多个开发编号，用标签分开显示。
  if (!styleNos || styleNos.length === 0) {
    return "-";
  }
  const previewValues = styleNos.slice(0, STYLE_NO_PREVIEW_LIMIT);
  const hiddenCount = Math.max(styleNos.length - previewValues.length, 0);
  const shouldShowPopover = hiddenCount > 0 || styleNos.some((styleNo) => styleNo.length > 14);
  const preview = (
    <Space size={[4, 4]} wrap className="development-no-preview">
      {previewValues.map((styleNo) => (
        <Tag key={styleNo} className="development-no-tag">
          {styleNo}
        </Tag>
      ))}
      {hiddenCount > 0 ? (
        <Tag color="blue" className="development-no-count-tag">
          +{hiddenCount}
        </Tag>
      ) : null}
    </Space>
  );

  if (!shouldShowPopover) {
    return preview;
  }

  return (
    <Popover
      content={
        <Space size={[4, 4]} wrap className="development-no-popover">
          {styleNos.map((styleNo) => (
            <Tag key={styleNo} className="development-no-tag">
              {styleNo}
            </Tag>
          ))}
        </Space>
      }
      mouseEnterDelay={0.2}
      title={`开发编号（${styleNos.length}）`}
    >
      {preview}
    </Popover>
  );
}

function taskForPrintType(row: PrintTaskRow | null, printType: PrintType) {
  if (!row) {
    return undefined;
  }
  return printType === PRINT_TYPES.ORDER ? row.orderTask : row.packingTask;
}

function mergeTaskIntoRow(row: PrintTaskRow, task: PrintTask): PrintTaskRow {
  const nextRow = {
    ...row,
    orderId: row.orderId ?? task.orderId,
    orderNo: row.orderNo || task.orderNo,
    customerName: row.customerName || task.customerName,
    originalFileName: row.originalFileName || task.originalFileName,
    styleNos: row.styleNos && row.styleNos.length > 0 ? row.styleNos : task.styleNos,
    totalPairs: row.totalPairs ?? task.totalPairs,
    createdAt: row.createdAt || task.createdAt,
  };

  if (task.printType === PRINT_TYPES.ORDER) {
    return { ...nextRow, orderTask: task };
  }
  if (task.printType === PRINT_TYPES.PACKING) {
    return { ...nextRow, packingTask: task };
  }
  return nextRow;
}

function buildPrintTaskRows(tasks: PrintTask[]) {
  const groups = new Map<string, PrintTaskRow>();
  tasks.forEach((task) => {
    const key = String(task.orderId ?? task.orderNo ?? task.id);
    const current = groups.get(key) || { key };
    groups.set(key, mergeTaskIntoRow(current, task));
  });
  const rows = Array.from(groups.values());
  const rowsByOrderNo = new Map<string, PrintTaskRow[]>();
  rows.forEach((row) => {
    if (!row.orderNo) {
      return;
    }
    const sameOrderRows = rowsByOrderNo.get(row.orderNo) || [];
    sameOrderRows.push(row);
    rowsByOrderNo.set(row.orderNo, sameOrderRows);
  });
  rowsByOrderNo.forEach((sameOrderRows) => {
    sameOrderRows
      .sort((left, right) => {
        const createdAtCompare = (left.createdAt || "").localeCompare(right.createdAt || "");
        if (createdAtCompare !== 0) {
          return createdAtCompare;
        }
        return (left.orderId || 0) - (right.orderId || 0);
      })
      .forEach((row, index) => {
        row.partNo = index + 1;
        row.partCount = sameOrderRows.length;
      });
  });
  return rows;
}

function renderPrintFlags(row: PrintTaskRow) {
  const renderFlag = (label: string, task?: PrintTask) => {
    const color =
      task?.status === "PRINTED" ? "green" : task?.status === "FAILED" ? "red" : "default";
    return <Tag color={color}>{label}</Tag>;
  };

  return (
    <Space size={[4, 4]} wrap>
      {renderFlag("订单", row.orderTask)}
      {renderFlag("装箱单", row.packingTask)}
    </Space>
  );
}

function getRowStatus(row: PrintTaskRow): PrintTaskStatus {
  const rowTasks = [row.orderTask, row.packingTask].filter(Boolean) as PrintTask[];
  if (rowTasks.some((task) => task.status === "FAILED")) {
    return "FAILED";
  }
  if (rowTasks.length > 0 && rowTasks.every((task) => task.status === "PRINTED")) {
    return "PRINTED";
  }
  return "PENDING";
}

export default function PrintTaskListPage() {
  const { message } = App.useApp();
  // tasks 保存后端的订单/装箱单任务；页面再合并成一行，恢复以前的操作习惯。
  const [tasks, setTasks] = useState<PrintTask[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [appendingOrderId, setAppendingOrderId] = useState<number | null>(null);
  const [reuploadingOrderId, setReuploadingOrderId] = useState<number | null>(null);
  const [orderNoFilter, setOrderNoFilter] = useState<string>();
  const [activeRow, setActiveRow] = useState<PrintTaskRow | null>(null);
  const [activeTask, setActiveTask] = useState<PrintTask | null>(null);
  const [activePrintType, setActivePrintType] = useState<PrintType | "">("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewLoading, setPreviewLoading] = useState<PrintType | "">("");
  const [regenerating, setRegenerating] = useState(false);
  const [markingPrinted, setMarkingPrinted] = useState<PrintType | "">("");
  const [downloadingTaskId, setDownloadingTaskId] = useState<number | null>(null);
  const [viewRow, setViewRow] = useState<PrintTaskRow>();
  const viewTask = viewRow?.orderTask || viewRow?.packingTask;
  const downloadRequest = useRef<AbortController | null>(null);
  useEffect(() => () => downloadRequest.current?.abort(), []);
  const downloadOriginal = useCallback(async (row: PrintTaskRow) => {
    const task = row.orderTask || row.packingTask;
    if (!task || downloadRequest.current) return;
    const controller = new AbortController();
    downloadRequest.current = controller;
    setDownloadingTaskId(task.id);
    try {
      const result = await downloadPrintTaskOriginal(task.id, controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(result.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = result.filename;
      document.body.appendChild(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      message.success("原始 Excel 下载已开始");
    } catch (error) {
      if (!controller.signal.aborted) {
        message.error(error instanceof Error ? error.message : "下载失败，请重试");
      }
    } finally {
      if (downloadRequest.current === controller) {
        downloadRequest.current = null;
        if (!controller.signal.aborted) setDownloadingTaskId(null);
      }
    }
  }, [message]);

  const loadTasks = useCallback(async () => {
    // 刷新打印任务列表。上传成功后也会调用一次。
    setLoading(true);
    try {
      const data = await fetchPrintTasks();
      setTasks(data);
    } catch (error) {
      setTasks([]);
      message.error(error instanceof Error ? error.message : "打印订单加载失败");
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const uploadProps: UploadProps = {
    accept: ".xlsx,.xls",
    multiple: false,
    showUploadList: false,
    disabled: uploading || appendingOrderId !== null || reuploadingOrderId !== null || downloadingTaskId !== null,
    beforeUpload(file) {
      if (!isAllowedFile(file)) {
        message.error("请上传 xlsx 或 xls 订单文件");
        return Upload.LIST_IGNORE;
      }
      return true;
    },
    customRequest: async (options) => {
      // Ant Design Upload 默认会自己发请求，这里改成走我们的 uploadOrderFile。
      setUploading(true);
      try {
        const file = options.file as File;
        const result = await uploadOrderFile(file);
        options.onSuccess?.(result);
        message.success(`订单已上传，打印任务 ${result.printTaskNo || ""} 已创建，明细待手动识别`);
        await loadTasks();
      } catch (error) {
        const err = error instanceof Error ? error : new Error("上传失败");
        options.onError?.(err);
        message.error(err.message);
      } finally {
        setUploading(false);
      }
    },
  };

  const buildReuploadProps = useCallback(
    (row: PrintTaskRow): UploadProps => ({
      accept: ".xlsx,.xls",
      multiple: false,
      showUploadList: false,
      disabled: uploading || appendingOrderId !== null || reuploadingOrderId !== null || downloadingTaskId !== null,
      beforeUpload(file) {
        if (!isAllowedFile(file)) {
          message.error("请上传 xlsx 或 xls 订单文件");
          return Upload.LIST_IGNORE;
        }
        return true;
      },
      customRequest: async (options) => {
        if (!row.orderId) {
          const err = new Error("订单 ID 为空，不能重新上传");
          options.onError?.(err);
          message.error(err.message);
          return;
        }
        setReuploadingOrderId(row.orderId);
        try {
          const file = options.file as File;
          const result = await reuploadOrderFile(row.orderId, file);
          options.onSuccess?.(result);
          message.success(`订单 ${result.printTaskNo || result.orderNo || ""} 已重新上传，原文件已替换`);
          await loadTasks();
        } catch (error) {
          const err = error instanceof Error ? error : new Error("重新上传失败");
          options.onError?.(err);
          message.error(err.message);
        } finally {
          setReuploadingOrderId(null);
        }
      },
    }),
    [appendingOrderId, loadTasks, message, reuploadingOrderId, uploading, downloadingTaskId],
  );

  const buildAppendProps = useCallback(
    (row: PrintTaskRow): UploadProps => ({
      accept: ".xlsx,.xls",
      multiple: false,
      showUploadList: false,
      disabled: uploading || appendingOrderId !== null || reuploadingOrderId !== null || downloadingTaskId !== null,
      beforeUpload(file) {
        if (!isAllowedFile(file)) {
          message.error("请上传 xlsx 或 xls 订单文件");
          return Upload.LIST_IGNORE;
        }
        return true;
      },
      customRequest: async (options) => {
        if (!row.orderId) {
          const err = new Error("订单 ID 为空，不能追加");
          options.onError?.(err);
          message.error(err.message);
          return;
        }
        setAppendingOrderId(row.orderId);
        try {
          const file = options.file as File;
          const result = await appendOrderFile(row.orderId, file);
          options.onSuccess?.(result);
          message.success(`订单 ${result.orderNo || ""} 已追加一份，原订单保持不变`);
          await loadTasks();
        } catch (error) {
          const err = error instanceof Error ? error : new Error("追加失败");
          options.onError?.(err);
          message.error(err.message);
        } finally {
          setAppendingOrderId(null);
        }
      },
    }),
    [appendingOrderId, loadTasks, message, reuploadingOrderId, uploading, downloadingTaskId],
  );

  const rows = useMemo(() => buildPrintTaskRows(tasks), [tasks]);

  const orderNoOptions = useMemo(
    () =>
      Array.from(
        new Set(rows.map((row) => row.orderNo).filter(Boolean) as string[]),
      ).sort(),
    [rows],
  );

  const filteredRows = useMemo(
    () =>
      orderNoFilter
        ? rows.filter((row) => row.orderNo === orderNoFilter)
        : rows,
    [rows, orderNoFilter],
  );

  const updateTaskCache = (nextTask: PrintTask) => {
    setTasks((prev) => prev.map((task) => (task.id === nextTask.id ? nextTask : task)));
    setActiveTask((current) => (current && current.id === nextTask.id ? nextTask : current));
    setActiveRow((current) => (current ? mergeTaskIntoRow(current, nextTask) : current));
  };

  const requestPreview = async (task: PrintTask) => {
    setActiveTask(task);
    setActivePrintType(task.printType);
    setPreviewUrl(task.previewUrl || "");
    setPreviewLoading(task.printType);
    try {
      const preview = await generatePrintTaskPreview(task.id);
      setPreviewUrl(preview.previewUrl);
      updateTaskCache({ ...task, previewUrl: preview.previewUrl });
    } catch (error) {
      message.error(error instanceof Error ? error.message : "PDF 预览生成失败");
      await loadTasks();
    } finally {
      setPreviewLoading("");
    }
  };

  const openPrintModal = (row: PrintTaskRow) => {
    const defaultTask = row.orderTask || row.packingTask;
    setActiveRow(row);
    if (!defaultTask) {
      setActiveTask(null);
      setActivePrintType("");
      setPreviewUrl("");
      return;
    }
    void requestPreview(defaultTask);
  };

  const closePrintModal = () => {
    setActiveRow(null);
    setActiveTask(null);
    setActivePrintType("");
    setPreviewUrl("");
    setPreviewLoading("");
    setRegenerating(false);
    setMarkingPrinted("");
  };

  const loadPreview = async (printType: PrintType) => {
    const task = taskForPrintType(activeRow, printType);
    if (!task) {
      message.warning(`${printType === PRINT_TYPES.ORDER ? "订单" : "装箱单"}任务未生成`);
      return;
    }
    await requestPreview(task);
  };

  const regeneratePreview = async () => {
    if (!activeTask) {
      return;
    }
    setRegenerating(true);
    try {
      const preview = await regeneratePrintTaskPreview(activeTask.id);
      setPreviewUrl(preview.previewUrl);
      updateTaskCache({ ...activeTask, previewUrl: preview.previewUrl });
      message.success("PDF 已重新生成");
    } catch (error) {
      message.error(error instanceof Error ? error.message : "PDF 重新生成失败");
      await loadTasks();
    } finally {
      setRegenerating(false);
    }
  };

  const markPrinted = async (printType: PrintType) => {
    const task = taskForPrintType(activeRow, printType);
    if (!task) {
      return;
    }
    setMarkingPrinted(printType);
    try {
      const nextTask = await markPrintTaskPrinted(task.id);
      updateTaskCache(nextTask);
      message.success(`${printType === PRINT_TYPES.ORDER ? "订单" : "装箱单"}已标记为已打印`);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "标记已打印失败");
    } finally {
      setMarkingPrinted("");
    }
  };

  const columns = useMemo<ColumnsType<PrintTaskRow>>(
    // 表格列定义固定，用 useMemo 避免每次状态变化都重建。
    () => [
      {
        title: "订单流水号",
        dataIndex: "orderNo",
        width: 150,
        render: (value, record) => (
          <Space size={6}>
            <span>{formatEmpty(value)}</span>
            {(record.partCount || 0) > 1 ? <Tag color="blue">第{record.partNo}份</Tag> : null}
          </Space>
        ),
      },
      {
        title: "开发编号",
        dataIndex: "styleNos",
        width: 170,
        render: renderStyleNos,
      },
      {
        title: "订单总对数",
        dataIndex: "totalPairs",
        width: 120,
        align: "right",
        render: formatEmpty,
      },
      {
        title: "状态",
        key: "status",
        width: 110,
        render: (_, record) => renderTaskStatus(getRowStatus(record)),
      },
      {
        title: "打印确认",
        key: "printedFlags",
        width: 150,
        render: (_, record) => renderPrintFlags(record),
      },
      {
        title: "上传时间",
        dataIndex: "createdAt",
        width: 170,
        render: formatDateTime,
      },
      {
        title: "操作",
        key: "actions",
        width: 450,
        fixed: "right",
        render: (_, record) => (
          <Space size={6}>
            <Button
              type="primary"
              icon={<PrinterOutlined />}
              onClick={() => openPrintModal(record)}
            >
              打印
            </Button>
            <Button
              icon={<FileExcelOutlined style={{ color: "#13834e" }} />}
              disabled={!(record.orderTask || record.packingTask) || uploading ||
                appendingOrderId !== null || reuploadingOrderId !== null}
              onClick={() => setViewRow(record)}
            >
              在线查看
            </Button>
            <Button
              icon={<DownloadOutlined />}
              title="下载原始 Excel"
              loading={downloadingTaskId === (record.orderTask || record.packingTask)?.id}
              disabled={
                !(record.orderTask || record.packingTask) || downloadingTaskId !== null ||
                uploading || appendingOrderId !== null || reuploadingOrderId !== null
              }
              onClick={() => void downloadOriginal(record)}
            >
              下载
            </Button>
            <Upload {...buildAppendProps(record)}>
              <Button
                type="link"
                style={{ paddingInline: 2 }}
                disabled={
                  !record.orderId ||
                  downloadingTaskId !== null ||
                  uploading ||
                  reuploadingOrderId !== null ||
                  (appendingOrderId !== null && appendingOrderId !== record.orderId)
                }
                loading={appendingOrderId === record.orderId}
              >
                追加一份
              </Button>
            </Upload>
            <Upload {...buildReuploadProps(record)}>
              <Button
                type="link"
                style={{ paddingInline: 2 }}
                disabled={
                  !record.orderId ||
                  downloadingTaskId !== null ||
                  uploading ||
                  appendingOrderId !== null ||
                  (reuploadingOrderId !== null && reuploadingOrderId !== record.orderId)
                }
                loading={reuploadingOrderId === record.orderId}
              >
                重新上传
              </Button>
            </Upload>
          </Space>
        ),
      },
    ],
    [appendingOrderId, buildAppendProps, buildReuploadProps, reuploadingOrderId, uploading, downloadingTaskId, downloadOriginal],
  );

  return (
    <div className="workspace">
      <div className="toolbar-band">
        <div>
          <Typography.Title level={3}>打印订单</Typography.Title>
          <Typography.Text type="secondary">
            在线查看 Excel 原件，或点击“打印”预览订单和装箱单。
          </Typography.Text>
        </div>
        <Space wrap>
          <Select
            allowClear
            showSearch
            placeholder="过滤订单流水号"
            value={orderNoFilter}
            onChange={(value) => setOrderNoFilter(value)}
            options={orderNoOptions.map((no) => ({ value: no, label: no }))}
            style={{ minWidth: 200 }}
            filterOption={(input, option) =>
              (option?.label as string)?.toLowerCase().includes(input.toLowerCase())
            }
          />
          <Upload {...uploadProps}>
            <Button
              type="primary"
              loading={uploading}
              disabled={appendingOrderId !== null || reuploadingOrderId !== null || downloadingTaskId !== null}
              icon={<InboxOutlined />}
            >
              上传订单 Excel
            </Button>
          </Upload>
          <Button icon={<ReloadOutlined />} onClick={() => void loadTasks()}>
            刷新
          </Button>
        </Space>
      </div>

      <div className="page-panel">
        <Table
          rowKey="key"
          loading={loading}
          columns={columns}
          dataSource={filteredRows}
          pagination={{ pageSize: 20, showSizeChanger: false }}
          scroll={{ x: 1300 }}
          className="data-table"
        />
      </div>

      {viewRow && viewTask && (
        <OrderExcelViewer
          taskId={viewTask.id}
          label={`${viewRow.orderNo || "订单"}${(viewRow.partCount || 0) > 1 ? ` · 第${viewRow.partNo}份` : ""}`}
          filename={viewRow.originalFileName}
          onClose={() => setViewRow(undefined)}
          onDownload={() => void downloadOriginal(viewRow)}
          downloading={downloadingTaskId !== null}
        />
      )}
      <Modal
        open={Boolean(activeTask)}
        title={
          activeRow ? `打印预览：${activeRow.orderNo || activeRow.orderId || ""}` : "打印预览"
        }
        onCancel={closePrintModal}
        width={1120}
        footer={null}
        destroyOnClose
      >
        <div className="print-modal-body">
          <Space wrap className="print-options">
            <Button
              type={activePrintType === PRINT_TYPES.ORDER ? "primary" : "default"}
              loading={previewLoading === PRINT_TYPES.ORDER}
              disabled={!activeRow?.orderTask}
              onClick={() => void loadPreview(PRINT_TYPES.ORDER)}
            >
              订单
            </Button>
            <Button
              type={activePrintType === PRINT_TYPES.PACKING ? "primary" : "default"}
              loading={previewLoading === PRINT_TYPES.PACKING}
              disabled={!activeRow?.packingTask}
              onClick={() => void loadPreview(PRINT_TYPES.PACKING)}
            >
              装箱单
            </Button>
            <Button
              danger
              icon={<ReloadOutlined />}
              disabled={!activeTask || !previewUrl || Boolean(previewLoading)}
              loading={regenerating}
              onClick={() => void regeneratePreview()}
            >
              重新生成
            </Button>
            <Button
              icon={<CheckCircleOutlined />}
              disabled={
                activePrintType !== PRINT_TYPES.ORDER ||
                !previewUrl ||
                Boolean(previewLoading) ||
                activeRow?.orderTask?.status === "PRINTED"
              }
              loading={markingPrinted === PRINT_TYPES.ORDER}
              onClick={() => void markPrinted(PRINT_TYPES.ORDER)}
            >
              订单已打印
            </Button>
            <Button
              icon={<CheckCircleOutlined />}
              disabled={
                activePrintType !== PRINT_TYPES.PACKING ||
                !previewUrl ||
                Boolean(previewLoading) ||
                activeRow?.packingTask?.status === "PRINTED"
              }
              loading={markingPrinted === PRINT_TYPES.PACKING}
              onClick={() => void markPrinted(PRINT_TYPES.PACKING)}
            >
              装箱单已打印
            </Button>
            <Typography.Text type="secondary">
              生成预览后，使用 PDF 预览窗口里的打印功能即可。
            </Typography.Text>
          </Space>
          <PdfPreview url={previewUrl} />
        </div>
      </Modal>
    </div>
  );
}
