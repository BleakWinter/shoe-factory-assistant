import { useEffect, useRef } from "react";
interface Props {
  hasMore: boolean;
  loading: boolean;
  error?: string;
  onLoad: () => void;
  onRetry: () => void;
}
export function InfiniteScroll({ hasMore, loading, error, onLoad, onRetry }: Props) {
  const marker = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = marker.current;
    if (!element || !hasMore || loading || error) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoad();
      },
      { root: element.closest(".content"), rootMargin: "0px 0px 80px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasMore, loading, error, onLoad]);
  return (
    <div
      ref={marker}
      className="infinite-scroll-sentinel"
      style={{ padding: "16px 0", textAlign: "center", minHeight: 24 }}
    >
      {error ? (
        <>
          <div role="alert" className="meta red">
            {error}
          </div>
          <button type="button" className="btn sm" onClick={onRetry}>
            重试
          </button>
        </>
      ) : (
        <span className="meta small muted" role="status">
          {loading ? "正在加载…" : hasMore ? "继续下滑加载" : "已经到底了"}
        </span>
      )}
    </div>
  );
}
