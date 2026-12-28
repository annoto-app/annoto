import { useCallback, useEffect, useState } from 'react';

// Per-type sidebar collapse state, persisted to localStorage so it survives reloads.
// Shape: a map of typeId → true (collapsed). Absent / falsy means expanded (the default).
// Mirrors the useTheme persistence pattern (annoto-* key, try/catch, silent on failure).
const COLLAPSED_KEY = 'annoto-sidebar-collapsed';

type CollapsedMap = Record<string, boolean>;

function readCollapsed(): CollapsedMap {
  try {
    const raw = localStorage.getItem(COLLAPSED_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as CollapsedMap;
    }
  } catch {
    /* ignore storage / parse failures */
  }
  return {};
}

/** `folded`: which ones start folded, until the person opens them. */
export function useCollapsedTypes(folded: (id: string) => boolean = () => false): {
  isExpanded: (id: string) => boolean;
  toggle: (id: string) => void;
} {
  const [collapsed, setCollapsed] = useState<CollapsedMap>(readCollapsed);

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsed));
    } catch {
      /* ignore storage failures */
    }
  }, [collapsed]);

  const isExpanded = useCallback((id: string) => !(collapsed[id] ?? folded(id)), [collapsed, folded]);
  const toggle = useCallback(
    (id: string) => setCollapsed((c) => ({ ...c, [id]: !(c[id] ?? folded(id)) })),
    [folded],
  );

  return { isExpanded, toggle };
}
