import { useEffect, useRef } from "react";

/** Refresh after returning from another window; paired browser events share a limit. */
export function useRefetchOnFocus(reload: () => void | Promise<void>): void {
  const latestReload = useRef(reload);
  const lastReloadAt = useRef<number | null>(null);

  useEffect(() => {
    latestReload.current = reload;
  }, [reload]);

  useEffect(() => {
    const refresh = () => {
      const now = Date.now();
      if (lastReloadAt.current !== null && now - lastReloadAt.current < 1_000) return;
      lastReloadAt.current = now;
      void latestReload.current();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);
}
