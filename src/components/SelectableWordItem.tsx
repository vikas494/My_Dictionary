"use client";

import { useRef } from "react";
import { Check } from "lucide-react";

const LONG_PRESS_MS = 480;
const MOVE_CANCEL_PX = 10;

export function SelectableWordItem({
  selected,
  selectionMode,
  onPress,
  onLongPress,
  className = "",
  ariaLabel,
  children,
}: {
  selected: boolean;
  selectionMode: boolean;
  onPress: () => void;
  onLongPress: () => void;
  className?: string;
  ariaLabel?: string;
  children: React.ReactNode;
}) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const longPressedRef = useRef(false);

  function clearTimer() {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPosRef.current = null;
  }

  function handlePointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    // Only respond to primary mouse button or touch/pen.
    if (e.pointerType === "mouse" && e.button !== 0) return;

    longPressedRef.current = false;
    startPosRef.current = { x: e.clientX, y: e.clientY };

    clearTimer();
    timerRef.current = setTimeout(() => {
      longPressedRef.current = true;
      timerRef.current = null;
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        try {
          navigator.vibrate(20);
        } catch {
          // Ignore devices that block vibrate API
        }
      }
      onLongPress();
    }, LONG_PRESS_MS);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    const start = startPosRef.current;
    if (!start || timerRef.current === null) return;
    const dx = Math.abs(e.clientX - start.x);
    const dy = Math.abs(e.clientY - start.y);
    if (dx > MOVE_CANCEL_PX || dy > MOVE_CANCEL_PX) {
      clearTimer();
    }
  }

  function handleClick(e: React.MouseEvent<HTMLButtonElement>) {
    // Swallow the click immediately after a long press completes.
    if (longPressedRef.current) {
      e.preventDefault();
      e.stopPropagation();
      longPressedRef.current = false;
      return;
    }
    onPress();
  }

  function handleContextMenu(e: React.MouseEvent<HTMLButtonElement>) {
    // Prevent native long-press browser menu from hijacking touch selection.
    if (selectionMode || timerRef.current !== null || longPressedRef.current) {
      e.preventDefault();
    }
  }

  return (
    <button
      type="button"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={clearTimer}
      onPointerCancel={clearTimer}
      onPointerLeave={clearTimer}
      onClick={handleClick}
      onContextMenu={handleContextMenu}
      aria-pressed={selectionMode ? selected : undefined}
      aria-label={ariaLabel}
      className={`relative select-none touch-manipulation ${
        selected
          ? "!border-[var(--accent)] !bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]/40"
          : ""
      } ${className}`}
    >
      {selectionMode ? (
        <span
          aria-hidden="true"
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
            selected
              ? "border-[var(--accent)] bg-[var(--accent)] text-white"
              : "border-[var(--border-strong)] bg-[var(--bg)]"
          }`}
        >
          {selected ? <Check className="h-3 w-3" strokeWidth={2.75} /> : null}
        </span>
      ) : null}
      {children}
    </button>
  );
}
