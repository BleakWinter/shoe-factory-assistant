import { ArrowLeftOutlined, BorderOuterOutlined, DownloadOutlined, ReloadOutlined } from "@ant-design/icons";
import { Button, Drawer, Result, Select, Spin, Tag, Typography } from "antd";
import { useEffect, useRef, useState } from "react";
import request from "../utils/request";
import "./orderExcelViewer.css";

interface Props {
  taskId: number;
  label: string;
  filename?: string;
  downloading: boolean;
  onDownload: () => void;
  onClose: () => void;
}

interface Editor {
  destroyEditor: () => void;
}

interface DocsAPI {
  DocEditor: new (id: string, config: Record<string, unknown>) => Editor;
}

type ViewConfig = {
  documentType: "cell";
  document: { key: string; permissions: { edit: boolean; print: boolean } };
  editorConfig: { mode: string; callbackUrl?: string };
  token: string;
};

let apiPromise: Promise<DocsAPI> | undefined;
let editorNumber = 0;

function loadDocsAPI() {
  const host = window as Window & { DocsAPI?: DocsAPI };
  if (host.DocsAPI?.DocEditor) return Promise.resolve(host.DocsAPI);
  if (!apiPromise) {
    apiPromise = new Promise<DocsAPI>((resolve, reject) => {
      const script = document.createElement("script");
      const fail = () => {
        window.clearTimeout(timeout);
        script.remove();
        apiPromise = undefined;
        reject(new Error("无法连接在线查看服务，请稍后重试"));
      };
      const timeout = window.setTimeout(fail, 25_000);
      script.src = "/onlyoffice/web-apps/apps/api/documents/api.js";
      script.onload = () => {
        window.clearTimeout(timeout);
        if (host.DocsAPI?.DocEditor) resolve(host.DocsAPI);
        else fail();
      };
      script.onerror = fail;
      document.head.appendChild(script);
    });
  }
  return apiPromise;
}

// Optional shortcuts for the pinned, same-origin editor. Keep native tabs and
// View > Page Break Preview available if the editor markup changes.
function sheetTabs(target: HTMLDivElement) {
  const doc = target.querySelector("iframe")?.contentDocument;
  return Array.from(doc?.querySelectorAll<HTMLElement>("#status-sheets-bar [tabtitle]") ?? []);
}

type SheetNavigation = {
  names: string[];
  current: () => string | undefined;
  activate: (name: string) => void;
};

function activeSheet(doc: Document) {
  return doc.querySelector("#status-sheets-bar .active [tabtitle]")?.getAttribute("tabtitle") ?? undefined;
}

function followPageBreakPreview(doc: Document) {
  const bar = doc.getElementById("status-sheets-bar");
  let current: string | null = null;
  let timer: number | undefined;
  const activate = (attempt = 0) => {
    const button = doc.querySelector<HTMLButtonElement>("#slot-btn-view-pagebreak button");
    if (button && !button.disabled && button.hasAttribute("aria-pressed")) {
      if (button.getAttribute("aria-pressed") === "false") button.click();
    } else if (attempt < 8) {
      timer = window.setTimeout(() => activate(attempt + 1), 150);
    }
  };
  const onSheetChange = () => {
    const name = activeSheet(doc);
    if (!name || current === name) return;
    current = name;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => activate(), 150);
  };
  const observer = new MutationObserver(onSheetChange);
  if (bar) observer.observe(bar, { subtree: true, attributes: true, attributeFilter: ["class"], childList: true });
  onSheetChange();
  return () => {
    observer.disconnect();
    window.clearTimeout(timer);
  };
}

function Workbook({ taskId, layoutFor, initialSheet, retry, onSheets, onSource }: {
  taskId: number;
  layoutFor?: string;
  initialSheet?: string;
  retry: () => void;
  onSheets: (sheets?: SheetNavigation) => void;
  onSource: (key?: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const target = container.current!;
    const controller = new AbortController();
    const { signal } = controller;
    const layout = Boolean(layoutFor);
    let editor: Editor | undefined;
    let stopFollowing: (() => void) | undefined;
    let tabsTimer: number | undefined;
    const stop = () => {
      controller.abort();
      window.clearTimeout(timeout);
      window.clearTimeout(tabsTimer);
      stopFollowing?.();
      onSource(undefined);
      onSheets(undefined);
      editor?.destroyEditor();
      editor = undefined;
      target.replaceChildren();
    };
    const fail = (message: string) => {
      if (signal.aborted) return;
      stop();
      setError(message);
    };
    const timeout = window.setTimeout(() => fail("打开工作簿超时，请重试或下载原件"), 90_000);
    function collectTabs(attempt = 0) {
      if (signal.aborted) return;
      const tabs = sheetTabs(target);
      if (!tabs.length && attempt < 10) {
        tabsTimer = window.setTimeout(() => collectTabs(attempt + 1), 200);
        return;
      }
      if (!tabs.length) return;
      const doc = tabs[0].ownerDocument;
      const activate = (name: string) => {
        if (!signal.aborted && name !== activeSheet(doc)) {
          sheetTabs(target).find(tab => tab.getAttribute("tabtitle") === name)?.click();
        }
      };
      if (initialSheet) activate(initialSheet);
      if (layout) stopFollowing = followPageBreakPreview(doc);
      onSheets({ names: tabs.map(tab => tab.getAttribute("tabtitle")!), current: () => activeSheet(doc), activate });
    }
    async function open() {
      const [api, response] = await Promise.all([
        loadDocsAPI(),
        request.get<ViewConfig>(`/print-tasks/${taskId}/${layout ? "office-layout" : "office-view"}`, {
          signal, timeout: 45_000,
          headers: layout ? { "If-Match": `"${layoutFor}"` } : undefined,
        }),
      ]);
      if (signal.aborted) return;
      const config = response.data;
      const key = config?.document?.key;
      if (!config?.token || config.documentType !== "cell" ||
          config.document?.permissions?.edit !== layout || config.document.permissions.print !== true ||
          config.editorConfig?.mode !== (layout ? "edit" : "view") ||
          (layout
            ? !key?.startsWith(`shoe-layout-${taskId}-`) || !config.editorConfig.callbackUrl?.includes(`/discard/${key}/`)
            : !key?.startsWith(`shoe-${taskId}-`) || config.editorConfig.callbackUrl)) {
        throw new Error(layout ? "临时打印副本不可用，请返回原件" : "在线查看尚未就绪，请下载原件查看");
      }
      // The SDK replaces its placeholder with an iframe. React owns only the outer div.
      const mount = document.createElement("div");
      mount.id = `shoe-excel-${++editorNumber}`;
      target.append(mount);
      editor = new api.DocEditor(mount.id, {
        ...config,
        width: "100%",
        height: "100%",
        type: "desktop",
        events: {
          onDocumentReady: () => {
            if (signal.aborted) return;
            window.clearTimeout(timeout);
            setReady(true);
            if (!layout) onSource(key);
            collectTabs();
          },
          onError: () => fail("工作簿打开失败，请重试或下载原件查看"),
          onRequestRefreshFile: () => fail("文件版本已更新，请重新打开"),
        },
      });
    }
    void open().catch((err) => fail(err instanceof Error ? err.message : "打开工作簿失败"));
    return stop;
  }, [taskId, layoutFor, initialSheet, onSheets, onSource]);
  return (
    <div className="order-excel-stage">
      <div className="order-excel-frame" ref={container} />
      {error ? (
        <div className="order-excel-overlay">
          <Result status="warning" title={layoutFor ? "暂时无法调整分页" : "暂时无法在线查看"} subTitle={error}
            extra={<Button icon={<ReloadOutlined />} onClick={retry}>重新打开</Button>} />
        </div>
      ) : !ready && (
        <div className="order-excel-overlay" role="status">
          <Spin size="large" />
          <span>{layoutFor ? "正在打开临时打印副本…" : "正在打开 Excel 原件…"}</span>
        </div>
      )}
    </div>
  );
}

export default function OrderExcelViewer(props: Props) {
  const [attempt, setAttempt] = useState(0);
  const [sheets, setSheets] = useState<SheetNavigation>();
  const [source, setSource] = useState<string>();
  const [layoutFor, setLayoutFor] = useState<string>();
  const [initialSheet, setInitialSheet] = useState<string>();
  const switchMode = () => {
    setInitialSheet(sheets?.current());
    setLayoutFor(layoutFor ? undefined : source);
  };
  return (
    <Drawer open width="100%" onClose={props.onClose} closable={false}
      styles={{ body: { padding: 0 }, header: { padding: "9px 14px" } }}
      title={
        <div className="order-excel-header">
          <Button type="link" icon={<ArrowLeftOutlined />} onClick={props.onClose}>返回列表</Button>
          <span>{props.label}</span>
          <Tag color={layoutFor ? "orange" : "green"}>{layoutFor ? "临时打印副本" : "只读"}</Tag>
          {layoutFor ? (
            <Typography.Text className="order-excel-layout-tip">
              拖动蓝线调整分页。副本可编辑，退出后不保留更改。
            </Typography.Text>
          ) : (
            <Typography.Text type="secondary" ellipsis={{ tooltip: props.filename }}>
              {props.filename}
            </Typography.Text>
          )}
          {sheets && sheets.names.length > 1 && (
            <Select
              showSearch
              aria-label="查找工作表"
              placeholder={`查找工作表（${sheets.names.length}）`}
              style={{ width: 186 }}
              popupMatchSelectWidth={260}
              value={null}
              notFoundContent="未找到匹配的工作表"
              optionFilterProp="label"
              options={sheets.names.map(name => ({ label: name, value: name }))}
              onChange={sheets.activate}
            />
          )}
          <Button icon={layoutFor ? <ArrowLeftOutlined /> : <BorderOuterOutlined />}
            disabled={!layoutFor && !source} onClick={switchMode}>
            {layoutFor ? "返回原件" : "调整分页"}
          </Button>
          <Button icon={<DownloadOutlined />} onClick={props.onDownload} loading={props.downloading}>
            下载原件
          </Button>
        </div>
      }
    >
      <Workbook key={`${props.taskId}-${layoutFor || "view"}-${attempt}`} taskId={props.taskId}
        layoutFor={layoutFor} initialSheet={initialSheet} onSource={setSource}
        onSheets={setSheets} retry={() => setAttempt(n => n + 1)} />
    </Drawer>
  );
}
