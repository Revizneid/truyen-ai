import type { MangaBubble, MangaPanel } from "../types/manga.ts";

/**
 * Pure helper to wrap text into lines fitting maxCharsPerLine for Canvas rendering.
 */
export function wrapVietnameseText(
  text: string,
  maxCharsPerLine = 22
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const limit = Math.max(6, maxCharsPerLine);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= limit) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function computeCanvasDimensions(
  aspectRatio: string,
  targetWidth = 900
): { width: number; height: number } {
  const parts = aspectRatio.split(":").map((n) => Number(n.trim()));
  if (parts.length === 2 && parts[0] > 0 && parts[1] > 0) {
    return {
      width: targetWidth,
      height: Math.round((targetWidth * parts[1]) / parts[0]),
    };
  }
  return { width: targetWidth, height: Math.round((targetWidth * 4) / 3) };
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Không tải được ảnh: ${url}`));
    img.src = url;
  });
}

function drawBubbleOnContext(
  ctx: CanvasRenderingContext2D,
  bubble: MangaBubble,
  canvasW: number,
  canvasH: number
) {
  const x = (bubble.x / 100) * canvasW;
  const y = (bubble.y / 100) * canvasH;
  const w = Math.max(60, (bubble.w / 100) * canvasW);
  const h = Math.max(40, (bubble.h / 100) * canvasH);
  const fontSize = Math.max(14, Math.round(((bubble.fontSize ?? 12) / 12) * (canvasW * 0.022)));

  ctx.save();
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const approxCharsPerLine = Math.max(8, Math.floor((w - 20) / (fontSize * 0.55)));
  const lines = wrapVietnameseText(bubble.text, approxCharsPerLine);
  const lineHeight = fontSize * 1.28;
  const boxH = Math.max(h, lines.length * lineHeight + 20);

  if (bubble.type === "sfx") {
    ctx.translate(x + w / 2, y + boxH / 2);
    ctx.rotate(-0.1);
    ctx.font = `900 ${Math.round(fontSize * 1.4)}px system-ui, -apple-system, sans-serif`;
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#ffffff";
    ctx.fillStyle = "#111111";
    const sfxText = bubble.text.toUpperCase();
    ctx.strokeText(sfxText, 0, 0);
    ctx.fillText(sfxText, 0, 0);
    ctx.restore();
    return;
  }

  ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
  ctx.strokeStyle = "#111111";
  ctx.lineWidth = 3;

  if (bubble.type === "narration") {
    ctx.fillRect(x, y, w, boxH);
    ctx.strokeRect(x, y, w, boxH);
  } else {
    if (bubble.type === "thought") {
      ctx.setLineDash([7, 5]);
    }
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + boxH / 2, w / 2, boxH / 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.fillStyle = "#111111";
  const startY = y + boxH / 2 - ((lines.length - 1) * lineHeight) / 2;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], x + w / 2, startY + i * lineHeight);
  }
  ctx.restore();
}

export async function exportEpisodeAsStitchedPng(params: {
  title: string;
  panels: MangaPanel[];
  gapPx?: number;
  widthPx?: number;
}): Promise<Blob> {
  const widthPx = params.widthPx ?? 900;
  const gapPx = params.gapPx ?? 24;
  const readyPanels = params.panels.filter((p) => Boolean(p.imageUrl));
  if (readyPanels.length === 0) {
    throw new Error("Chưa có khung tranh nào có ảnh để xuất.");
  }

  const loaded = await Promise.all(
    readyPanels.map(async (panel) => {
      const dims = computeCanvasDimensions(panel.aspectRatio, widthPx);
      const img = await loadImageElement(panel.imageUrl);
      return { panel, img, ...dims };
    })
  );

  const totalHeight =
    loaded.reduce((sum, item) => sum + item.height, 0) +
    gapPx * Math.max(0, loaded.length - 1);

  const canvas = document.createElement("canvas");
  canvas.width = widthPx;
  canvas.height = totalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Trình duyệt không hỗ trợ Canvas 2D.");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let offsetY = 0;
  for (const item of loaded) {
    ctx.save();
    ctx.translate(0, offsetY);
    ctx.drawImage(item.img, 0, 0, item.width, item.height);
    ctx.strokeStyle = "#111111";
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, item.width, item.height);

    for (const bubble of item.panel.bubblesJson) {
      if (bubble.text.trim()) {
        drawBubbleOnContext(ctx, bubble, item.width, item.height);
      }
    }
    ctx.restore();
    offsetY += item.height + gapPx;
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error("Không thể tạo file PNG."));
      else resolve(blob);
    }, "image/png");
  });
}

