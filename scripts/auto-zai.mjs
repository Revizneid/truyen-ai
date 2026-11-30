import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import pg from "postgres";
import { chromium } from "playwright-core";

const DEFAULT_CHAT_URL =
  "https://chat.z.ai/c/838cfb03-6604-4356-afcf-2cb41f9753b9";
const DEFAULT_SLUG = "vox-famiglia";

const ZAI_DOM = {
  assistantCandidates:
    '[data-message-author-role="assistant"], .markdown-prose, [class*="assistant"]',
  stopButton:
    'button[aria-label*="Stop" i], button[aria-label*="Dừng" i], button[aria-label*="Ngừng" i]',
  loginText: /đăng nhập|login required|session (expired|invalid)|phiên đăng nhập|hết phiên/i,
  rateLimitText:
    /rate limit|too many requests|quota (exceeded|limit)|vượt (quá )?giới hạn|thử lại sau|please try again later/i,
};

function parseArgs(argv) {
  const args = {
    slug: process.env.ZAI_NOVEL_SLUG || DEFAULT_SLUG,
    chatUrl: process.env.ZAI_CHAT_URL || DEFAULT_CHAT_URL,
    cdpUrl: process.env.CHROME_CDP_URL || "",
    count: 1,
    draft: false,
    dryRun: false,
    customPrompt: "",
    timeoutMs: Number(process.env.ZAI_RESPONSE_TIMEOUT_MS) || 300_000,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--slug" && argv[i + 1]) args.slug = argv[++i];
    else if (a === "--chat-url" && argv[i + 1]) args.chatUrl = argv[++i];
    else if (a === "--cdp-url" && argv[i + 1]) args.cdpUrl = argv[++i];
    else if (a === "--count" && argv[i + 1]) args.count = Math.max(1, Number(argv[++i]) || 1);
    else if (a === "--prompt" && argv[i + 1]) args.customPrompt = argv[++i];
    else if (a === "--timeout-ms" && argv[i + 1]) args.timeoutMs = Math.max(30_000, Number(argv[++i]) || 300_000);
    else if (a === "--draft") args.draft = true;
    else if (a === "--dry-run") args.dryRun = true;
  }
  return args;
}

function resolveCdpEndpoint(explicitUrl) {
  if (explicitUrl) return explicitUrl;

  const portFile = path.join(
    os.homedir(),
    "AppData",
    "Local",
    "Google",
    "Chrome",
    "User Data",
    "DevToolsActivePort"
  );
  if (fs.existsSync(portFile)) {
    const [port, wsPath] = fs.readFileSync(portFile, "utf8").trim().split(/\r?\n/);
    if (port && wsPath) {
      return `ws://127.0.0.1:${port.trim()}${wsPath.trim()}`;
    }
    if (port) {
      return `http://127.0.0.1:${port.trim()}`;
    }
  }
  return "http://127.0.0.1:9222";
}

function parseChapterOutput(rawText, fallbackNumber, isPublished) {
  const cleaned = rawText.replace(/\r\n/g, "\n").trim();
  if (!cleaned) return null;

  const lines = cleaned.split("\n");
  const headingRe =
    /^\s*(?:#{1,3}\s*)?(?:chương|chuong|hồi|hoi|chapter)\s+(\d+)\s*(?:[:.\-–—]\s*(.+))?$/i;

  let number = fallbackNumber;
  let title = `Chương ${fallbackNumber}`;
  let bodyStart = 0;

  for (let i = 0; i < Math.min(lines.length, 6); i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const m = line.match(headingRe);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > 0) number = n;
      title = m[2]?.trim() || title;
      bodyStart = i + 1;
      break;
    }
    if (line.startsWith("#")) {
      title = line.replace(/^#+\s*/, "").trim() || title;
      bodyStart = i + 1;
      break;
    }
  }

  const content = lines
    .slice(bodyStart)
    .join("\n")
    .split(/\n\s*\n|\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (content.length === 0) return null;

  return {
    number,
    title,
    content,
    updatedAt: new Date().toISOString().slice(0, 10),
    isPublished,
  };
}

async function getLatestAssistantText(page) {
  return page.evaluate((selector) => {
    const candidates = Array.from(document.querySelectorAll(selector));
    if (candidates.length === 0) return "";
    const last = candidates[candidates.length - 1];
    return (last.innerText || last.textContent || "").trim();
  }, ZAI_DOM.assistantCandidates);
}

async function waitForZaiResponse(page, previousText, timeoutMs = 300_000) {
  const start = Date.now();
  let lastText = previousText;
  let stableSince = Date.now();
  let lastProgressLog = 0;

  while (Date.now() - start < timeoutMs) {
    await page.waitForTimeout(1500);
    const currentText = await getLatestAssistantText(page);
    const stopVisible = await page
      .locator(ZAI_DOM.stopButton)
      .isVisible()
      .catch(() => false);

    if (ZAI_DOM.loginText.test(currentText)) {
      throw new Error("LOGIN_REQUIRED: Phiên Z.ai đã hết hạn hoặc yêu cầu đăng nhập.");
    }
    if (ZAI_DOM.rateLimitText.test(currentText)) {
      throw new Error("RATE_LIMITED: Z.ai đang giới hạn yêu cầu.");
    }

    if (currentText && currentText !== lastText) {
      lastText = currentText;
      stableSince = Date.now();
    } else if (
      currentText &&
      currentText !== previousText &&
      !stopVisible &&
      Date.now() - stableSince >= 4000
    ) {
      return currentText;
    }

    const elapsed = Date.now() - start;
    if (elapsed - lastProgressLog >= 30_000) {
      console.log(`Still waiting for Z.ai (${Math.floor(elapsed / 1000)}s elapsed)...`);
      lastProgressLog = elapsed;
    }
  }

  throw new Error("TIMEOUT: Timed out waiting for Z.ai response to finish streaming.");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!process.env.DATABASE_URL) {
    throw new Error("Missing DATABASE_URL in .env.local or environment.");
  }

  const sql = pg(process.env.DATABASE_URL, { ssl: "require" });
  try {
    await sql.begin(async (tx) => {
      await tx`
        SELECT pg_advisory_xact_lock(hashtextextended(${args.slug}, 0))
      `;

      const [novel] = await tx`
        SELECT slug, title FROM novels WHERE slug = ${args.slug}
      `;
      if (!novel) {
        throw new Error(`Novel with slug "${args.slug}" not found in PostgreSQL.`);
      }

      const [{ max_num }] = await tx`
        SELECT COALESCE(MAX(number), 0)::int AS max_num
        FROM chapters
        WHERE novel_slug = ${args.slug}
      `;

      let nextChapterNum = Number(max_num) + 1;
      const cdpEndpoint = resolveCdpEndpoint(args.cdpUrl);
      console.log(`Connecting to Chrome at: ${cdpEndpoint}`);

      const browser = await chromium.connectOverCDP(cdpEndpoint);
      try {
        const context = browser.contexts()[0];
        if (!context) {
          throw new Error("No open Chrome browser context found.");
        }

        let page =
          context.pages().find((p) => p.url().startsWith(args.chatUrl)) ||
          context.pages()[0];
        if (!page) {
          page = await context.newPage();
        }
        if (!page.url().startsWith(args.chatUrl)) {
          console.log(`Opening ${args.chatUrl}...`);
          await page.goto(args.chatUrl, { waitUntil: "domcontentloaded" });
        }

        const textbox = page.getByRole("textbox", { name: "Send a Message" });
        await textbox.waitFor({ state: "visible", timeout: 20_000 });

        for (let i = 0; i < args.count; i++) {
          const targetNum = nextChapterNum + i;
          const prompt =
            args.customPrompt ||
            `Hãy viết tiếp Chương ${targetNum} cho truyện "${novel.title}" (nối tiếp ngay sau Chương ${targetNum - 1}, giữ đúng văn phong, nhân vật và mạch truyện). Dòng đầu tiên ghi đúng định dạng: # Chương ${targetNum}: <Tiêu đề chương>, sau đó viết toàn văn chương.`;

          const beforeText = await getLatestAssistantText(page);
          console.log(`\n[${i + 1}/${args.count}] Sending prompt for Chương ${targetNum}...`);
          await textbox.click();
          await textbox.fill(prompt);

          const sendBtn = page.getByRole("button", { name: "Send Message" });
          await sendBtn.waitFor({ state: "visible", timeout: 10_000 });
          await sendBtn.click();

          console.log("Waiting for Z.ai to finish generating...");
          const responseText = await waitForZaiResponse(page, beforeText, args.timeoutMs);
          const parsed = parseChapterOutput(responseText, targetNum, !args.draft);

          if (!parsed) {
            throw new Error(`Could not parse generated chapter ${targetNum} from Z.ai response.`);
          }

          console.log(
            `Parsed Chương ${parsed.number}: "${parsed.title}" (${parsed.content.length} paragraphs)`
          );

          if (args.dryRun) {
            console.log("[dry-run] Skipping PostgreSQL insert.");
          } else {
            const inserted = await tx`
              INSERT INTO chapters (novel_slug, number, title, content, updated_at, is_published)
              VALUES (${args.slug}, ${parsed.number}, ${parsed.title}, ${tx.json(parsed.content)}, ${parsed.updatedAt}, ${parsed.isPublished})
              ON CONFLICT (novel_slug, number) DO NOTHING
              RETURNING number
            `;
            if (inserted.length === 0) {
              throw new Error(`Chapter ${parsed.number} for "${args.slug}" already exists; skipped overwrite.`);
            }
            await tx`UPDATE novels SET updated_at = NOW() WHERE slug = ${args.slug}`;
            console.log(
              `Posted Chương ${parsed.number} to "${novel.title}" (${parsed.isPublished ? "Đã xuất bản" : "Nháp"})!`
            );
          }
        }
      } finally {
        // connectOverCDP không mở Chrome mới. Kết nối được ngắt khi process kết thúc.
        // Không gọi browser.close() để tránh đóng Chrome của người dùng.
      }
    });
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error("Auto Z.ai failed:", err.message || err);
  process.exit(1);
});

