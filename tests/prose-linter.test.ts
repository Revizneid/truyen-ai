import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extractCanonicalTerms, lintVietnameseProse } from "../src/lib/prose-linter.ts";

describe("Vietnamese prose linter (0-token)", () => {
  it("detects repeated 5+ word phrases appearing 3 or more times with diacritics", () => {
    const paragraphs = [
      "## 1",
      "Ánh đèn dầu hắt xuống mặt bàn gỗ cũ kỹ một vệt sáng mờ nhạt.",
      "Tuệ Minh lật giở trang sổ da, ánh đèn dầu hắt xuống mặt bàn gỗ tạo thành bóng dài.",
      "Ngoài hiên gió vẫn rít từng cơn lạnh lẽo và nặng nề.",
      "Cuối cùng, ánh đèn dầu hắt xuống mặt bàn gỗ cũng tắt lịm theo tiếng thở dài.",
    ];

    const issues = lintVietnameseProse({
      paragraphs,
      config: { disabledRules: ["repeated-opening", "glossary-mismatch", "ai-cliche"] },
    });

    assert.equal(issues.length >= 1, true);
    assert.equal(issues[0].ruleId, "repeated-phrase");
    assert.equal(issues[0].severity, "warning");
    assert.equal(issues[0].paragraphIndex, 1);
  });

  it("flags repeated paragraph openings (adjacent and high-frequency)", () => {
    const paragraphs = [
      "Hắn bước vào căn phòng tối đen như mực.",
      "Hắn bước chậm về phía chiếc bàn đá.",
      "Cô gái khẽ ngẩng đầu nhìn lên.",
      "Hắn bước lại gần cửa sổ phủ bụi.",
      "Hắn bước qua ngưỡng cửa gỗ mục.",
    ];

    const issues = lintVietnameseProse({
      paragraphs,
      config: { disabledRules: ["repeated-phrase", "glossary-mismatch", "ai-cliche"] },
    });

    assert.equal(
      issues.some((i) => i.ruleId === "repeated-opening" && i.paragraphIndex === 1),
      true
    );
    assert.equal(
      issues.some(
        (i) =>
          i.ruleId === "repeated-opening" &&
          i.severity === "warning" &&
          i.paragraphIndex === 4
      ),
      true
    );
  });

  it("detects canonical glossary and character name casing/diacritic drift", () => {
    const loreGlossary = [
      "- Huyền Vũ Các: mật các lưu giữ hồ sơ gia tộc",
      "- Ngọc Lan Đạo Quán: di tích cổ phía bắc",
    ].join("\n");
    const characters = "- Tuệ Minh: nữ điều tra viên\n- Lục Triết: học giả cổ ngữ";

    const terms = extractCanonicalTerms({ loreGlossary, characters });
    assert.ok(terms.includes("Huyền Vũ Các"));
    assert.ok(terms.includes("Tuệ Minh"));

    const paragraphs = [
      "Sáng hôm sau, tuệ minh tìm đến cổng Huyền vũ các cùng Tue Minh bản chép tay.",
      "Trong hồ sơ có nhắc rõ tới Ngọc Lan Đạo Quán và Lục Triết.",
    ];

    const issues = lintVietnameseProse({
      paragraphs,
      loreGlossary,
      characters,
      config: { disabledRules: ["repeated-phrase", "repeated-opening", "ai-cliche"] },
    });

    assert.equal(
      issues.some(
        (i) =>
          i.ruleId === "glossary-mismatch" &&
          i.paragraphIndex === 0 &&
          i.message.includes("Tuệ Minh")
      ),
      true
    );
    assert.equal(
      issues.some(
        (i) =>
          i.ruleId === "glossary-mismatch" &&
          i.paragraphIndex === 0 &&
          i.message.includes("Huyền Vũ Các")
      ),
      true
    );
    // Paragraph 1 has exact canonical forms so it should not be flagged
    assert.equal(
      issues.some((i) => i.paragraphIndex === 1),
      false
    );
  });

  it("flags default and per-novel custom AI cliches and respects disabledRules", () => {
    const paragraphs = [
      "Trong lòng dâng lên một cảm giác khó tả khi cánh cửa bật mở.",
      "Hắn khẽ cười nhạt, bóng tối nuốt chửng hành lang.",
    ];

    const issues = lintVietnameseProse({
      paragraphs,
      config: {
        customCliches: ["bóng tối nuốt chửng"],
        disabledRules: ["repeated-phrase", "repeated-opening", "glossary-mismatch"],
      },
    });

    assert.equal(issues.some((i) => i.ruleId === "ai-cliche" && i.severity === "info"), true);
    assert.equal(
      issues.some(
        (i) =>
          i.ruleId === "ai-cliche" &&
          i.severity === "warning" &&
          i.paragraphIndex === 1
      ),
      true
    );

    const muted = lintVietnameseProse({
      paragraphs,
      config: {
        customCliches: ["bóng tối nuốt chửng"],
        disabledRules: ["ai-cliche", "repeated-phrase", "repeated-opening", "glossary-mismatch"],
      },
    });
    assert.deepEqual(muted, []);
  });

  it("reads canonical terms from structuredEntities and bannedPhrases from stylePack", () => {
    const issues = lintVietnameseProse({
      paragraphs: [
        "Tue Minh khẽ gật đầu giữa biển người với nụ cười nửa miệng quen thuộc.",
      ],
      structuredEntities: [
        { id: "tue-minh", name: "Tuệ Minh", status: "active" },
      ],
      stylePack: {
        exemplars: [],
        bannedPhrases: ["nụ cười nửa miệng"],
        characterVoices: [],
      },
      config: { disabledRules: ["repeated-phrase", "repeated-opening"] },
    });

    assert.equal(issues.some((i) => i.ruleId === "glossary-mismatch"), true);
    assert.equal(issues.some((i) => i.ruleId === "ai-cliche" && i.severity === "warning"), true);
  });

  it("flags foreign/modern loanwords outside Glossary without false positives on Vietnamese words", () => {
    const issues = lintVietnameseProse({
      paragraphs: [
        "Anh bước ra khỏi phòng trong đêm khuya, không nói một lời nào.",
        "Hắn bật mode chill rồi check lại skill mới nhận.",
      ],
      loreGlossary: "- Skill Tree: bảng kỹ năng giữ nguyên",
      config: { disabledRules: ["repeated-phrase", "repeated-opening", "glossary-mismatch", "ai-cliche"] },
    });

    assert.equal(issues.some((i) => i.paragraphIndex === 0), false);
    const foreignIssue = issues.find((i) => i.ruleId === "foreign-or-modern" && i.paragraphIndex === 1);
    assert.ok(foreignIssue);
    assert.equal(foreignIssue.message.includes("chill"), true);
    assert.equal(foreignIssue.message.includes("skill"), false);
  });

  it("flags overly long sentences with repeated 'rồi' / 'và' connectors", () => {
    const issues = lintVietnameseProse({
      paragraphs: [
        "Hắn bước vào sân rồi nhìn quanh một lượt rồi rút thanh kiếm sắt ra và khẽ gật đầu với người đứng cạnh và tiến thẳng lên bậc đá trước điện.",
        "Gió thổi nhẹ. Trăng lên đỉnh núi.",
      ],
      config: { disabledRules: ["repeated-phrase", "repeated-opening", "glossary-mismatch", "ai-cliche", "foreign-or-modern"] },
    });

    assert.equal(issues.some((i) => i.ruleId === "long-connector-sentence" && i.paragraphIndex === 0), true);
    assert.equal(issues.some((i) => i.paragraphIndex === 1), false);
  });
});

