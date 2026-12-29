"use client";

import { useEffect, useState } from "react";

export function useUrlParamState(key: string, fallback = "") {
  const [value, setValue] = useState(fallback);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const current = new URLSearchParams(window.location.search).get(key);
    if (current !== null) setValue(current);
    setReady(true);
  }, [key]);

  useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams(window.location.search);
    if (value.trim() === fallback) params.delete(key);
    else params.set(key, value);
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
    );
  }, [fallback, key, ready, value]);

  return [value, setValue] as const;
}
