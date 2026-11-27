import { ArrowLeftOutlined } from "@ant-design/icons";
import {
    App,
    Button,
    Image,
    Popconfirm,
    Space,
    Tabs,
    Tag,
    Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
    fetchOrderDetails,
    fetchOrderPackingDetails,
    toAssetUrl,
    deleteOrderDetail,
} from "../api/orderApi";
import type {
    OrderDetailProcess,
    OrderPackingDetail,
    OrderRecord,
    OrderRecordDetail,
} from "../types/order";
import { formatDateTime, formatEmpty } from "../utils/format";
import { getMatchingPackingDetails } from "../utils/orderMatching";
import { getPackingTotalPairs, sumSizeQuantities } from "../utils/packingTotals";
import ConfigurableTable from "../components/ConfigurableTable";
import { createSizeColumns, mergeSizeColumns, sizeColumnLabels } from "../components/OrderSizeColumns";

function renderProcesses(processes?: OrderDetailProcess[]) {
    if (!processes || processes.length === 0) {
        return (
            <Typography.Text type="secondary">
                暂无处理记录
            </Typography.Text>
        );
    }

    return (
        <Space size={[6, 6]} wrap>
            {processes.map((process) => (
                <Tag key={process.id} color="blue">
                    {process.processTypeText || process.processType}:
                    {" "}
                    {process.processStatusText || "已处理"}
                    {process.processCount ? ` x${process.processCount}` : ""}
                </Tag>
            ))}
        </Space>
    );
}

export default function OrderDetailPage() {
    const { message } = App.useApp();

    const navigate = useNavigate();
    const location = useLocation();

    const { id } = useParams();

    const orderId = Number(id);

    const routeState = location.state as { order?: OrderRecord } | null;

    const order = routeState?.order || null;

    const [details, setDetails] = useState<OrderRecordDetail[]>([]);
    const [packingDetails, setPackingDetails] = useState<OrderPackingDetail[]>([]);
    const [activeTab, setActiveTab] = useState("ORDER");
    const [focusedDetail, setFocusedDetail] = useState<OrderRecordDetail | null>(null);
    const [loading, setLoading] = useState(false);

    const loadDetailPage = useCallback(async () => {
        if (!Number.isFinite(orderId)) {
            message.error("订单 ID 不正确");
            return;
        }

        setLoading(true);

        try {
            const [nextDetails, nextPackingDetails] = await Promise.all([
                fetchOrderDetails(orderId),
                fetchOrderPackingDetails(orderId),
            ]);
            setDetails(nextDetails);
            setPackingDetails(nextPackingDetails);
            setFocusedDetail(null);
        } catch (error) {
            setDetails([]);
            setPackingDetails([]);
            setFocusedDetail(null);
            message.error(
                error instanceof Error
                    ? error.message
                    : "订单明细加载失败",
            );
        } finally {
            setLoading(false);
        }
    }, [message, orderId]);

    useEffect(() => {
        void loadDetailPage();
    }, [loadDetailPage]);

    /**
     * 删除订单明细
     */
    const handleDeleteDetail = useCallback(
        async (record: OrderRecordDetail) => {
            try {
                // TODO: 替换成你的真实删除接口
                await deleteOrderDetail(record.id);

                message.success("删除成功");

                await loadDetailPage();
            } catch (error) {
                message.error(
                    error instanceof Error ? error.message : "删除失败",
                );
            }
        },
        [loadDetailPage, message],
    );

    const matchingPackingDetailsByDetailId = useMemo(() => {
        const next = new Map<number, OrderPackingDetail[]>();
        details.forEach((detail) => {
            next.set(detail.id, getMatchingPackingDetails(detail, packingDetails));
        });
        return next;
    }, [details, packingDetails]);

    const visiblePackingDetails = useMemo(() => {
        return focusedDetail
            ? getMatchingPackingDetails(focusedDetail, packingDetails)
            : packingDetails;
    }, [focusedDetail, packingDetails]);

    const showMatchingPackingDetails = useCallback((record: OrderRecordDetail) => {
        setFocusedDetail(record);
        setActiveTab("PACKING");
    }, []);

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
                        <Image
                            src={toAssetUrl(value)}
                            width={58}
                            height={44}
                            className="order-image"
                            preview={{ mask: "查看" }}
                        />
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

            {
                title: "开发编号",
                dataIndex: "developmentNo",
                width: 150,
                fixed: "left",
                render: formatEmpty,
            },

            {
                title: "楦头",
                dataIndex: "lastNo",
                width: 110,
                render: formatEmpty,
            },

            {
                title: "客人",
                dataIndex: "customerName",
                width: 150,
                render: formatEmpty,
            },

            {
                title: "客人订单号",
                dataIndex: "customerOrderNo",
                width: 170,
                render: formatEmpty,
            },

            {
                title: "约定出货日期",
                dataIndex: "deliveryDate",
                width: 120,
                render: (value?: string) => value || "交期待确认",
            },

            {
                title: "PO",
                dataIndex: "poNo",
                width: 110,
                render: formatEmpty,
            },

            {
                title: "客人型体号",
                dataIndex: "customerStyleNo",
                width: 130,
                render: formatEmpty,
            },

            {
                title: "英文颜色",
                dataIndex: "englishColor",
                width: 160,
                render: formatEmpty,
            },

            {
                title: "英文材质",
                dataIndex: "englishMaterial",
                width: 130,
                render: formatEmpty,
            },

            {
                title: "面料",
                dataIndex: "upperMaterial",
                width: 260,
                render: formatEmpty,
            },

            {
                title: "里料/垫脚",
                dataIndex: "liningMaterial",
                width: 220,
                render: formatEmpty,
            },

            {
                title: "饰扣/鞋带",
                dataIndex: "accessory",
                width: 140,
                render: formatEmpty,
            },

            {
                title: "中底/包中底",
                dataIndex: "insolePlatform",
                width: 150,
                render: formatEmpty,
            },

            {
                title: "大底",
                dataIndex: "outsole",
                width: 260,
                render: formatEmpty,
            },

            {
                title: "商标",
                dataIndex: "trademark",
                width: 150,
                render: formatEmpty,
            },

            ...orderSizeColumns,

            {
                title: "双数",
                dataIndex: "quantity",
                width: 90,
                align: "right",
                render: (value, row) => formatEmpty(value > 0 ? value : sumSizeQuantities(row.displaySizeQuantities) || value),
            },

            {
                title: "箱数",
                dataIndex: "cartonCount",
                width: 90,
                align: "right",
                render: formatEmpty,
            },

            {
                title: "开始箱号",
                dataIndex: "cartonStart",
                width: 120,
                render: formatEmpty,
            },

            {
                title: "结束箱号",
                dataIndex: "cartonEnd",
                width: 120,
                render: formatEmpty,
            },

            {
                title: "盒规",
                dataIndex: "boxSpec",
                width: 120,
                render: formatEmpty,
            },

            {
                title: "处理记录",
                dataIndex: "processes",
                width: 220,
                render: renderProcesses,
            },

            {
                title: "装箱单",
                key: "packingMatches",
                width: 130,
                fixed: "right",
                render: (_, record) => {
                    const matchedPackingDetails = matchingPackingDetailsByDetailId.get(record.id) || [];

                    if (matchedPackingDetails.length === 0) {
                        return <Tag>未匹配</Tag>;
                    }

                    return (
                        <Button
                            size="small"
                            type="link"
                            onClick={() => showMatchingPackingDetails(record)}
                        >
                            查看 {matchedPackingDetails.length} 条
                        </Button>
                    );
                },
            },

            /**
             * 操作列
             */
            {
                title: "操作",
                key: "action",
                width: 120,
                fixed: "right",
                render: (_, record) => (
                    <Space>
                        <Popconfirm
                            title="确认删除这条明细吗？"
                            okText="删除"
                            cancelText="取消"
                            onConfirm={() => void handleDeleteDetail(record)}
                        >
                            <Button danger size="small">
                                删除
                            </Button>
                        </Popconfirm>
                    </Space>
                ),
            },
        ],
        [handleDeleteDetail, matchingPackingDetailsByDetailId, showMatchingPackingDetails, orderSizeColumns],
    );

    const packingDetailColumns = useMemo<
        ColumnsType<OrderPackingDetail>
    >(
        () => [
            {
                title: "图片",
                dataIndex: "imageUrl",
                width: 86,
                fixed: "left",
                render: (value: string) =>
                    value ? (
                        <Image
                            src={toAssetUrl(value)}
                            width={58}
                            height={44}
                            className="order-image"
                            preview={{ mask: "查看" }}
                        />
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

            {
                title: "公司款号",
                dataIndex: "companyStyleNo",
                width: 150,
                fixed: "left",
                render: formatEmpty,
            },

            {
                title: "客人",
                dataIndex: "customerName",
                width: 130,
                render: formatEmpty,
            },

            {
                title: "客人订单号",
                dataIndex: "customerOrderNo",
                width: 170,
                render: formatEmpty,
            },

            {
                title: "仓库号/店铺号",
                dataIndex: "warehouseStoreNo",
                width: 150,
                render: formatEmpty,
            },

            {
                title: "PO",
                dataIndex: "poNo",
                width: 120,
                render: formatEmpty,
            },

            {
                title: "客人款号",
                dataIndex: "customerStyleNo",
                width: 140,
                render: formatEmpty,
            },

            {
                title: "客人颜色",
                dataIndex: "customerColor",
                width: 170,
                render: formatEmpty,
            },

            {
                title: "面料材质",
                dataIndex: "material",
                width: 150,
                render: formatEmpty,
            },

            {
                title: "商标",
                dataIndex: "trademark",
                width: 120,
                render: formatEmpty,
            },

            ...packingSizeColumns,

            {
                title: "CTNS",
                dataIndex: "cartonCount",
                width: 90,
                align: "right",
                render: formatEmpty,
            },

            {
                title: "TTL PRS",
                key: "totalPairs",
                width: 100,
                align: "right",
                render: (_, record) =>
                    formatEmpty(getPackingTotalPairs(record)),
            },

            {
                title: "开始箱号",
                dataIndex: "cartonStart",
                width: 120,
                render: formatEmpty,
            },

            {
                title: "结束箱号",
                dataIndex: "cartonEnd",
                width: 120,
                render: formatEmpty,
            },
        ],
        [packingSizeColumns],
    );

    return (
        <div className="workspace">
            <div className="toolbar-band">
                <div>
                    <Typography.Title level={3}>
                        订单明细
                    </Typography.Title>

                    <Typography.Text type="secondary">
                        {order
                            ? `${order.orderNo || order.id} / ${
                                order.customerName || "未填写客户"
                            } / ${formatDateTime(order.createdAt)}`
                            : `订单 ID：${orderId}`}
                    </Typography.Text>
                </div>

                <Space wrap>
                    <Button
                        icon={<ArrowLeftOutlined />}
                        onClick={() => navigate("/orders")}
                    >
                        返回订单列表
                    </Button>

                    <Button onClick={() => void loadDetailPage()}>
                        刷新
                    </Button>
                </Space>
            </div>

            <div className="page-panel order-detail-page-panel">
                <Tabs
                    activeKey={activeTab}
                    onChange={setActiveTab}
                    items={[
                        {
                            key: "ORDER",
                            label: `订单明细 (${details.length})`,
                            children: (
                                <div>
                                    <Typography.Paragraph type="secondary">各尺码数量为该明细的总双数。</Typography.Paragraph>
                                    <ConfigurableTable<OrderRecordDetail>
                                        settingsKey="order-details"
                                        columnLabels={sizeColumnLabels(orderSizeSchema)}
                                        rowKey="id"
                                        loading={loading}
                                        columns={detailColumns}
                                        dataSource={details}
                                        pagination={{
                                            pageSize: 20,
                                            showSizeChanger: true,
                                        }}
                                        scroll={{ x: 3800 }}
                                        className="data-table size-quantity-table"
                                    />
                                </div>
                            ),
                        },
                        {
                            key: "PACKING",
                            label: `装箱单明细 (${packingDetails.length})`,
                            children: (
                                <div className="order-detail-tab-content">
                                    {focusedDetail ? (
                                        <div className="packing-filter-bar">
                                            <Typography.Text>
                                                正在查看订单明细
                                                {" "}
                                                <Typography.Text strong>
                                                    {focusedDetail.developmentNo || focusedDetail.id}
                                                </Typography.Text>
                                                {" "}
                                                对应的装箱单，共 {visiblePackingDetails.length} 条
                                            </Typography.Text>

                                            <Button size="small" onClick={() => setFocusedDetail(null)}>
                                                显示全部装箱单
                                            </Button>
                                        </div>
                                    ) : null}

                                    <Typography.Paragraph type="secondary">尺码按装箱单原始配码展示，CTNS 为箱数，TTL PRS 为总双数。</Typography.Paragraph>
                                    <ConfigurableTable<OrderPackingDetail>
                                        settingsKey="packing-details"
                                        columnLabels={sizeColumnLabels(packingSizeSchema)}
                                        rowKey="id"
                                        loading={loading}
                                        columns={packingDetailColumns}
                                        dataSource={visiblePackingDetails}
                                        pagination={{
                                            pageSize: 20,
                                            showSizeChanger: true,
                                        }}
                                        scroll={{ x: 2240 }}
                                        className="data-table size-quantity-table"
                                    />
                                </div>
                            ),
                        },
                    ]}
                />
            </div>
        </div>
    );
}
