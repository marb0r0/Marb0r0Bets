import { useEffect, useState } from "react";

/**
 * Tracks browser tab visibility via the Page Visibility API so live polling
 * pauses or slows down cleanly when the tab is hidden.
 */
export function usePageVisibility(): boolean {
  const [isVisible, setIsVisible] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState !== "hidden"
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onChange = () => setIsVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  return isVisible;
}
