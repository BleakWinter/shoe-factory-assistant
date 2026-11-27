import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type {
  DetailSegment,
  DemoState,
  Order,
  ReceiveSheetState,
  ReceivingRecord,
  RecordSegment,
  SessionBox,
  Tab,
  View,
} from "./types";
import { createInitialOrders } from "./data/orders";
import { buildReceivingRecord, findBox, findOrder, nowTime } from "./lib/orders";
import { PhoneShell } from "./components/PhoneShell";
import { ReceiveSheet } from "./components/ReceiveSheet";
import { RecordView } from "./components/RecordView";
import {
  MoreIcon,
  OrdersIcon,
  ReceivingIcon,
  RecordsIcon,
} from "./components/Icons";
import { OrdersPage } from "./pages/OrdersPage";
import { OrderDetailPage } from "./pages/OrderDetailPage";
import { ReceivingPage } from "./pages/ReceivingPage";
import { RecordsPage } from "./pages/RecordsPage";
import { MorePage } from "./pages/MorePage";

const STORAGE_KEY = "shoe-factory-workshop-mobile-v1";

const TAB_TITLES: Record<Tab, string> = {
  orders: "订单",
  receiving: "收货",
  records: "收货记录",
  more: "更多",
};

function loadDemoState(): DemoState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DemoState>;
      if (
        Array.isArray(parsed.orders) &&
        Array.isArray(parsed.records) &&
        Array.isArray(parsed.session)
      ) {
        return {
          orders: parsed.orders,
          records: parsed.records,
          session: parsed.session,
        };
      }
    }
  } catch {
    // fall through to a clean demo state
  }
  return { orders: createInitialOrders(), records: [], session: [] };
}

export default function App() {
  const [initialState] = useState(loadDemoState);
  const [orders, setOrders] = useState<Order[]>(initialState.orders);
  const [records, setRecords] = useState<ReceivingRecord[]>(initialState.records);
  const [session, setSession] = useState<SessionBox[]>(initialState.session);

  const [tab, setTab] = useState<Tab>("orders");
  const [view, setView] = useState<View>({ kind: "list" });
  const [orderQuery, setOrderQuery] = useState("");
  const [receiveQuery, setReceiveQuery] = useState("");
  const [detailSegment, setDetailSegment] = useState<DetailSegment>("styles");
  const [expandedLine, setExpandedLine] = useState<string | null>(null);
  const [recordSegment, setRecordSegment] = useState<RecordSegment>("records");
  const [receiveSheet, setReceiveSheet] = useState<ReceiveSheetState | null>(null);

  const [toast, setToast] = useState("");
  const toastTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ orders, records, session }));
    } catch {
      // local demo persistence is best-effort
    }
  }, [orders, records, session]);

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
    return `tab-${tab}`;
  }, [tab, view]);

  const switchTab = (next: Tab) => {
    setTab(next);
    setView({ kind: "list" });
    setOrderQuery("");
    setReceiveQuery("");
    setDetailSegment("styles");
    setExpandedLine(null);
    if (next === "records") {
      setRecordSegment("records");
    }
  };

  const openOrder = (orderId: number) => {
    setTab("orders");
    setDetailSegment("styles");
    setExpandedLine(null);
    setView({ kind: "orderDetail", orderId });
  };

  const openRecord = (recordId: string) => {
    setTab("records");
    setRecordSegment("records");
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
      showToast(
        `这箱已收：${found.box.receivedAt} · ${found.box.act}/${found.box.exp} 双`,
      );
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
    if (!receiveSheet) {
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
                  box.no !== receiveSheet.boxNo
                    ? box
                    : { ...box, act, reason, receivedAt: time },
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
        : [...current, { orderId: receiveSheet.orderId, boxNo: receiveSheet.boxNo }],
    );
    setReceiveSheet(null);
    showToast(
      `已收 ${found.order.no} / ${found.box.no} · ${act} 双${
        act < receiveSheet.exp ? "（未满）" : ""
      }`,
    );
  };

  const endReceiving = () => {
    if (session.length === 0) {
      showToast("还没收货");
      return;
    }
    const record = buildReceivingRecord(orders, session, records);
    if (!record) {
      showToast("还没收货");
      return;
    }
    setRecords((current) => [record, ...current]);
    setView({ kind: "receiveResult", recordId: record.id });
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
    setRecordSegment("records");
    setView({ kind: "recordDetail", recordId });
  };

  const resetDemo = () => {
    if (!window.confirm("恢复初始演示数据？本机收货记录会被清空。")) {
      return;
    }
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore storage failures
    }
    setOrders(createInitialOrders());
    setRecords([]);
    setSession([]);
    setTab("orders");
    setView({ kind: "list" });
    setOrderQuery("");
    setReceiveQuery("");
    setDetailSegment("styles");
    setExpandedLine(null);
    setRecordSegment("records");
    setReceiveSheet(null);
    showToast("已恢复初始数据");
  };

  const title =
    view.kind === "orderDetail"
      ? currentOrder?.no || "订单"
      : view.kind === "recordDetail"
        ? currentRecord?.no || "收货记录"
        : view.kind === "receiveResult"
          ? "收货结果"
          : TAB_TITLES[tab];
  const backLabel =
    view.kind === "orderDetail" ? "订单" : view.kind === "recordDetail" ? "记录" : undefined;
  const onBack =
    view.kind === "orderDetail" || view.kind === "recordDetail"
      ? () => setView({ kind: "list" })
      : undefined;

  let page: ReactNode;
  if (view.kind === "orderDetail") {
    page = currentOrder ? (
      <OrderDetailPage
        order={currentOrder}
        records={records}
        segment={detailSegment}
        expandedLine={expandedLine}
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
        record={currentRecord}
        mode={view.kind === "receiveResult" ? "result" : "detail"}
      />
    ) : (
      <div className="empty">收货记录不存在</div>
    );
  } else if (tab === "orders") {
    page = (
      <OrdersPage
        orders={orders}
        records={records}
        query={orderQuery}
        onQueryChange={setOrderQuery}
        onOpenOrder={openOrder}
      />
    );
  } else if (tab === "receiving") {
    page = (
      <ReceivingPage
        orders={orders}
        records={records}
        query={receiveQuery}
        onQueryChange={setReceiveQuery}
        onOpenReceive={openReceiveSheet}
      />
    );
  } else if (tab === "records") {
    page = (
      <RecordsPage
        orders={orders}
        records={records}
        segment={recordSegment}
        onSegmentChange={setRecordSegment}
        onOpenRecord={openRecord}
        onGoReceiveOrder={(orderNo) => goReceiving(orderNo)}
      />
    );
  } else {
    page = <MorePage onReset={resetDemo} />;
  }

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
        <span className="hint">到 PC 打开这张记录，挑可出订单开出货单</span>
      </div>
    ) : view.kind === "list" ? (
      <>
        {tab === "receiving" && session.length > 0 ? (
          <div className="sessionbar">
            <span>
              本次已收 {session.length} 箱 ·{" "}
              {new Set(session.map((item) => item.orderId)).size} 个订单
            </span>
            <button type="button" onClick={endReceiving}>
              结束收货
            </button>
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
      {page}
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
