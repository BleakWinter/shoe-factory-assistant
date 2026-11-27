import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { BackIcon } from "./Icons";

interface PhoneShellProps {
  title: string;
  backLabel?: string;
  onBack?: () => void;
  right?: ReactNode;
  footer?: ReactNode;
  overlay?: ReactNode;
  toast?: string;
  scrollKey: string;
  children: ReactNode;
}

export function PhoneShell({
  title,
  backLabel = "返回",
  onBack,
  right,
  footer,
  overlay,
  toast,
  scrollKey,
  children,
}: PhoneShellProps) {
  const contentRef = useRef<HTMLElement>(null);

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [scrollKey]);

  return (
    <div className="phone">
      <header className="appbar">
        {onBack ? (
          <button type="button" className="back" onClick={onBack}>
            <BackIcon size={18} />
            <span>{backLabel}</span>
          </button>
        ) : (
          <span className="back" />
        )}
        <span className="title">{title}</span>
        <span className="right">{right}</span>
      </header>
      <main className="content" ref={contentRef}>
        {children}
      </main>
      {footer}
      {overlay}
      <div className={`toast${toast ? " show" : ""}`} role="status" aria-live="polite">
        {toast}
      </div>
    </div>
  );
}
