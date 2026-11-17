import { useEffect, useState } from 'react';

/**
 * Delay propagating rapidly changing values (such as number inputs or live
 * color-picker drags) until input pauses for `delayMs`. When `immediateKey`
 * changes (e.g. loading a new file), the latest value is synced immediately.
 */
export function useDebouncedValue<T>(value: T, delayMs: number, immediateKey?: unknown): T {
  const [debounced, setDebounced] = useState(value);
  const [prevKey, setPrevKey] = useState(immediateKey);

  if (prevKey !== immediateKey) {
    setPrevKey(immediateKey);
    setDebounced(value);
  }

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs, immediateKey]);

  return debounced;
}
