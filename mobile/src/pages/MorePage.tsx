interface MorePageProps {
  onReset: () => void;
}

export function MorePage({ onReset }: MorePageProps) {
  return (
    <>
      <div className="card">
        <div className="row">
          <strong>车间助手</strong>
          <span className="tag gray">演示</span>
        </div>
        <div className="divider" />
        <div className="meta more-copy">
          订单与收货的手机端。订单导入、开出货单在 PC 管理端。
          <br />
          数据保存在本机，仅用于演示；正式版接后端后自动同步。
        </div>
      </div>

      <div className="card">
        <div className="row">
          <strong>恢复初始数据</strong>
          <button type="button" className="btn sm" onClick={onReset}>
            重置
          </button>
        </div>
        <div className="meta small more-copy">会清空本机的收货记录和箱数修改。</div>
      </div>

      <div className="card">
        <div className="kv">
          <span>版本</span>
          <b>v0.4 车间端</b>
        </div>
        <div className="kv">
          <span>屏幕</span>
          <b>手机自适应</b>
        </div>
        <div className="kv">
          <span>数据</span>
          <b>本机演示</b>
        </div>
      </div>
    </>
  );
}
