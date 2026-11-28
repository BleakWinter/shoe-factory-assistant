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
  const refresh = useCallback(async () => {
    if (active.current.listKey !== listKey || active.current.enabled !== enabled) return;
    run.current.controller?.abort();
    const generation = run.current.generation + 1;
    run.current = {
      generation,
      key: listKey,
      enabled,
      busy: false,
      failed: false,
      page: 0,
      total: 0,
      finished: false,
      controller: undefined,
    };
    setState({
      key: listKey,
      items: [],
      page: 0,
      total: 0,
      loading: enabled,
      finished: false,
      error: "",
    });
    if (enabled) await load(1, generation);
  }, [listKey, enabled, load]);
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
    const timer = window.setTimeout(() => void refresh(), debounceMs);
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
    if (!run.current.page) return refresh();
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
