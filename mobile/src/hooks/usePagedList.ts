import { useCallback, useEffect, useRef, useState } from "react";

export interface PageResult<T> {
  records: T[];
  total: number;
}
interface Options<T> {
  listKey: string;
  enabled: boolean;
  fetchPage: (page: number, signal: AbortSignal) => Promise<PageResult<T>>;
  onPage: (items: T[]) => void;
  debounceMs?: number;
}
export function usePagedList<T extends { id: string | number }>({
  listKey,
  enabled,
  fetchPage,
  onPage,
  debounceMs = 0,
}: Options<T>) {
  const [state, setState] = useState({
    key: listKey,
    items: [] as T[],
    page: 0,
    total: 0,
    loading: enabled,
    finished: false,
    error: "",
  });
  const active = useRef({ listKey, enabled });
  active.current = { listKey, enabled };
  const run = useRef({
    generation: 0,
    key: listKey,
    enabled,
    busy: false,
    failed: false,
    refreshFailed: false,
    page: 0,
    total: 0,
    finished: false,
    controller: undefined as AbortController | undefined,
  });
  const load = useCallback(
    async (page: number, generation: number) => {
      if (
        run.current.generation !== generation ||
        run.current.busy ||
        !run.current.enabled ||
        !active.current.enabled ||
        run.current.key !== active.current.listKey
      )
        return;
      const controller = new AbortController();
      run.current.controller = controller;
      run.current.busy = true;
      run.current.failed = false;
      run.current.refreshFailed = false;
      setState((current) => ({ ...current, loading: true, error: "" }));
      try {
        const data = await fetchPage(page, controller.signal);
        if (
          run.current.generation !== generation ||
          controller.signal.aborted ||
          !active.current.enabled ||
          run.current.key !== active.current.listKey
        )
          return;
        run.current.page = page;
        run.current.total = data.total;
        const finished = !data.records.length || page * 20 >= data.total;
        run.current.finished = finished;
        onPage(data.records);
        setState((current) => {
          const items = new Map((page === 1 ? [] : current.items).map((item) => [item.id, item]));
          for (const item of data.records) items.set(item.id, item);
          return { ...current, items: [...items.values()], page, total: data.total, finished };
        });
      } catch (error) {
        if (
          run.current.generation !== generation ||
          controller.signal.aborted ||
          !active.current.enabled ||
          run.current.key !== active.current.listKey
        )
          return;
        run.current.failed = true;
        setState((current) => ({
          ...current,
          error: error instanceof Error ? error.message : "加载失败",
        }));
      } finally {
        if (run.current.generation === generation) {
          run.current.busy = false;
          setState((current) => ({ ...current, loading: false }));
        }
      }
    },
    [fetchPage, onPage],
  );
  const refresh = useCallback(
    async (preserve = true) => {
      if (active.current.listKey !== listKey || active.current.enabled !== enabled) return;
      const previous = run.current;
      previous.controller?.abort();
      const keep = preserve && previous.key === listKey && previous.page > 0;
      const generation = previous.generation + 1;
      run.current = {
        generation,
        key: listKey,
        enabled,
        busy: keep,
        failed: false,
        refreshFailed: false,
        page: keep ? previous.page : 0,
        total: keep ? previous.total : 0,
        finished: keep ? previous.finished : false,
        controller: undefined,
      };
      setState((current) =>
        keep
          ? { ...current, loading: enabled, error: "" }
          : {
              key: listKey,
              items: [],
              page: 0,
              total: 0,
              loading: enabled,
              finished: false,
              error: "",
            },
      );
      if (!enabled) return;
      if (!keep) return load(1, generation);
      const controller = new AbortController();
      run.current.controller = controller;
      const isCurrent = () =>
        run.current.generation === generation &&
        !controller.signal.aborted &&
        active.current.enabled &&
        run.current.key === active.current.listKey;
      try {
        const items = new Map<T["id"], T>();
        let page = 0,
          total = 0,
          finished = false;
        // Refresh only already loaded pages, without collapsing the visible list between responses.
        for (let next = 1; next <= previous.page; next++) {
          const data = await fetchPage(next, controller.signal);
          if (!isCurrent()) return;
          for (const item of data.records) items.set(item.id, item);
          page = next;
          total = data.total;
          finished = !data.records.length || page * 20 >= total;
          if (finished) break;
        }
        if (!isCurrent()) return;
        const loaded = [...items.values()];
        onPage(loaded);
        run.current.page = page;
        run.current.total = total;
        run.current.finished = finished;
        setState((current) => ({ ...current, items: loaded, page, total, finished }));
      } catch (error) {
        if (!isCurrent()) return;
        run.current.failed = true;
        run.current.refreshFailed = true;
        setState((current) => ({
          ...current,
          error: error instanceof Error ? error.message : "刷新失败",
        }));
      } finally {
        if (run.current.generation === generation) {
          run.current.busy = false;
          setState((current) => ({ ...current, loading: false }));
        }
      }
    },
    [listKey, enabled, load, fetchPage, onPage],
  );
  useEffect(() => {
    run.current.controller?.abort();
    run.current.generation++;
    run.current.enabled = false;
    setState((current) => ({
      ...current,
      items: enabled ? [] : current.items,
      page: enabled ? 0 : current.page,
      total: enabled ? 0 : current.total,
      loading: enabled,
      error: "",
    }));
    if (!enabled) return;
    const timer = window.setTimeout(() => void refresh(false), debounceMs);
    return () => {
      window.clearTimeout(timer);
      run.current.controller?.abort();
      run.current.generation++;
      run.current.enabled = false;
    };
  }, [enabled, refresh, debounceMs]);
  const loadNext = useCallback(async () => {
    const current = run.current;
    if (
      !enabled ||
      current.key !== listKey ||
      current.busy ||
      current.failed ||
      !current.page ||
      current.finished
    )
      return;
    await load(current.page + 1, current.generation);
  }, [enabled, listKey, load]);
  const retry = useCallback(async () => {
    if (run.current.refreshFailed) return refresh();
    if (!run.current.page) return refresh(false);
    run.current.failed = false;
    await loadNext();
  }, [refresh, loadNext]);
  const current = state.key === listKey;
  return {
    loaded: current && state.page > 0,
    items: current ? state.items : [],
    total: current ? state.total : 0,
    loading: enabled && (!current || state.loading),
    error: current ? state.error : "",
    hasMore: enabled && current && state.page > 0 && !state.finished,
    refresh,
    loadNext,
    retry,
  };
}
