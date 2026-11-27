interface MorePageProps {
  draftCount: number;
  onClearDraft: () => void;
  onRefresh: () => void;
  operator: string;
  onOperatorChange: (value: string) => void;
}
export function MorePage({
  draftCount,
  onClearDraft,
  onRefresh,
  operator,
  onOperatorChange,
}: MorePageProps) {
  return (
    <>
      <div className="card">
        <div className="row">
          <strong>车间助手</strong>
          <span className="tag gray">车间端</span>
        </div>
        <div className="divider" />
        <div className="meta more-copy">
          订单、收货记录与 PC 管理端同步。结束收货后提交到服务器；未提交的箱子保留为本机草稿。
        </div>
      </div>
      <div className="card">
        <label className="meta">
          收货人（可选）
          <input
            aria-label="收货人"
            maxLength={64}
            value={operator}
            onChange={(event) => onOperatorChange(event.target.value)}
          />
        </label>
      </div>
      {draftCount > 0 ? (
        <div className="card">
          <div className="row">
            <strong>本次草稿 {draftCount} 箱</strong>
            <button className="btn sm" onClick={onClearDraft}>
              放弃草稿
            </button>
          </div>
        </div>
      ) : null}
      <div className="card">
        <div className="row">
          <strong>刷新订单与收货记录</strong>
          <button className="btn sm" onClick={onRefresh}>
            刷新
          </button>
        </div>
        <div className="meta small">PC 补满或开单后，可在此刷新查看最新状态。</div>
      </div>
    </>
  );
}
