import { useCallback, useLayoutEffect, useRef } from "react";

// Scroll the transcript, never the whole page. Keep the newest message visible
// across keyboard/composer resizes unless the reader has scrolled back.
export function useChatScroll(latest: unknown) {
  const viewport = useRef<HTMLDivElement | null>(null);
  const pinned = useRef(true);
  const follow = useCallback(() => {
    pinned.current = true;
    const el = viewport.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);
  const attach = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el) return;
      viewport.current = el;
      const mobile = matchMedia("(width < 48rem)");
      const readPosition = () => {
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
      };
      const observer = new ResizeObserver(() => {
        if (mobile.matches && pinned.current) follow();
      });
      observer.observe(el);
      el.addEventListener("scroll", readPosition, { passive: true });
      follow();
      return () => {
        observer.disconnect();
        el.removeEventListener("scroll", readPosition);
        viewport.current = null;
      };
    },
    [follow],
  );
  useLayoutEffect(() => {
    if (pinned.current || matchMedia("(min-width: 48rem)").matches) follow();
  }, [follow, latest]);
  return { attach, follow };
}
