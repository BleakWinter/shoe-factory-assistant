import { DownOutlined, EyeOutlined, FileSearchOutlined, ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import {
  App,
  Button,
  Cascader,
  Collapse,
  Dropdown,
  Form,
  Image,
  Input,
  Modal,
  Popover,
  Select,
  Space,
  Tag,
  Typography,
} from "antd";
import type { MenuProps } from "antd";
import type { ColumnsType, TablePaginationConfig } from "antd/es/table";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  fetchOrderDetails,
  fetchDevelopmentNoOptions,
  fetchOrderPackingDetails,
  fetchOrders,
  recognizeOrder,
  recognizePacking,
  toAssetUrl,
} from "../api/orderApi";
import type {
  DevelopmentNoOption,
  OrderDetailProcess,
  OrderPackingDetail,
  OrderRecord,
  OrderRecordDetail,
  OrderRecordQueryParams,
} from "../types/order";
import { formatDateTime, formatEmpty } from "../utils/format";
import { getPackingTotalPairs, sumSizeQuantities } from "../utils/packingTotals";
import ManualOrderEditor from "../components/ManualOrderEditor";
import { useCustomers } from "../hooks/useCustomers";
import ConfigurableTable from "../components/ConfigurableTable";
import { createSizeColumns, mergeSizeColumns, sizeColumnLabels } from "../components/OrderSizeColumns";

interface FilterValues {
  customerId?: number;
  orderNo?: string;
  developmentNoPaths?: string[][];
  recognitionStatuses?: string[];
}

const FAILED_STATUS = 3;
const DEVELOPMENT_NO_PREVIEW_LIMIT = 1;

const recognitionOptions = [
  { label: "待识别订单", value: "ORDER_PENDING" },
  { label: "待识别装箱单", value: "PACKING_PENDING" },
  { label: "已识别订单", value: "ORDER_RECOGNIZED" },
  { label: "已识别装箱单", value: "PACKING_RECOGNIZED" },
  { label: "识别失败", value: "FAILED" },
];

function renderDevelopmentNos(values?: string[]) {
  if (!values || values.length === 0) {
    return "-";
  }
  const previewValues = values.slice(0, DEVELOPMENT_NO_PREVIEW_LIMIT);
  const hiddenCount = Math.max(values.length - previewValues.length, 0);
  const shouldShowPopover = hiddenCount > 0 || values.some((value) => value.length > 14);
  const preview = (
    <Space size={[4, 4]} wrap className="development-no-preview">
      {previewValues.map((value) => (
        <Tag key={value} className="development-no-tag">
          {value}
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
          {values.map((value) => (
            <Tag key={value} className="development-no-tag">
              {value}
            </Tag>
          ))}
        </Space>
      }
      mouseEnterDelay={0.2}
      title={`开发编号（${values.length}）`}
    >
      {preview}
    </Popover>
  );
}

function getRecognitionStatusColor(statusText?: string, errorMessage?: string) {
  if (errorMessage || statusText === "识别失败") {
    return "red";
  }
  if (statusText === "已识别") {
    return "green";
  }
  if (statusText === "待人工处理") {
    return "orange";
  }
  return "gold";
}

function renderRecognitionFlags(record: OrderRecord) {
  if (record.sourceType===3) return <Tag color="green">手工录入</Tag>;
  const orderStatusText = record.orderRecognitionStatusText || "待识别";
  const packingStatusText = record.packingRecognitionStatusText || "待识别";
  return (
    <Space size={[4, 4]} wrap>
      <Tag
        color={getRecognitionStatusColor(orderStatusText, record.orderErrorMessage)}
        title={record.orderErrorMessage || undefined}
      >
        订单：{orderStatusText}
      </Tag>
      <Tag
        color={getRecognitionStatusColor(packingStatusText, record.packingErrorMessage)}
        title={record.packingErrorMessage || undefined}
      >
        装箱单：{packingStatusText}
      </Tag>
    </Space>
  );
}

function renderProcesses(processes?: OrderDetailProcess[]) {
  if (!processes || processes.length === 0) {
    return <Typography.Text type="secondary">暂无处理记录</Typography.Text>;
  }
  return (
    <Space size={[6, 6]} wrap>
      {processes.map((process) => (
        <Tag key={process.id} color="blue">
          {process.processTypeText || process.processType}: {process.processStatusText || "已处理"}
          {process.processCount ? ` x${process.processCount}` : ""}
        </Tag>
      ))}
    </Space>
  );
}

export default function OrderWorkspacePage() {
  const customers=useCustomers();
  const [manualEditorOpen,setManualEditorOpen]=useState(false);
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [form] = Form.useForm<FilterValues>();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [details, setDetails] = useState<OrderRecordDetail[]>([]);
  const [packingDetails, setPackingDetails] = useState<OrderPackingDetail[]>([]);
  const [loading, setLoading] = useState(false);
  const [orderDetailLoading, setOrderDetailLoading] = useState(false);
  const [packingDetailLoading, setPackingDetailLoading] = useState(false);
  const [activeOrder, setActiveOrder] = useState<OrderRecord | null>(null);
  const [activePanelKeys, setActivePanelKeys] = useState<string[]>([]);
  const [recognizingKey, setRecognizingKey] = useState("");
  const [developmentNoOptions, setDevelopmentNoOptions] = useState<DevelopmentNoOption[]>([]);
  const [query, setQuery] = useState<OrderRecordQueryParams>({ page: 1, size: 20 });
  const [total, setTotal] = useState(0);

  const loadOrders = useCallback(async (params: OrderRecordQueryParams) => {
    setLoading(true);
    try {
      const page = await fetchOrders(params);
      setOrders(page.records);
      setTotal(page.total);
    } catch (error) {
      setOrders([]);
      setTotal(0);
      message.error(error instanceof Error ? error.message : "订单列表加载失败");
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    void loadOrders(query);
  }, [loadOrders, query]);

  useEffect(() => {
    fetchDevelopmentNoOptions()
      .then(setDevelopmentNoOptions)
      .catch(() => setDevelopmentNoOptions([]));
  }, []);

  const submitFilters = (values: FilterValues) => {
    const developmentNos = (values.developmentNoPaths || [])
      .map((path) => path[path.length - 1])
      .filter(Boolean)
      .join(",");
    setQuery({
      customerId: values.customerId,
      orderNo: values.orderNo,
      developmentNos,
      recognitionStatus: values.recognitionStatuses?.join(","),
      page: 1,
      size: query.size ?? 20,
    });
  };

  const resetFilters = () => {
    form.resetFields();
    setQuery({ page: 1, size: query.size ?? 20 });
  };

  const updateOrderInList = useCallback((next: OrderRecord) => {
    setOrders((prev) => prev.map((item) => (item.id === next.id ? { ...item, ...next } : item)));
    setActiveOrder((prev) => (prev && prev.id === next.id ? { ...prev, ...next } : prev));
  }, []);

  const runRecognition = useCallback(async (order: OrderRecord, type: "ORDER" | "PACKING") => {
    const key = `${order.id}-${type}`;
    setRecognizingKey(key);
    try {
      const next = type === "ORDER" ? await recognizeOrder(order.id) : await recognizePacking(order.id);
      updateOrderInList(next);
      const failed = type === "ORDER"
        ? next.orderRecognitionStatus === FAILED_STATUS
        : next.packingRecognitionStatus === FAILED_STATUS;
      const errorMessage = type === "ORDER" ? next.orderErrorMessage : next.packingErrorMessage;
      if (type === "ORDER") {
        setDetails([]);
      } else {
        setPackingDetails([]);
        if (!failed) {
          setPackingDetailLoading(true);
          try {
            setPackingDetails(await fetchOrderPackingDetails(order.id));
          } catch (detailError) {
            message.warning(detailError instanceof Error ? detailError.message : "装箱单已识别，但明细刷新失败");
          } finally {
            setPackingDetailLoading(false);
          }
        }
      }
      if (failed) {
        message.error(errorMessage || `${type === "ORDER" ? "订单" : "装箱单"}识别失败`);
      } else {
        message.success(`${type === "ORDER" ? "订单" : "装箱单"}识别完成`);
      }
    } catch (error) {
      message.error(error instanceof Error ? error.message : "识别失败");
    } finally {
      setRecognizingKey("");
    }
  }, [message, updateOrderInList]);

  const openDetails = useCallback((order: OrderRecord) => {
    navigate(`/orders/${order.id}/details`, { state: { order } });
  }, [navigate]);

  const loadOrderDetails = useCallback(async (order: OrderRecord) => {
    setOrderDetailLoading(true);
    try {
      setDetails(await fetchOrderDetails(order.id));
    } catch (error) {
      setDetails([]);
      message.error(error instanceof Error ? error.message : "订单明细加载失败");
    } finally {
      setOrderDetailLoading(false);
    }
  }, [message]);

  const loadPackingDetails = useCallback(async (order: OrderRecord) => {
    setPackingDetailLoading(true);
    try {
      setPackingDetails(await fetchOrderPackingDetails(order.id));
    } catch (error) {
      setPackingDetails([]);
      message.error(error instanceof Error ? error.message : "装箱单明细加载失败");
    } finally {
      setPackingDetailLoading(false);
    }
  }, [message]);

  const handleDetailPanelsChange = useCallback((keys: string | string[]) => {
    const nextKeys = Array.isArray(keys) ? keys : [keys];
    setActivePanelKeys(nextKeys);
    if (!activeOrder) {
      return;
    }
    if (nextKeys.includes("ORDER") && details.length === 0 && !orderDetailLoading) {
      void loadOrderDetails(activeOrder);
    }
    if (nextKeys.includes("PACKING") && packingDetails.length === 0 && !packingDetailLoading) {
      void loadPackingDetails(activeOrder);
    }
  }, [
    activeOrder,
    details.length,
    loadOrderDetails,
    loadPackingDetails,
    orderDetailLoading,
    packingDetailLoading,
    packingDetails.length,
  ]);

  const columns = useMemo<ColumnsType<OrderRecord>>(
    () => [
      {
        title: "订单流水号",
        dataIndex: "orderNo",
        width: 190,
        fixed: "left",
        render: (value, record) => (
          <Space size={6}>
            <span>{formatEmpty(value)}</span>
            {(record.partCount || 0) > 1 ? <Tag color="blue">{record.partCount}份</Tag> : null}
          </Space>
        ),
      },
      { title: "开发编号", dataIndex: "developmentNoList", width: 170, render: renderDevelopmentNos },
      { title:"客户",dataIndex:"customerId",width:100,render:value=>customers.find(c=>c.id===value)?.name||"-" },
      { title: "订单总双数", dataIndex: "totalQuantity", width: 120, align: "right", render: formatEmpty },
      { title: "总箱数", dataIndex: "totalCartonCount", width: 100, align: "right", render: formatEmpty },
      {
        title: "识别状态",
        key: "recognitionStatus",
        width: 220,
        render: (_, record) => renderRecognitionFlags(record),
      },
      { title:"订单日期",dataIndex:"orderDate",width:110,render:formatEmpty },
      { title: "录入时间", dataIndex: "createdAt", width: 170, render: formatDateTime },
      {
        title: "操作",
        key: "actions",
        width: 240,
        fixed: "right",
        render: (_, record) => {
          if (record.sourceType===3) return <Button icon={<EyeOutlined/>}
            onClick={()=>navigate(`/orders/${record.id}/manual`)}>查看 / 确认出货</Button>;
          const recognitionLoading =
            recognizingKey === `${record.id}-ORDER` || recognizingKey === `${record.id}-PACKING`;
          const recognitionDisabled = Boolean(recognizingKey) && !recognitionLoading;
          const recognitionMenu: MenuProps = {
            items: [
              { key: "ORDER", icon: <FileSearchOutlined />, label: "订单" },
              { key: "PACKING", icon: <FileSearchOutlined />, label: "装箱单" },
            ],
            onClick: ({ key }) => {
              void runRecognition(record, key === "PACKING" ? "PACKING" : "ORDER");
            },
          };
          return (
            <Space wrap>
              <Dropdown menu={recognitionMenu} trigger={["click"]} disabled={recognitionDisabled}>
                <Button icon={<FileSearchOutlined />} loading={recognitionLoading} disabled={recognitionDisabled}>
                  识别 <DownOutlined />
                </Button>
              </Dropdown>
              <Button icon={<EyeOutlined />} onClick={() => openDetails(record)}>
                查看明细
              </Button>
            </Space>
          );
        },
      },
    ],
    [openDetails, recognizingKey, runRecognition, navigate,customers],
  );

  const orderSizeSchema = useMemo(() => mergeSizeColumns(details), [details]);
  const packingSizeSchema = useMemo(() => mergeSizeColumns(packingDetails), [packingDetails]);
  const orderSizeColumns = useMemo(() => createSizeColumns<OrderRecordDetail>(orderSizeSchema,
    (row) => row.displaySizeQuantities, undefined, (row) => row.sizeQuantitiesError), [orderSizeSchema]);
  const packingSizeColumns = useMemo(() => createSizeColumns<OrderPackingDetail>(packingSizeSchema,
    (row) => row.displaySizeQuantities, undefined, (row) => row.sizeQuantitiesError), [packingSizeSchema]);

  const detailColumns = useMemo<ColumnsType<OrderRecordDetail>>(
    () => [
      {
        title: "图片",
        dataIndex: "imageUrl",
        width: 86,
        fixed: "left",
        render: (value: string) =>
          value ? (
            <Image src={toAssetUrl(value)} width={58} height={44} className="order-image" preview={{ mask: "查看" }} />
          ) : (
            <Tag>无图</Tag>
          ),
      },
      {
        title: "来源份数",
        dataIndex: "partNo",
        width: 100,
        fixed: "left",
        render: (value?: number) => value ? <Tag color="blue">第{value}份</Tag> : "-",
      },
      { title: "开发编号", dataIndex: "developmentNo", width: 150, fixed: "left", render: formatEmpty },
      { title: "楦头", dataIndex: "lastNo", width: 110, render: formatEmpty },
      { title: "客人", dataIndex: "customerName", width: 150, render: formatEmpty },
      { title: "客人订单号", dataIndex: "customerOrderNo", width: 170, render: formatEmpty },
      { title: "约定出货日期", dataIndex: "deliveryDate", width: 120, render: (value?: string) => value || "交期待确认" },
      { title: "PO", dataIndex: "poNo", width: 110, render: formatEmpty },
      { title: "客人型体号", dataIndex: "customerStyleNo", width: 130, render: formatEmpty },
      { title: "英文颜色", dataIndex: "englishColor", width: 160, render: formatEmpty },
      { title: "英文材质", dataIndex: "englishMaterial", width: 130, render: formatEmpty },
      { title: "面料", dataIndex: "upperMaterial", width: 260, render: formatEmpty },
      { title: "里料/垫脚", dataIndex: "liningMaterial", width: 220, render: formatEmpty },
      { title: "饰扣/鞋带", dataIndex: "accessory", width: 140, render: formatEmpty },
      { title: "中底/包中底", dataIndex: "insolePlatform", width: 150, render: formatEmpty },
      { title: "大底", dataIndex: "outsole", width: 260, render: formatEmpty },
      { title: "商标", dataIndex: "trademark", width: 150, render: formatEmpty },
      ...orderSizeColumns,
      { title: "双数", dataIndex: "quantity", width: 90, align: "right",
        render: (value, row) => formatEmpty(value > 0 ? value : sumSizeQuantities(row.displaySizeQuantities) || value) },
      { title: "箱数", dataIndex: "cartonCount", width: 90, align: "right", render: formatEmpty },
      { title: "开始箱号", dataIndex: "cartonStart", width: 120, render: formatEmpty },
      { title: "结束箱号", dataIndex: "cartonEnd", width: 120, render: formatEmpty },
      { title: "盒规", dataIndex: "boxSpec", width: 120, render: formatEmpty },
    ],
    [orderSizeColumns],
  );

  const packingDetailColumns = useMemo<ColumnsType<OrderPackingDetail>>(
    () => [
      {
        title: "图片",
        dataIndex: "imageUrl",
        width: 86,
        fixed: "left",
        render: (value: string) =>
          value ? (
            <Image src={toAssetUrl(value)} width={58} height={44} className="order-image" preview={{ mask: "查看" }} />
          ) : (
            <Tag>无图</Tag>
          ),
      },
      {
        title: "来源份数",
        dataIndex: "partNo",
        width: 100,
        fixed: "left",
        render: (value?: number) => value ? <Tag color="blue">第{value}份</Tag> : "-",
      },
      { title: "公司款号", dataIndex: "companyStyleNo", width: 150, fixed: "left", render: formatEmpty },
      { title: "客人", dataIndex: "customerName", width: 130, render: formatEmpty },
      { title: "客人订单号", dataIndex: "customerOrderNo", width: 170, render: formatEmpty },
      { title: "仓库号/店铺号", dataIndex: "warehouseStoreNo", width: 150, render: formatEmpty },
      { title: "PO", dataIndex: "poNo", width: 120, render: formatEmpty },
      { title: "客人款号", dataIndex: "customerStyleNo", width: 140, render: formatEmpty },
      { title: "客人颜色", dataIndex: "customerColor", width: 170, render: formatEmpty },
      { title: "面料材质", dataIndex: "material", width: 150, render: formatEmpty },
      { title: "商标", dataIndex: "trademark", width: 120, render: formatEmpty },
      ...packingSizeColumns,
      { title: "CTNS", dataIndex: "cartonCount", width: 90, align: "right", render: formatEmpty },
      { title: "TTL PRS", key: "totalPairs", width: 100, align: "right", render: (_, record) => formatEmpty(getPackingTotalPairs(record)) },
      { title: "开始箱号", dataIndex: "cartonStart", width: 120, render: formatEmpty },
      { title: "结束箱号", dataIndex: "cartonEnd", width: 120, render: formatEmpty },
    ],
    [packingSizeColumns],
  );

  const pagination: TablePaginationConfig = {
    current: query.page,
    pageSize: query.size,
    total,
    showSizeChanger: true,
    showTotal: (count) => `共 ${count} 条`,
  };

  return (
    <div className="workspace">
      <div className="toolbar-band">
        <div>
          <Typography.Title level={3}>订单列表</Typography.Title>
          <Typography.Text type="secondary">
            同一流水号的追加文件合并为一条订单显示，识别时会处理全部份数。
          </Typography.Text>
        </div>
        <Button type="primary" onClick={()=>setManualEditorOpen(true)}>新增手工订单</Button>
      </div>

      <div className="page-panel">
        <Form form={form} layout="inline" className="filter-form" onFinish={submitFilters}>
          <Form.Item name="customerId" label="客户"><Select allowClear placeholder="全部客户" style={{width:160}}
            options={customers.map(c=>({label:c.name,value:c.id}))}/></Form.Item>
          <Form.Item name="orderNo" label="订单流水号">
            <Input allowClear placeholder="订单流水号" />
          </Form.Item>
          <Form.Item name="developmentNoPaths" label="开发编号">
            <Cascader
              allowClear
              className="style-cascader"
              displayRender={(labels) => labels.join("-")}
              maxTagCount="responsive"
              multiple
              options={developmentNoOptions}
              placeholder="开发编号：253 / 1 / 20"
              showCheckedStrategy={Cascader.SHOW_CHILD}
              showSearch
            />
          </Form.Item>
          <Form.Item name="recognitionStatuses" label="识别状态">
            <Select
              allowClear
              className="status-select"
              maxTagCount="responsive"
              mode="multiple"
              options={recognitionOptions}
              placeholder="全部"
            />
          </Form.Item>
          <Form.Item>
            <Space>
              <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>
                查询
              </Button>
              <Button onClick={resetFilters}>重置</Button>
              <Button icon={<ReloadOutlined />} onClick={() => void loadOrders(query)}>
                刷新
              </Button>
            </Space>
          </Form.Item>
        </Form>

        <ConfigurableTable<OrderRecord>
          settingsKey="orders-list"
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={orders}
          pagination={pagination}
          scroll={{ x: 1200 }}
          className="data-table"
          onChange={(nextPagination) => {
            setQuery((prev) => ({
              ...prev,
              page: nextPagination.current ?? 1,
              size: nextPagination.pageSize ?? 20,
            }));
          }}
        />
      </div>

      <Modal
        open={Boolean(activeOrder)}
        title={activeOrder ? `订单明细：${activeOrder.orderNo || activeOrder.id}` : "订单明细"}
        onCancel={() => {
          setActiveOrder(null);
          setDetails([]);
          setPackingDetails([]);
          setActivePanelKeys([]);
        }}
        width="84vw"
        footer={null}
        className="order-detail-modal"
        destroyOnClose
      >
        <Collapse
          activeKey={activePanelKeys}
          onChange={handleDetailPanelsChange}
          items={[
            {
              key: "ORDER",
              label: "订单明细",
              children: (
                <ConfigurableTable<OrderRecordDetail>
                  settingsKey="order-details"
                  columnLabels={sizeColumnLabels(orderSizeSchema)}
                  rowKey="id"
                  loading={orderDetailLoading}
                  columns={detailColumns}
                  dataSource={details}
                  pagination={{ pageSize: 5, showSizeChanger: false }}
                  scroll={{ x: 3430 }}
                  className="data-table size-quantity-table"
                  expandable={{
                    expandedRowRender: (record) => renderProcesses(record.processes),
                    rowExpandable: () => true,
                  }}
                />
              ),
            },
            {
              key: "PACKING",
              label: "装箱单明细",
              children: (
                <ConfigurableTable<OrderPackingDetail>
                  settingsKey="packing-details"
                  columnLabels={sizeColumnLabels(packingSizeSchema)}
                  rowKey="id"
                  loading={packingDetailLoading}
                  columns={packingDetailColumns}
                  dataSource={packingDetails}
                  pagination={{ pageSize: 5, showSizeChanger: false }}
                  scroll={{ x: 2240 }}
                  className="data-table size-quantity-table"
                />
              ),
            },
          ]}
        />
      </Modal>
      <ManualOrderEditor open={manualEditorOpen} onClose={()=>setManualEditorOpen(false)}
        onSaved={view=>{setManualEditorOpen(false);navigate(`/orders/${view.order.id}/manual`);}}/>
    </div>
  );
}
