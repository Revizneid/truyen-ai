"use client";

import { useState } from "react";
import { Feather, Plus, Save, Trash2 } from "lucide-react";
import { countVietnameseWords } from "@/lib/factory";
import type { StylePack } from "@/types/novel";

export function StudioStylePackCard({
  stylePack,
  busy,
  dbConnected,
  onChange,
  onSave,
}: {
  stylePack: StylePack;
  busy: boolean;
  dbConnected: boolean;
  onChange: (next: StylePack) => void;
  onSave: () => void;
}) {
  const [charName, setCharName] = useState("");
  const [charVoice, setCharVoice] = useState("");

  const exemplars = stylePack.exemplars;
  const bannedText = stylePack.bannedPhrases.join("\n");
  const totalExemplarWords = exemplars.reduce(
    (sum, ex) => sum + countVietnameseWords(ex),
    0
  );

  const updateExemplar = (index: number, value: string) => {
    const next = [...exemplars];
    next[index] = value;
    onChange({ ...stylePack, exemplars: next });
  };

  const addExemplar = () => {
    if (exemplars.length >= 3) return;
    onChange({ ...stylePack, exemplars: [...exemplars, ""] });
  };

  const removeExemplar = (index: number) => {
    onChange({
      ...stylePack,
      exemplars: exemplars.filter((_, i) => i !== index),
    });
  };

  const addCharacterVoice = () => {
    if (!charName.trim() || !charVoice.trim()) return;
    onChange({
      ...stylePack,
      characterVoices: [
        ...stylePack.characterVoices,
        { character: charName.trim(), voice: charVoice.trim() },
      ],
    });
    setCharName("");
    setCharVoice("");
  };

  return (
    <section className="space-y-4 rounded-lg border border-hairline bg-elevated/60 p-4 sm:p-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
        <div className="flex items-center gap-2">
          <Feather className="h-4 w-4 text-ink" />
          <h2 className="font-serif text-base font-semibold text-ink">
            Style Pack (Đoạn mẫu chuẩn, Giọng nhân vật &amp; Từ cấm)
          </h2>
        </div>
        <button
          type="button"
          disabled={busy || !dbConnected}
          onClick={onSave}
          className="inline-flex items-center gap-1 rounded bg-accent px-3 py-1.5 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
        >
          <Save className="h-3.5 w-3.5" />
          <span>Lưu Style Pack</span>
        </button>
      </div>

      {/* Exemplars */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-ink">
            Đoạn văn mẫu chuẩn nhịp điệu ({exemplars.length}/3 • {totalExemplarWords} chữ)
          </span>
          {exemplars.length < 3 && (
            <button
              type="button"
              onClick={addExemplar}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-surface cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              <span>Thêm đoạn mẫu</span>
            </button>
          )}
        </div>
        <p className="text-[11px] text-muted">
          Khi có đoạn mẫu (khuyến nghị 400–600 chữ), chế độ Tự động sẽ thay thế 2 chương nguyên văn bằng đoạn mẫu + mạch kết Chương N-1 để tiết kiệm ~3.500–5.000 tokens/chương.
        </p>

        {exemplars.map((ex, idx) => (
          <div key={idx} className="space-y-1 rounded border border-hairline bg-page p-2.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] text-muted">
                Đoạn mẫu #{idx + 1} ({countVietnameseWords(ex)} chữ)
              </span>
              <button
                type="button"
                aria-label={`Xóa đoạn mẫu ${idx + 1}`}
                onClick={() => removeExemplar(idx)}
                className="text-muted hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
            <textarea
              rows={3}
              aria-label={`Nội dung đoạn mẫu ${idx + 1}`}
              value={ex}
              onChange={(e) => updateExemplar(idx, e.target.value)}
              placeholder="Dán 1 đoạn văn hay nhất của truyện để AI bắt nhịp và giọng văn..."
              className="w-full rounded border border-hairline bg-surface p-2 text-ink"
            />
          </div>
        ))}
      </div>

      {/* Banned phrases & Character voices */}
      <div className="grid grid-cols-1 gap-4 border-t border-hairline pt-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="style-pack-banned" className="block font-medium text-ink">
            Sáo ngữ / cụm từ CẤM dùng (mỗi dòng 1 cụm, Prose Linter tự bắt)
          </label>
          <textarea
            id="style-pack-banned"
            rows={4}
            value={bannedText}
            onChange={(e) =>
              onChange({
                ...stylePack,
                bannedPhrases: e.target.value.split(/\r?\n/),
              })
            }
            placeholder="khóe môi khẽ nhếch&#10;một cảm giác khó tả"
            className="w-full rounded border border-hairline bg-page p-2.5 text-ink"
          />
        </div>

        <div className="space-y-2">
          <p className="font-medium text-ink">Khẩu khí / giọng từng nhân vật</p>
          <div className="flex flex-wrap gap-1.5">
            <input
              type="text"
              aria-label="Tên nhân vật cho khẩu khí"
              value={charName}
              onChange={(e) => setCharName(e.target.value)}
              placeholder="Nhân vật"
              className="w-28 rounded border border-hairline bg-page px-2 py-1.5 text-ink"
            />
            <input
              type="text"
              aria-label="Mô tả khẩu khí"
              value={charVoice}
              onChange={(e) => setCharVoice(e.target.value)}
              placeholder="Ngắn gọn, lạnh, hay hỏi vặn..."
              className="min-w-0 flex-1 rounded border border-hairline bg-page px-2 py-1.5 text-ink"
            />
            <button
              type="button"
              onClick={addCharacterVoice}
              className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1.5 font-medium text-ink hover:bg-surface cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              <span>Thêm</span>
            </button>
          </div>
          {stylePack.characterVoices.length > 0 && (
            <ul className="max-h-32 space-y-1 overflow-y-auto">
              {stylePack.characterVoices.map((cv, idx) => (
                <li
                  key={`${cv.character}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded border border-hairline bg-page px-2.5 py-1.5"
                >
                  <span className="text-ink">
                    <strong>{cv.character}:</strong> {cv.voice}
                  </span>
                  <button
                    type="button"
                    aria-label={`Xóa khẩu khí ${cv.character}`}
                    onClick={() =>
                      onChange({
                        ...stylePack,
                        characterVoices: stylePack.characterVoices.filter((_, i) => i !== idx),
                      })
                    }
                    className="text-muted hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

