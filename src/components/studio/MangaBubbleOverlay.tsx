"use client";

import { useRef, useState } from "react";
import type { MangaBubble, MangaBubbleTailDirection } from "@/types/manga";

function renderTailSvg(tail?: MangaBubbleTailDirection) {
  if (!tail || tail === "none") return null;

  const baseClass = "pointer-events-none absolute h-3.5 w-3.5 fill-white stroke-zinc-900 stroke-[2]";
  switch (tail) {
    case "bottom-left":
      return (
        <svg viewBox="0 0 16 16" className={`${baseClass} -bottom-2.5 left-4`}>
          <path d="M2 0 L12 0 L4 14 Z" />
        </svg>
      );
    case "bottom-right":
      return (
        <svg viewBox="0 0 16 16" className={`${baseClass} -bottom-2.5 right-4`}>
          <path d="M4 0 L14 0 L12 14 Z" />
        </svg>
      );
    case "top-left":
      return (
        <svg viewBox="0 0 16 16" className={`${baseClass} -top-2.5 left-4`}>
          <path d="M4 2 L2 16 L12 16 Z" />
        </svg>
      );
    case "top-right":
      return (
        <svg viewBox="0 0 16 16" className={`${baseClass} -top-2.5 right-4`}>
          <path d="M12 2 L4 16 L14 16 Z" />
        </svg>
      );
    case "left":
      return (
        <svg viewBox="0 0 16 16" className={`${baseClass} -left-2.5 top-1/2 -translate-y-1/2`}>
          <path d="M2 8 L16 2 L16 14 Z" />
        </svg>
      );
    case "right":
      return (
        <svg viewBox="0 0 16 16" className={`${baseClass} -right-2.5 top-1/2 -translate-y-1/2`}>
          <path d="M14 8 L0 2 L0 14 Z" />
        </svg>
      );
    default:
      return null;
  }
}

export function MangaBubbleOverlay({
  imageUrl,
  aspectRatio,
  bubbles,
  editable = false,
  selectedBubbleId,
  onSelectBubble,
  onChangeBubbles,
}: {
  imageUrl?: string;
  aspectRatio?: string;
  bubbles: MangaBubble[];
  editable?: boolean;
  selectedBubbleId?: string | null;
  onSelectBubble?: (id: string) => void;
  onChangeBubbles?: (next: MangaBubble[]) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    origX: number;
    origY: number;
    rectW: number;
    rectH: number;
  } | null>(null);

  const cssAspectRatio = (aspectRatio || "3:4").replace(":", " / ");

  function handlePointerDown(
    e: React.PointerEvent<HTMLDivElement>,
    bubble: MangaBubble
  ) {
    if (!editable) return;
    e.stopPropagation();
    onSelectBubble?.(bubble.id);

    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingId(bubble.id);
    dragStartRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      origX: bubble.x,
      origY: bubble.y,
      rectW: rect.width,
      rectH: rect.height,
    };
  }

  function handlePointerMove(
    e: React.PointerEvent<HTMLDivElement>,
    bubble: MangaBubble
  ) {
    if (!editable || draggingId !== bubble.id || !dragStartRef.current) return;
    const { pointerX, pointerY, origX, origY, rectW, rectH } =
      dragStartRef.current;

    const dxPct = ((e.clientX - pointerX) / rectW) * 100;
    const dyPct = ((e.clientY - pointerY) / rectH) * 100;

    const nextX = Math.max(0, Math.min(100 - bubble.w, Math.round(origX + dxPct)));
    const nextY = Math.max(0, Math.min(100 - bubble.h, Math.round(origY + dyPct)));

    onChangeBubbles?.(
      bubbles.map((b) =>
        b.id === bubble.id ? { ...b, x: nextX, y: nextY } : b
      )
    );
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (draggingId) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if not captured
      }
    }
    setDraggingId(null);
    dragStartRef.current = null;
  }

  return (
    <div
      ref={containerRef}
      style={{ aspectRatio: cssAspectRatio }}
      className="relative w-full overflow-hidden rounded border-2 border-zinc-900 bg-zinc-100 select-none dark:border-zinc-700 dark:bg-zinc-900"
    >
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageUrl}
          alt="Manga panel artwork"
          draggable={false}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center p-4 text-center text-xs text-zinc-500">
          Chưa sinh ảnh cho khung này
        </div>
      )}

      {/* SVG/HTML Speech Bubbles Layer */}
      {bubbles.map((bubble) => {
        const isSelected = editable && selectedBubbleId === bubble.id;
        const fontSize = bubble.fontSize || 12;

        if (bubble.type === "sfx") {
          return (
            <div
              key={bubble.id}
              onPointerDown={(e) => handlePointerDown(e, bubble)}
              onPointerMove={(e) => handlePointerMove(e, bubble)}
              onPointerUp={handlePointerUp}
              style={{
                left: `${bubble.x}%`,
                top: `${bubble.y}%`,
                width: `${bubble.w}%`,
                minHeight: `${bubble.h}%`,
                fontSize: `${Math.max(14, fontSize + 4)}px`,
                textShadow:
                  "-1.5px -1.5px 0 #fff, 1.5px -1.5px 0 #fff, -1.5px 1.5px 0 #fff, 1.5px 1.5px 0 #fff",
              }}
              className={`absolute flex -rotate-6 items-center justify-center text-center font-black uppercase tracking-wider text-zinc-950 ${
                editable ? "cursor-move" : "pointer-events-none"
              } ${isSelected ? "ring-2 ring-amber-500 ring-offset-1" : ""}`}
            >
              {bubble.text}
            </div>
          );
        }

        const containerStyle =
          bubble.type === "narration"
            ? "rounded-none border-2 border-zinc-900 bg-zinc-50/95 shadow-sm"
            : bubble.type === "thought"
              ? "rounded-3xl border-2 border-dashed border-zinc-800 bg-white/95 shadow-sm"
              : "rounded-[42%] border-2 border-zinc-900 bg-white/95 shadow-sm";

        return (
          <div
            key={bubble.id}
            onPointerDown={(e) => handlePointerDown(e, bubble)}
            onPointerMove={(e) => handlePointerMove(e, bubble)}
            onPointerUp={handlePointerUp}
            style={{
              left: `${bubble.x}%`,
              top: `${bubble.y}%`,
              width: `${bubble.w}%`,
              minHeight: `${bubble.h}%`,
              fontSize: `${fontSize}px`,
            }}
            className={`absolute flex items-center justify-center px-2.5 py-1.5 text-center leading-snug font-medium text-zinc-950 ${containerStyle} ${
              editable ? "cursor-move" : "pointer-events-none"
            } ${isSelected ? "ring-2 ring-amber-500 ring-offset-1" : ""}`}
          >
            <span className="break-words">{bubble.text}</span>
            {bubble.type === "speech" && renderTailSvg(bubble.tailDirection)}
          </div>
        );
      })}
    </div>
  );
}

