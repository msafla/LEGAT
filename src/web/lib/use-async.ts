import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from './i18n';

export type AsyncState<T> = {
  data: T | null;
  error: Error | null;
  loading: boolean;
  reload: () => void;
  setData: (value: T | null) => void;
};

function sameDeps(a: readonly unknown[] | null, b: readonly unknown[]): boolean {
  return a !== null && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
}

/**
 * Small data-fetching hook: runs `fn` on mount and when `deps` change,
 * ignores late responses, and exposes a manual `reload`.
 *
 * A manual reload keeps the current data visible (background refresh), so a
 * save confirmation and the form being edited are not unmounted. Changing the
 * explicit deps still shows the loading state and clears the previous value.
 * Switching language is a background refresh too: guidance, obligations and
 * alerts are written by the server in the requested language.
 */
export function useAsync<T>(fn: () => Promise<T>, deps: readonly unknown[]): AsyncState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);
  const { lang } = useI18n();
  const fnRef = useRef(fn);
  const dataRef = useRef<T | null>(null);
  const depsRef = useRef<readonly unknown[] | null>(null);
  fnRef.current = fn;

  // biome-ignore lint/correctness/useExhaustiveDependencies: deps are the caller's explicit invalidation list, plus the reload nonce and the language
  useEffect(() => {
    let cancelled = false;
    const depsChanged = !sameDeps(depsRef.current, deps);
    depsRef.current = [...deps];
    if (depsChanged) {
      dataRef.current = null;
      setData(null);
    }
    // Never blank a form for a same-deps background refresh.
    setLoading(depsChanged || dataRef.current === null);
    setError(null);
    fnRef
      .current()
      .then((value) => {
        if (cancelled) return;
        dataRef.current = value;
        setData(value);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(cause instanceof Error ? cause : new Error(String(cause)));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [...deps, nonce, lang]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);
  const updateData = useCallback((value: T | null) => {
    dataRef.current = value;
    setData(value);
  }, []);

  return { data, error, loading, reload, setData: updateData };
}

/** Ticking clock aligned on the server clock (frozen in demo mode). */
export function useNow(intervalMs = 30000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Browser confirmation before closing or reloading a page with pending edits. */
export function useLeaveWarning(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active]);
}
