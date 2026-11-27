import type { Box, Line, Order, ReceiveSheetState } from "../types";
import { SHORT_REASONS } from "../data/orders";
import { MinusIcon, PlusIcon } from "./Icons";

interface ReceiveSheetProps {
  order: Order;
  line: Line;
  box: Box;
  sheet: ReceiveSheetState;
  onAdjust: (delta: number) => void;
  onSetAct: (value: number) => void;
  onReason: (reason: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ReceiveSheet({
  order,
  line,
  box,
  sheet,
  onAdjust,
  onSetAct,
  onReason,
  onCancel,
  onConfirm,
}: ReceiveSheetProps) {
  const short = sheet.act < sheet.exp;

  return (
    <div className="overlay" role="presentation">
      <div className="sheet" role="dialog" aria-modal="true" aria-label={`箱 ${box.no}`}>
        <h3>箱 {box.no}</h3>
        <div className="meta">
          {order.no} · {line.dev} · {order.customer}
        </div>
        <div className="card sheet-card">
          <div className="row">
            <span className="meta">应装</span>
            <strong>{sheet.exp} 双</strong>
          </div>
          <div className="row sheet-stepper-row">
            <span className="meta">实收</span>
            <div className="stepper">
              <button type="button" aria-label="减少一双" onClick={() => onAdjust(-1)}>
                <MinusIcon size={16} />
              </button>
              <input
                aria-label="实收双数"
                inputMode="numeric"
                type="number"
                min={0}
                max={sheet.exp}
                value={sheet.act}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  onSetAct(Number.isFinite(value) ? value : 0);
                }}
              />
              <button type="button" aria-label="增加一双" onClick={() => onAdjust(1)}>
                <PlusIcon size={16} />
              </button>
            </div>
          </div>
          {short ? (
            <div className="reasonchips">
              {SHORT_REASONS.map((reason) => (
                <button
                  type="button"
                  key={reason}
                  className={`chip${sheet.reason === reason ? " on" : ""}`}
                  onClick={() => onReason(reason)}
                >
                  {reason}
                </button>
              ))}
            </div>
          ) : (
            <div className="meta small green sheet-full">满箱</div>
          )}
        </div>
        <div className="row sheet-actions">
          <button type="button" className="btn" onClick={onCancel}>
            取消
          </button>
          <button type="button" className="btn primary" onClick={onConfirm}>
            确认已收
          </button>
        </div>
        <div className="meta small muted sheet-note">
          不满的箱在这里改数量、选原因，随这张收货记录带到 PC
        </div>
      </div>
    </div>
  );
}
