import { useMemo, useState, type UIEvent } from "react";

/**
 * Lightweight zero-dependency windowing hook for large ledgers and audit tables.
 */
export function useVirtualList<T>(
  items: T[],
  options: { rowHeight: number; viewportHeight: number; overscan?: number }
) {
  const { rowHeight, viewportHeight, overscan = 6 } = options;
  const [scrollTop, setScrollTop] = useState(0);

  const onScroll = (event: UIEvent<HTMLElement>) => {
    setScrollTop(event.currentTarget.scrollTop);
  };

  const windowData = useMemo(() => {
    const totalHeight = items.length * rowHeight;
    const startIndex = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
    const visibleCount = Math.ceil(viewportHeight / rowHeight) + overscan * 2;
    const endIndex = Math.min(items.length, startIndex + visibleCount);
    return {
      totalHeight,
      startIndex,
      endIndex,
      offsetTop: startIndex * rowHeight,
      visibleItems: items.slice(startIndex, endIndex),
    };
  }, [items, rowHeight, viewportHeight, overscan, scrollTop]);

  return { ...windowData, onScroll };
}
