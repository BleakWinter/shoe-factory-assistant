import { newRequestId } from "./lib/requestId";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type {
  DetailSegment,
  Order,
  ReceiveSheetState,
  ReceivingRecord,
  RecordStatusFilter,
  SessionBox,
  Tab,
  View,
} from "./types";
import { findBox, findOrder, nowTime } from "./lib/orders";
import {
  applySession,
  cancelReceipt,
  fetchWorkshopOrders,
  fetchWorkshopRecords,
  fetchWorkshopRecord,
  submitReceipt,
} from "./api/workshop";
import { InfiniteScroll } from "./components/InfiniteScroll";
import { usePagedList } from "./hooks/usePagedList";
import { PhoneShell } from "./components/PhoneShell";
import { ReceiveSheet } from "./components/ReceiveSheet";
import { RecordView } from "./components/RecordView";
import { MoreIcon, OrdersIcon, ReceivingIcon, RecordsIcon } from "./components/Icons";
import { OrdersPage } from "./pages/OrdersPage";
import { OrderDetailPage } from "./pages/OrderDetailPage";
import { ReceivingDraftPage } from "./pages/ReceivingDraftPage";
import { ReceivingPage } from "./pages/ReceivingPage";
import { RecordsPage } from "./pages/RecordsPage";
import { MorePage } from "./pages/MorePage";

const STORAGE_KEY = "shoe-factory-receiving-draft-v1";

const TAB_TITLES: Record<Tab, string> = {
  orders: "订单",
  receiving: "收货",
  records: "收货记录",
  more: "更多",
};

function loadDraft(): { requestId: string; boxes: SessionBox[] } {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (
      saved &&
      typeof saved.requestId === "string" &&
      Array.isArray(saved.boxes) &&
      saved.boxes.every(
        (box: SessionBox) =>
          Number.isInteger(box.orderId) &&
          typeof box.boxNo === "string" &&
          Number.isInteger(box.actualPairs) &&
          box.actualPairs >= 0 &&
          typeof box.shortReason === "string",
      )
    )
      return saved;
  } catch {
    /* A malformed draft must not replace server data. */
  }
  return { requestId: newRequestId(), boxes: [] };
}

export default function App() {
  const [initialState] = useState(loadDraft);
  const [orders, setOrders] = useState<Order[]>([]);
  const [records, setRecords] = useState<ReceivingRecord[]>([]);
  const [session, setSession] = useState<SessionBox[]>(initialState.boxes);
  const [requestId, setRequestId] = useState(initialState.requestId);
  const [operator, setOperator] = useState(() => {
    try {
      return localStorage.getItem("shoe-workshop-operator") || "";
    } catch {
      return "";
    }
  });
  const [loadError, setLoadError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const [tab, setTab] = useState<Tab>("orders");
  const [view, setView] = useState<View>({ kind: "list" });
  const [orderQuery, setOrderQuery] = useState("");
  const [receiveQuery, setReceiveQuery] = useState("");
  const [detailSegment, setDetailSegment] = useState<DetailSegment>("styles");
  const [expandedLine, setExpandedLine] = useState<string | null>(null);
  const [recordStatus, setRecordStatus] = useState<RecordStatusFilter>("");
  const [receiveSheet, setReceiveSheet] = useState<ReceiveSheetState | null>(null);

  const ordersActive =
    (view.kind === "list" || view.kind === "receiveDraft") &&
    (tab === "orders" || tab === "receiving");
  const query = tab === "orders" ? orderQuery : tab === "receiving" ? receiveQuery : "";
  const includeCartons = tab === "receiving";
  const acceptOrders = useCallback((loaded: Order[]) => {
    const fresh = applySession(loaded, sessionRef.current);
    setOrders((current) => {
      const cache = new Map(current.map((order) => [order.id, order]));
      for (const order of fresh) cache.set(order.id, order);
      return [...cache.values()];
    });
  }, []);
  const acceptRecords = useCallback((loaded: ReceivingRecord[]) => {
    setRecords((current) => {
      const cache = new Map(current.map((record) => [record.id, record]));
      for (const record of loaded) cache.set(record.id, record);
      return [...cache.values()];
    });
  }, []);
  const fetchOrdersPage = useCallback(
    (page: number, signal: AbortSignal) => fetchWorkshopOrders(page, query, includeCartons, signal),
    [query, includeCartons],
  );
  const orderPager = usePagedList({
    listKey: `${tab}:${query}`,
    enabled: ordersActive,
    fetchPage: fetchOrdersPage,
    onPage: acceptOrders,
    debounceMs: query ? 250 : 0,
  });
  const recordOrderId = view.kind === "orderDetail" ? view.orderId : undefined;
  const needsRecords =
    (tab === "records" && view.kind === "list") ||
    (view.kind === "orderDetail" && detailSegment === "history");
  const activeRecordStatus = tab === "records" && view.kind === "list" ? recordStatus : "";
  const fetchRecordsPage = useCallback(
    (page: number, signal: AbortSignal) =>
      fetchWorkshopRecords(page, recordOrderId, signal, activeRecordStatus),
    [recordOrderId, activeRecordStatus],
  );
  const recordPager = usePagedList({
    listKey: `records:${recordOrderId ?? "all"}:${activeRecordStatus}`,
    enabled: needsRecords,
    fetchPage: fetchRecordsPage,
    onPage: acceptRecords,
  });
  const visibleOrders = orderPager.items.map(
    (item) => orders.find((order) => order.id === item.id) ?? item,
  );
  const visibleRecords = recordPager.items.map(
    (item) => records.find((record) => record.id === item.id) ?? item,
  );
  const loading = orderPager.loading;
  const recordsLoading = recordPager.loading;
  const detailAbort = useRef<AbortController>();
  const loadData = useCallback(async () => {
    detailAbort.current?.abort();
    const controller = new AbortController();
    detailAbort.current = controller;
    try {
      const jobs: Promise<unknown>[] = [];
      if (ordersActive) jobs.push(orderPager.refresh());
      if (needsRecords) jobs.push(recordPager.refresh());
      if (view.kind === "orderDetail")
        jobs.push(
          fetchWorkshopOrders(1, "", false, controller.signal, view.orderId).then((data) => {
            if (!controller.signal.aborted) acceptOrders(data.records);
          }),
        );
      if (view.kind === "recordDetail" || view.kind === "receiveResult")
        jobs.push(
          fetchWorkshopRecord(view.recordId, controller.signal).then((record) => {
            if (!controller.signal.aborted) acceptRecords([record]);
          }),
        );
      if (!jobs.length)
        jobs.push(
          fetchWorkshopOrders(1, "", false, controller.signal).then((data) => {
            if (!controller.signal.aborted) acceptOrders(data.records);
          }),
        );
      await Promise.all(jobs);
      if (!controller.signal.aborted) setLoadError("");
    } catch (error) {
      if (!controller.signal.aborted)
        setLoadError(error instanceof Error ? error.message : "加载失败");
    }
  }, [
    ordersActive,
    needsRecords,
    orderPager.refresh,
    recordPager.refresh,
    view,
    acceptOrders,
    acceptRecords,
  ]);

  const [toast, setToast] = useState("");
  const toastTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    try {
      if (session.length)
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ requestId, boxes: session }));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      setLoadError("本机无法保存收货草稿，请在关闭页面前完成提交");
    }
  }, [session, requestId]);
  useEffect(() => () => detailAbort.current?.abort(), []);
  const focusRefreshing = useRef(false);
  useEffect(() => {
    const refresh = () => {
      const editing = document.activeElement?.matches("input, textarea, [contenteditable='true']");
      if (
        document.visibilityState !== "visible" ||
        editing ||
        receiveSheet ||
        submittingRef.current ||
        orderPager.loading ||
        recordPager.loading ||
        focusRefreshing.current
      )
        return;
      focusRefreshing.current = true;
      void loadData().finally(() => {
        focusRefreshing.current = false;
      });
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [loadData, receiveSheet, orderPager.loading, recordPager.loading]);

  useEffect(() => {
    return () => window.clearTimeout(toastTimer.current);
  }, []);

  const showToast = (message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 1800);
  };

  const currentOrder = view.kind === "orderDetail" ? findOrder(orders, view.orderId) : undefined;
  const currentRecord =
    view.kind === "recordDetail" || view.kind === "receiveResult"
      ? records.find((record) => record.id === view.recordId)
      : undefined;
  const sheetFound = receiveSheet
    ? findBox(orders, receiveSheet.orderId, receiveSheet.boxNo)
    : undefined;

  const scrollKey = useMemo(() => {
    if (view.kind === "orderDetail") {
      return `order-${view.orderId}`;
    }
    if (view.kind === "recordDetail") {
      return `record-${view.recordId}`;
    }
    if (view.kind === "receiveResult") {
      return `result-${view.recordId}`;
    }
    if (view.kind === "receiveDraft") return "receive-draft";
    return `tab-${tab}-${tab === "records" ? recordStatus : "list"}`;
  }, [tab, view, recordStatus]);

  const switchTab = (next: Tab) => {
    setTab(next);
    setView({ kind: "list" });
    setOrderQuery("");
    setReceiveQuery("");
    setDetailSegment("styles");
    setExpandedLine(null);
  };

  const openOrder = (orderId: number) => {
    setTab("orders");
    setDetailSegment("styles");
    setExpandedLine(null);
    setView({ kind: "orderDetail", orderId });
  };

  const openRecord = (recordId: string) => {
    setTab("records");
    setView({ kind: "recordDetail", recordId });
  };

  const goReceiving = (orderNo?: string) => {
    setTab("receiving");
    setView({ kind: "list" });
    setReceiveQuery(orderNo ?? "");
  };

  const openReceiveSheet = (orderId: number, boxNo: string) => {
    const found = findBox(orders, orderId, boxNo);
    if (!found) {
      return;
    }
    if (found.box.receivedAt) {
      showToast(`这箱已收：${found.box.receivedAt} · ${found.box.act}/${found.box.exp} 双`);
      return;
    }
    setReceiveSheet({
      orderId,
      boxNo,
      exp: found.box.exp,
      act: found.box.act,
      reason: found.box.reason,
    });
  };

  const adjustSheet = (delta: number) => {
    setReceiveSheet((current) => {
      if (!current) {
        return current;
      }
      const nextAct = Math.min(current.exp, Math.max(0, current.act + delta));
      return {
        ...current,
        act: nextAct,
        reason: nextAct >= current.exp ? "" : current.reason,
      };
    });
  };

  const setSheetAct = (value: number) => {
    setReceiveSheet((current) => {
      if (!current) {
        return current;
      }
      const nextAct = Math.min(current.exp, Math.max(0, Math.trunc(value)));
      return {
        ...current,
        act: nextAct,
        reason: nextAct >= current.exp ? "" : current.reason,
      };
    });
  };

  const setSheetReason = (reason: string) => {
    setReceiveSheet((current) => (current ? { ...current, reason } : current));
  };

  const confirmReceive = () => {
    if (!receiveSheet || submittingRef.current) {
      return;
    }
    const found = findBox(orders, receiveSheet.orderId, receiveSheet.boxNo);
    if (!found) {
      setReceiveSheet(null);
      return;
    }
    if (receiveSheet.act < receiveSheet.exp && !receiveSheet.reason) {
      showToast("未满箱请先选原因");
      return;
    }

    const time = nowTime();
    const act = receiveSheet.act;
    const reason = act < receiveSheet.exp ? receiveSheet.reason : "";
    setOrders((current) =>
      current.map((order) =>
        order.id !== receiveSheet.orderId
          ? order
          : {
              ...order,
              lines: order.lines.map((line) => ({
                ...line,
                boxes: line.boxes.map((box) =>
                  box.no !== receiveSheet.boxNo ? box : { ...box, act, reason, receivedAt: time },
                ),
              })),
            },
      ),
    );
    setSession((current) =>
      current.some(
        (item) => item.orderId === receiveSheet.orderId && item.boxNo === receiveSheet.boxNo,
      )
        ? current
        : [
            ...current,
            {
              orderId: receiveSheet.orderId,
              boxNo: receiveSheet.boxNo,
              actualPairs: act,
              shortReason: reason,
              details: {
                orderNo: found.order.no,
                customer: found.order.customer,
                developmentNo: found.line.dev,
                expectedPairs: receiveSheet.exp,
              },
            },
          ],
    );
    setReceiveSheet(null);
    showToast(
      `已收 ${found.order.no} / ${found.box.no} · ${act} 双${
        act < receiveSheet.exp ? "（未满）" : ""
      }`,
    );
  };

  const endReceiving = async () => {
    if (submittingRef.current) return;
    if (session.length === 0) {
      showToast("还没收货");
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const record = await submitReceipt(requestId, session, operator);
      sessionRef.current = [];
      setSession([]);
      setRequestId(newRequestId());
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        /* Retrying the same request ID is safe. */
      }
      setRecords((current) => [record, ...current.filter((item) => item.id !== record.id)]);
      setView({ kind: "receiveResult", recordId: record.id });
      await loadData();
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "收货提交失败，草稿已保留");
      showToast("提交失败，草稿已保留，请重试");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const cancelReceiving = async (record: ReceivingRecord) => {
    if (submittingRef.current || record.status === "已取消") return;
    if (
      !window.confirm(
        `取消收货记录 ${record.no}？\n本次收货的 ${record.boxCount} 箱将恢复为未收，可重新收货。原记录会保留为“已取消”。`,
      )
    )
      return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const cancelled = await cancelReceipt(record.id);
      setRecords((current) => current.map((item) => (item.id === cancelled.id ? cancelled : item)));
      setTab("records");
      setView({ kind: "recordDetail", recordId: record.id });
      await loadData();
      showToast("收货已取消，可重新收货");
    } catch (error) {
      const message = error instanceof Error ? error.message : "取消失败，请重试";
      setLoadError(message);
      showToast(message);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const finishReceiving = () => {
    setSession([]);
    setView({ kind: "list" });
    setTab("receiving");
    setReceiveQuery("");
    showToast("收货已提交，生成 1 张收货记录");
  };

  const viewRecordFromResult = () => {
    if (view.kind !== "receiveResult") {
      return;
    }
    const recordId = view.recordId;
    setSession([]);
    setTab("records");
    setView({ kind: "recordDetail", recordId });
  };

  const title =
    view.kind === "orderDetail"
      ? currentOrder?.no || "订单"
      : view.kind === "recordDetail"
        ? currentRecord?.no || "收货记录"
        : view.kind === "receiveResult"
          ? "收货结果"
          : view.kind === "receiveDraft"
            ? "本次收货明细"
            : TAB_TITLES[tab];
  const backLabel =
    view.kind === "orderDetail" ? "订单" :
    view.kind === "recordDetail" ? "记录" :
    view.kind === "receiveDraft" ? "收货" : undefined;
  const onBack = backLabel ? () => setView({ kind: "list" }) : undefined;
  const draftPairs = session.reduce((sum, box) => sum + box.actualPairs, 0);

  let page: ReactNode;
  if (view.kind === "orderDetail") {
    page = currentOrder ? (
      <OrderDetailPage
        order={currentOrder}
        records={visibleRecords}
        segment={detailSegment}
        expandedLine={expandedLine}
        recordsLoading={recordsLoading}
        onSegmentChange={setDetailSegment}
        onToggleLine={(lineId) =>
          setExpandedLine((current) => (current === lineId ? null : lineId))
        }
        onGoReceiving={() => goReceiving(currentOrder.no)}
        onOpenRecord={openRecord}
      />
    ) : (
      <div className="empty">订单不存在</div>
    );
  } else if (view.kind === "recordDetail" || view.kind === "receiveResult") {
    page = currentRecord ? (
      <RecordView
        key={currentRecord.id}
        record={currentRecord}
        mode={view.kind === "receiveResult" ? "result" : "detail"}
        cancelling={submitting}
        onCancel={() => void cancelReceiving(currentRecord)}
        onGoReceiving={goReceiving}
      />
    ) : (
      <div className="empty">收货记录不存在</div>
    );
  } else if (view.kind === "receiveDraft") {
    page = <ReceivingDraftPage orders={orders} boxes={session} totalPairs={draftPairs} />;
  } else if (tab === "orders") {
    page = (
      <OrdersPage
        orders={visibleOrders}
        records={records}
        query={orderQuery}
        loading={loading}
        onQueryChange={setOrderQuery}
        onOpenOrder={openOrder}
      />
    );
  } else if (tab === "receiving") {
    page = (
      <ReceivingPage
        orders={visibleOrders}
        records={records}
        query={receiveQuery}
        loading={loading}
        onQueryChange={setReceiveQuery}
        onOpenReceive={openReceiveSheet}
        hasMore={orderPager.hasMore}
        error={orderPager.error}
        onLoadMore={orderPager.loadNext}
        onRetry={orderPager.retry}
      />
    );
  } else if (tab === "records") {
    page = (
      <RecordsPage
        records={visibleRecords}
        status={recordStatus}
        loading={recordsLoading}
        recordsTotal={recordPager.loaded ? recordPager.total : undefined}
        onStatusChange={setRecordStatus}
        onOpenRecord={openRecord}
      />
    );
  } else {
    page = (
      <MorePage
        draftCount={session.length}
        onClearDraft={() => {
          if (
            submittingRef.current ||
            !window.confirm("放弃本次收货草稿？未提交的箱子可重新收货。")
          )
            return;
          sessionRef.current = [];
          setSession([]);
          setRequestId(newRequestId());
          setReceiveSheet(null);
          void loadData();
        }}
        onRefresh={() => void loadData()}
        operator={operator}
        onOperatorChange={(value) => {
          setOperator(value);
          try {
            localStorage.setItem("shoe-workshop-operator", value);
          } catch {
            showToast("收货人仅在本次会话生效");
          }
        }}
      />
    );
  }

  const endReceivingButton = (className?: string) => (
    <button type="button" className={className} disabled={submitting} onClick={() => void endReceiving()}>
      {submitting ? "提交中…" : "结束收货"}
    </button>
  );
  const footer =
    view.kind === "receiveResult" ? (
      <div className="fixedbar">
        <div className="row footer-actions">
          <button type="button" className="btn" onClick={viewRecordFromResult}>
            看这张收货记录
          </button>
          <button type="button" className="btn primary" onClick={finishReceiving}>
            完成
          </button>
        </div>
        {currentRecord && currentRecord.status !== "已完成" && currentRecord.status !== "已取消" && (
          <span className="hint">到 PC 打开这张记录，给已齐套的未开单款开出货单</span>
        )}
      </div>
    ) : view.kind === "receiveDraft" ? (
      <div className="fixedbar">
        {endReceivingButton("btn primary block")}
        <span className="hint">草稿保存在本机，结束收货后同步到 PC</span>
      </div>
    ) : view.kind === "list" ? (
      <>
        {tab === "receiving" && session.length > 0 ? (
          <div className="sessionbar">
            <div className="sessionbar-summary">
              <strong>本次已收 {session.length} 箱</strong>
              <span>{draftPairs} 双 · {new Set(session.map((box) => box.orderId)).size} 单</span>
            </div>
            <div className="sessionbar-actions">
              <button type="button" onClick={() => setView({ kind: "receiveDraft" })}>
                查看明细
              </button>
              {endReceivingButton()}
            </div>
          </div>
        ) : null}
        <TabBar tab={tab} sessionCount={session.length} onSwitch={switchTab} />
      </>
    ) : null;

  const overlay =
    receiveSheet && sheetFound ? (
      <ReceiveSheet
        order={sheetFound.order}
        line={sheetFound.line}
        box={sheetFound.box}
        sheet={receiveSheet}
        onAdjust={adjustSheet}
        onSetAct={setSheetAct}
        onReason={setSheetReason}
        onCancel={() => setReceiveSheet(null)}
        onConfirm={confirmReceive}
      />
    ) : null;

  const visibleError = loadError;

  return (
    <PhoneShell
      title={title}
      backLabel={backLabel}
      onBack={onBack}
      footer={footer}
      overlay={overlay}
      toast={toast}
      scrollKey={scrollKey}
    >
      {visibleError ? (
        <div className="card">
          <div role="alert" className="meta red">
            {visibleError}
          </div>
          <button className="btn sm" onClick={() => void loadData()}>
            重新加载
          </button>
        </div>
      ) : null}
      {
        <>
          {page}
          {ordersActive && tab !== "receiving" ? (
            <InfiniteScroll
              hasMore={orderPager.hasMore}
              loading={orderPager.loading}
              error={orderPager.error}
              onLoad={orderPager.loadNext}
              onRetry={orderPager.retry}
            />
          ) : null}
          {needsRecords ? (
            <InfiniteScroll
              hasMore={recordPager.hasMore}
              loading={recordPager.loading}
              error={recordPager.error}
              onLoad={recordPager.loadNext}
              onRetry={recordPager.retry}
            />
          ) : null}
        </>
      }
    </PhoneShell>
  );
}

function TabBar({
  tab,
  sessionCount,
  onSwitch,
}: {
  tab: Tab;
  sessionCount: number;
  onSwitch: (tab: Tab) => void;
}) {
  const tabs: Array<{ key: Tab; label: string; icon: ReactNode }> = [
    { key: "orders", label: "订单", icon: <OrdersIcon /> },
    { key: "receiving", label: "收货", icon: <ReceivingIcon /> },
    { key: "records", label: "记录", icon: <RecordsIcon /> },
    { key: "more", label: "更多", icon: <MoreIcon /> },
  ];

  return (
    <nav className="tabbar">
      {tabs.map((item) => (
        <button
          type="button"
          key={item.key}
          className={tab === item.key ? "on" : ""}
          onClick={() => onSwitch(item.key)}
        >
          <span className="ic">
            {item.icon}
            {item.key === "receiving" && sessionCount > 0 ? (
              <span className="badge">{sessionCount}</span>
            ) : null}
          </span>
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  );
}
