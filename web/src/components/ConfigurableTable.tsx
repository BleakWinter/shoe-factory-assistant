import { SettingOutlined } from "@ant-design/icons";
import { Button, Checkbox, Empty, Input, Popover, Space, Table } from "antd";
import type { TableProps } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useEffect, useMemo, useState } from "react";
import "./configurableTable.css";

interface Preferences { hiddenKeys: string[]; hideSizes: boolean; defaultsVersion?: string }
interface Props<Row extends object> extends Omit<TableProps<Row>, "columns"> {
  columns: ColumnsType<Row>;
  settingsKey: string;
  columnLabels?: Record<string, string>;
  defaultHiddenKeys?: string[];
  defaultsVersion?: string;
  onVisibleColumnsChange?: (keys: string[]) => void;
  columnSettingsDisabled?: boolean;
}

export default function ConfigurableTable<Row extends object>({
  columns, settingsKey, columnLabels, defaultHiddenKeys = [], defaultsVersion,
  onVisibleColumnsChange, columnSettingsDisabled = false, scroll, ...props
}: Props<Row>) {
  const storageKey = `shoe-factory:table-columns:${settingsKey}:v2`;
  const choices = useMemo(() => columns.map((column, index) => {
    const dataIndex = "dataIndex" in column ? column.dataIndex : undefined;
    const key = String(column.key ?? (Array.isArray(dataIndex) ? dataIndex.join(".") : dataIndex) ?? `column-${index}`);
    return { key, column, size: key.startsWith("size:"), required: Boolean(column.fixed),
      label: columnLabels?.[key] || (typeof column.title === "string" ? column.title : key) };
  }), [columns, columnLabels]);
  const defaults = (): Preferences => ({ hiddenKeys: [...defaultHiddenKeys], hideSizes: false, defaultsVersion });
  const [preferences, setPreferences] = useState<Preferences>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (saved && typeof saved === "object" && "hiddenKeys" in saved && Array.isArray(saved.hiddenKeys)
        && saved.hiddenKeys.every((key) => typeof key === "string")) {
        const previousVersion = "defaultsVersion" in saved ? saved.defaultsVersion : undefined;
        return { hiddenKeys: [...new Set([...saved.hiddenKeys,
          ...(previousVersion === defaultsVersion ? [] : defaultHiddenKeys)])],
          hideSizes: "hideSizes" in saved && saved.hideSizes === true, defaultsVersion };
      }
    } catch { /* 无法读取时使用默认列。 */ }
    return defaults();
  });
  const [search, setSearch] = useState("");
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(preferences)); } catch { /* 存储不可用时仍可切换列。 */ }
  }, [preferences, storageKey]);
  const isVisible = (choice: typeof choices[number]) => choice.required || (!preferences.hiddenKeys.includes(choice.key)
    && !(choice.size && preferences.hideSizes));
  const visibleChoices = choices.filter(isVisible);
  const visibleKeys = JSON.stringify(visibleChoices.map(({ key }) => key));
  useEffect(() => { onVisibleColumnsChange?.(JSON.parse(visibleKeys) as string[]); }, [onVisibleColumnsChange, visibleKeys]);
  const sizeChoices = choices.filter(({ size }) => size);
  const shownSizes = sizeChoices.filter(isVisible).length;
  const matches = (label: string) => label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  const matchingSizeChoices = sizeChoices.filter((choice) => matches(choice.label) || matches("尺码数量"));
  function toggle(key: string, checked: boolean) {
    if (choices.find((choice) => choice.key === key)?.required) return;
    setPreferences((previous) => {
      const hidden = new Set(previous.hiddenKeys);
      const size = key.startsWith("size:");
      if (size && previous.hideSizes && checked) sizeChoices.filter((choice) => !choice.required).forEach((choice) => hidden.add(choice.key));
      if (checked) hidden.delete(key); else hidden.add(key);
      return { ...previous, hiddenKeys: [...hidden], hideSizes: size && checked ? false : previous.hideSizes };
    });
  }
  const renderChoice = (choice: typeof choices[number]) => <Checkbox key={choice.key} checked={isVisible(choice)} disabled={choice.required || columnSettingsDisabled}
    onChange={(event) => toggle(choice.key, event.target.checked)}>{choice.label}{choice.required && "（必选）"}</Checkbox>;
  const settings = <div className="table-column-settings">
    <Space wrap>
      <Button size="small" disabled={columnSettingsDisabled} onClick={() => setPreferences({ hiddenKeys: [], hideSizes: false, defaultsVersion })}>全选</Button>
      <Button size="small" disabled={columnSettingsDisabled} onClick={() => setPreferences({ hiddenKeys: choices.filter((choice) => !choice.required).map(({ key }) => key), hideSizes: true, defaultsVersion })}>清空可选列</Button>
      <Button size="small" disabled={columnSettingsDisabled} onClick={() => setPreferences(defaults())}>恢复默认</Button>
    </Space>
    <Input allowClear placeholder="搜索列名" value={search} onChange={(event) => setSearch(event.target.value)} />
    <div className="table-column-options">
      {choices.filter((choice) => !choice.size && matches(choice.label)).map(renderChoice)}
    </div>
    {matchingSizeChoices.length > 0 && <>
      <Checkbox checked={shownSizes === sizeChoices.length} indeterminate={shownSizes > 0 && shownSizes < sizeChoices.length}
        disabled={columnSettingsDisabled || sizeChoices.every((choice) => choice.required)}
        onChange={(event) => {
          const checked = event.target.checked;
          setPreferences((previous) => ({ ...previous, hideSizes: !checked,
            hiddenKeys: checked ? previous.hiddenKeys.filter((key) => !key.startsWith("size:")) : previous.hiddenKeys }));
        }}>全部尺码列</Checkbox>
      <div className="table-column-options table-column-size-options">{matchingSizeChoices.map(renderChoice)}</div>
    </>}
  </div>;
  const width = visibleChoices.reduce((total, { column }) => total + (Number(column.width) || 140), 0)
    + (props.rowSelection ? 32 : 0) + (props.expandable ? 32 : 0);
  return <div className="configurable-table">
    <div className="table-column-toolbar">
      <span>显示 {visibleChoices.length} / {choices.length} 列</span>
      <Popover title="选择显示的列" content={settings} trigger="click" placement="bottomRight">
        <Button icon={<SettingOutlined />} disabled={columnSettingsDisabled}>显示列</Button>
      </Popover>
    </div>
    {visibleChoices.length > 0 ? <Table<Row> {...props} columns={visibleChoices.map(({ column }) => column)}
      scroll={{ ...scroll, x: Math.max(300, width) }} />
      : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="请在「显示列」中选择要显示的列" />}
  </div>;
}
