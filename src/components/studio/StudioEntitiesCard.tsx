"use client";

import { useState } from "react";
import { Plus, Save, Trash2, Users, Wand2 } from "lucide-react";
import type { PronounRule, StructuredEntity } from "@/types/novel";

export function StudioEntitiesCard({
  entities,
  pronouns,
  busy,
  dbConnected,
  onChangeEntities,
  onChangePronouns,
  onBootstrapFromText,
  onSave,
}: {
  entities: StructuredEntity[];
  pronouns: PronounRule[];
  busy: boolean;
  dbConnected: boolean;
  onChangeEntities: (next: StructuredEntity[]) => void;
  onChangePronouns: (next: PronounRule[]) => void;
  onBootstrapFromText: () => void;
  onSave: () => void;
}) {
  const [name, setName] = useState("");
  const [aliases, setAliases] = useState("");
  const [role, setRole] = useState("");
  const [voiceNote, setVoiceNote] = useState("");
  const [currentState, setCurrentState] = useState("");

  const [pFrom, setPFrom] = useState("");
  const [pTo, setPTo] = useState("");
  const [pCallAs, setPCallAs] = useState("");
  const [pSelfAs, setPSelfAs] = useState("");
  const [pContext, setPContext] = useState("");

  const handleAddEntity = () => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const id = `ent-${Date.now().toString(36)}`;
    onChangeEntities([
      ...entities,
      {
        id,
        name: cleanName,
        aliases: aliases
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        role: role.trim() || undefined,
        voiceNote: voiceNote.trim() || undefined,
        currentState: currentState.trim() || undefined,
        status: "active",
      },
    ]);
    setName("");
    setAliases("");
    setRole("");
    setVoiceNote("");
    setCurrentState("");
  };

  const handleAddPronoun = () => {
    if (!pFrom.trim() || !pTo.trim() || !pCallAs.trim() || !pSelfAs.trim()) return;
    onChangePronouns([
      ...pronouns,
      {
        id: `pro-${Date.now().toString(36)}`,
        from: pFrom.trim(),
        to: pTo.trim(),
        callAs: pCallAs.trim(),
        selfAs: pSelfAs.trim(),
        ...(pContext.trim() ? { context: pContext.trim() } : {}),
      },
    ]);
    setPFrom("");
    setPTo("");
    setPCallAs("");
    setPSelfAs("");
    setPContext("");
  };

  return (
    <section className="space-y-4 rounded-lg border border-hairline bg-elevated/60 p-4 sm:p-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-ink" />
          <h2 className="font-serif text-base font-semibold text-ink">
            Thực thể có cấu trúc ({entities.length}) & Ma trận Xưng hô ({pronouns.length})
          </h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onBootstrapFromText}
            className="inline-flex items-center gap-1 rounded border border-hairline bg-page px-2.5 py-1.5 font-medium text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            <Wand2 className="h-3.5 w-3.5" />
            <span>Tách nhanh từ văn bản cũ (0 token)</span>
          </button>
          <button
            type="button"
            disabled={busy || !dbConnected}
            onClick={onSave}
            className="inline-flex items-center gap-1 rounded bg-accent px-3 py-1.5 font-medium text-accent-contrast hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Lưu cấu trúc</span>
          </button>
        </div>
      </div>

      {/* Entities Block */}
      <div className="space-y-2.5">
        <p className="font-medium text-ink">Danh sách Thực thể / Nhân vật (Context Packer lọc theo Beat Sheet)</p>
        <div className="grid grid-cols-1 gap-2 rounded border border-hairline bg-page p-2.5 sm:grid-cols-6">
          <input
            type="text"
            aria-label="Tên chuẩn nhân vật"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tên chuẩn (vd: Lâm Khải)"
            className="rounded border border-hairline bg-surface px-2.5 py-1.5 text-ink sm:col-span-2"
          />
          <input
            type="text"
            aria-label="Bí danh"
            value={aliases}
            onChange={(e) => setAliases(e.target.value)}
            placeholder="Bí danh, cách phẩy"
            className="rounded border border-hairline bg-surface px-2.5 py-1.5 text-ink"
          />
          <input
            type="text"
            aria-label="Vai trò"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="Vai trò"
            className="rounded border border-hairline bg-surface px-2.5 py-1.5 text-ink"
          />
          <input
            type="text"
            aria-label="Trạng thái hiện tại"
            value={currentState}
            onChange={(e) => setCurrentState(e.target.value)}
            placeholder="Trạng thái / vị trí"
            className="rounded border border-hairline bg-surface px-2.5 py-1.5 text-ink"
          />
          <button
            type="button"
            onClick={handleAddEntity}
            className="inline-flex items-center justify-center gap-1 rounded border border-hairline bg-elevated px-2.5 py-1.5 font-medium text-ink hover:bg-surface cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Thêm</span>
          </button>
          <input
            type="text"
            aria-label="Ghi chú khẩu khí nhân vật"
            value={voiceNote}
            onChange={(e) => setVoiceNote(e.target.value)}
            placeholder="Khẩu khí / giọng nói riêng (tùy chọn)..."
            className="rounded border border-hairline bg-surface px-2.5 py-1.5 text-ink sm:col-span-6"
          />
        </div>

        {entities.length === 0 ? (
          <p className="text-[11px] text-muted">
            Chưa có thực thể cấu trúc. Bấm &quot;Tách nhanh từ văn bản cũ&quot; hoặc thêm thủ công để bật lọc ngữ cảnh thông minh &amp; kiểm tra chính tả tên riêng.
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {entities.map((ent) => (
              <li
                key={ent.id}
                className="flex items-start justify-between gap-2 rounded border border-hairline bg-page p-2.5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-ink">{ent.name}</span>
                    {ent.role && (
                      <span className="rounded border border-hairline bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                        {ent.role}
                      </span>
                    )}
                    <select
                      aria-label={`Trạng thái ${ent.name}`}
                      value={ent.status ?? "active"}
                      onChange={(e) =>
                        onChangeEntities(
                          entities.map((item) =>
                            item.id === ent.id
                              ? {
                                  ...item,
                                  status: e.target.value as StructuredEntity["status"],
                                }
                              : item
                          )
                        )
                      }
                      className="rounded border border-hairline bg-surface px-1.5 py-0.5 text-[10px] text-ink"
                    >
                      <option value="active">Hoạt động</option>
                      <option value="inactive">Tạm vắng</option>
                      <option value="deceased">Đã khuất</option>
                    </select>
                  </div>
                  {ent.aliases && ent.aliases.length > 0 && (
                    <p className="text-[11px] text-muted">
                      Bí danh: {ent.aliases.join(", ")}
                    </p>
                  )}
                  <input
                    type="text"
                    aria-label={`Cập nhật trạng thái ${ent.name}`}
                    value={ent.currentState ?? ""}
                    onChange={(e) =>
                      onChangeEntities(
                        entities.map((item) =>
                          item.id === ent.id
                            ? { ...item, currentState: e.target.value }
                            : item
                        )
                      )
                    }
                    placeholder="Trạng thái / vị trí hiện tại..."
                    className="w-full rounded border border-hairline bg-surface px-2 py-1 text-[11px] text-ink"
                  />
                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                    <input
                      type="text"
                      aria-label={`Mục tiêu ${ent.name}`}
                      value={ent.desire ?? ""}
                      onChange={(e) =>
                        onChangeEntities(
                          entities.map((item) =>
                            item.id === ent.id
                              ? { ...item, desire: e.target.value }
                              : item
                          )
                        )
                      }
                      placeholder="Mục tiêu (Desire)..."
                      className="rounded border border-hairline bg-surface px-2 py-1 text-[11px] text-ink"
                    />
                    <input
                      type="text"
                      aria-label={`Điểm yếu ${ent.name}`}
                      value={ent.flaw ?? ""}
                      onChange={(e) =>
                        onChangeEntities(
                          entities.map((item) =>
                            item.id === ent.id
                              ? { ...item, flaw: e.target.value }
                              : item
                          )
                        )
                      }
                      placeholder="Điểm yếu / Chấp niệm (Flaw)..."
                      className="rounded border border-hairline bg-surface px-2 py-1 text-[11px] text-ink"
                    />
                    <input
                      type="text"
                      aria-label={`Bí mật ${ent.name}`}
                      value={ent.secret ?? ""}
                      onChange={(e) =>
                        onChangeEntities(
                          entities.map((item) =>
                            item.id === ent.id
                              ? { ...item, secret: e.target.value }
                              : item
                          )
                        )
                      }
                      placeholder="Bí mật đang giữ..."
                      className="rounded border border-hairline bg-surface px-2 py-1 text-[11px] text-ink"
                    />
                    <input
                      type="text"
                      aria-label={`Quan hệ ${ent.name}`}
                      value={ent.relationships ?? ""}
                      onChange={(e) =>
                        onChangeEntities(
                          entities.map((item) =>
                            item.id === ent.id
                              ? { ...item, relationships: e.target.value }
                              : item
                          )
                        )
                      }
                      placeholder="Quan hệ / Xung đột..."
                      className="rounded border border-hairline bg-surface px-2 py-1 text-[11px] text-ink"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Xóa thực thể ${ent.name}`}
                  onClick={() =>
                    onChangeEntities(entities.filter((item) => item.id !== ent.id))
                  }
                  className="rounded border border-hairline p-1 text-muted hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Pronoun Matrix Block */}
      <div className="space-y-2.5 border-t border-hairline pt-4">
        <p className="font-medium text-ink">Ma trận Xưng hô cố định</p>
        <div className="grid grid-cols-2 gap-2 rounded border border-hairline bg-page p-2.5 sm:grid-cols-6">
          <input
            type="text"
            aria-label="Người nói"
            value={pFrom}
            onChange={(e) => setPFrom(e.target.value)}
            placeholder="Từ (vd: Lâm Khải)"
            className="rounded border border-hairline bg-surface px-2 py-1.5 text-ink"
          />
          <input
            type="text"
            aria-label="Người nghe"
            value={pTo}
            onChange={(e) => setPTo(e.target.value)}
            placeholder="Tới (vd: Cô Sáu)"
            className="rounded border border-hairline bg-surface px-2 py-1.5 text-ink"
          />
          <input
            type="text"
            aria-label="Cách gọi đối phương"
            value={pCallAs}
            onChange={(e) => setPCallAs(e.target.value)}
            placeholder="Gọi là (cô Sáu)"
            className="rounded border border-hairline bg-surface px-2 py-1.5 text-ink"
          />
          <input
            type="text"
            aria-label="Cách tự xưng"
            value={pSelfAs}
            onChange={(e) => setPSelfAs(e.target.value)}
            placeholder="Tự xưng (cháu/tôi)"
            className="rounded border border-hairline bg-surface px-2 py-1.5 text-ink"
          />
          <input
            type="text"
            aria-label="Ngữ cảnh xưng hô"
            value={pContext}
            onChange={(e) => setPContext(e.target.value)}
            placeholder="Ngữ cảnh (tùy chọn)"
            className="rounded border border-hairline bg-surface px-2 py-1.5 text-ink"
          />
          <button
            type="button"
            onClick={handleAddPronoun}
            className="inline-flex items-center justify-center gap-1 rounded border border-hairline bg-elevated px-2.5 py-1.5 font-medium text-ink hover:bg-surface cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Thêm cặp</span>
          </button>
        </div>

        {pronouns.length > 0 && (
          <ul className="divide-y divide-hairline rounded border border-hairline bg-page">
            {pronouns.map((rule) => (
              <li
                key={rule.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <span className="text-ink">
                  <strong>{rule.from}</strong> → <strong>{rule.to}</strong>: gọi{" "}
                  <code className="rounded bg-surface px-1 text-[11px]">{rule.callAs}</code>, tự xưng{" "}
                  <code className="rounded bg-surface px-1 text-[11px]">{rule.selfAs}</code>
                  {rule.context ? (
                    <span className="text-muted"> ({rule.context})</span>
                  ) : null}
                </span>
                <button
                  type="button"
                  aria-label={`Xóa cặp xưng hô ${rule.from} tới ${rule.to}`}
                  onClick={() =>
                    onChangePronouns(pronouns.filter((item) => item.id !== rule.id))
                  }
                  className="rounded border border-hairline p-1 text-muted hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

