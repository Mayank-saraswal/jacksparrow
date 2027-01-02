"use client";

import { useRef } from "react";

// Radix can restore focus through Dialog.Trigger. Controlled panels like the
// calendar editor and dock can instead open from several ordinary buttons.
export function useDialogOpener() {
  const opener = useRef<HTMLButtonElement | null>(null);
  return {
    onOpenAutoFocus() {
      const active = document.activeElement;
      opener.current = active instanceof HTMLButtonElement ? active : null;
    },
    onCloseAutoFocus(event: Event) {
      const button = opener.current;
      opener.current = null;
      if (
        button?.isConnected &&
        !button.disabled &&
        document.activeElement === document.body
      ) {
        button.focus({ preventScroll: true });
        if (document.activeElement === button) event.preventDefault();
      }
    },
  };
}
