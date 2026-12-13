import { ArrowLeftOutlined, DownloadOutlined, ReloadOutlined } from "@ant-design/icons";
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
  document: { title: string; permissions: { edit: boolean } };
  editorConfig: { mode: string };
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

// Optional shortcut for large workbooks. Read only the tab labels exposed by the
// pinned, same-origin viewer. If a new version changes the markup, keep native tabs.
function sheetTabs(target: HTMLDivElement) {
  const doc = target.querySelector("iframe")?.contentDocument;
  return Array.from(doc?.querySelectorAll<HTMLElement>("#status-sheets-bar [tabtitle]") ?? []);
}

type Sheet = { name: string; activate: () => void };

function Workbook({ taskId, retry, onSheets }: {
  taskId: number;
  retry: () => void;
  onSheets: (sheets: Sheet[]) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const target = container.current!;
    const controller = new AbortController();
    const { signal } = controller;
    let editor: Editor | undefined;
    let tabsTimer: number | undefined;
    const stop = () => {
      controller.abort();
      window.clearTimeout(timeout);
      window.clearTimeout(tabsTimer);
      onSheets([]);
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
      onSheets(tabs.map(tab => {
        const name = tab.getAttribute("tabtitle")!;
        return {
          name,
          activate: () => {
            if (!signal.aborted) {
              sheetTabs(target).find(item => item.getAttribute("tabtitle") === name)?.click();
            }
          },
        };
      }));
    }
    async function open() {
      const [api, response] = await Promise.all([
        loadDocsAPI(),
        request.get<ViewConfig>(`/print-tasks/${taskId}/office-view`, { signal, timeout: 45_000 }),
      ]);
      if (signal.aborted) return;
      const config = response.data;
      if (!config?.token || config.documentType !== "cell" ||
          config.document?.permissions?.edit !== false || config.editorConfig?.mode !== "view") {
        throw new Error("在线查看尚未就绪，请下载原件查看");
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
            collectTabs();
          },
          onError: () => fail("工作簿打开失败，请重试或下载原件查看"),
          onRequestRefreshFile: () => fail("文件版本已更新，请重新打开"),
        },
      });
    }
    void open().catch((err) => fail(err instanceof Error ? err.message : "打开工作簿失败"));
    return stop;
  }, [taskId, onSheets]);
  return (
    <div className="order-excel-stage">
      <div className="order-excel-frame" ref={container} />
      {error ? (
        <div className="order-excel-overlay">
          <Result status="warning" title="暂时无法在线查看" subTitle={error}
            extra={<Button icon={<ReloadOutlined />} onClick={retry}>重新打开</Button>} />
        </div>
      ) : !ready && (
        <div className="order-excel-overlay" role="status">
          <Spin size="large" />
          <span>正在打开 Excel 原件…</span>
        </div>
      )}
    </div>
  );
}

export default function OrderExcelViewer(props: Props) {
  const [attempt, setAttempt] = useState(0);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  return (
    <Drawer open width="100%" onClose={props.onClose} closable={false}
      styles={{ body: { padding: 0 }, header: { padding: "9px 14px" } }}
      title={
        <div className="order-excel-header">
          <Button type="link" icon={<ArrowLeftOutlined />} onClick={props.onClose}>返回列表</Button>
          <span>{props.label}</span>
          <Tag color="green">只读</Tag>
          <Typography.Text type="secondary" ellipsis={{ tooltip: props.filename }}>
            {props.filename}
          </Typography.Text>
          {sheets.length > 1 && (
            <Select
              showSearch
              aria-label="查找工作表"
              placeholder={`查找工作表（${sheets.length}）`}
              style={{ width: 186 }}
              popupMatchSelectWidth={260}
              value={null}
              notFoundContent="未找到匹配的工作表"
              optionFilterProp="label"
              options={sheets.map(({ name }, index) => ({ label: name, value: index }))}
              onChange={(index: number) => sheets[index]?.activate()}
            />
          )}
          <Button icon={<DownloadOutlined />} onClick={props.onDownload} loading={props.downloading}>
            下载原件
          </Button>
        </div>
      }
    >
      <Workbook key={`${props.taskId}-${attempt}`} taskId={props.taskId}
        onSheets={setSheets} retry={() => setAttempt(n => n + 1)} />
    </Drawer>
  );
}
