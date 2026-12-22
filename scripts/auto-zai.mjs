import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import pg from "postgres";
import { chromium } from "playwright-core";
import { randomUUID } from "node:crypto";
import { assertSafeDatabase } from "../src/lib/safe-db.ts";

const DEFAULT_CHAT_URL =
  "https://chat.z.ai/c/838cfb03-6604-4356-afcf-2cb41f9753b9";
const DEFAULT_SLUG = "vox-famiglia";

const ZAI_DOM = {
  assistantCandidates: '[data-message-author-role="assistant"], .chat-assistant, [class*="assistant"]',
  stopButton:
    'button[aria-label*="Stop" i], button[aria-label*="Dừng" i], button[aria-label*="Ngừng" i], button[data-state="loading"], [class*="stop"]',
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
    watch: false,
    apiBase: process.env.FACTORY_API_BASE || "https://mocvan.vercel.app",
    pollSeconds: Number(process.env.ZAI_POLL_SECONDS) || 15,
    maxJobs: 0,
    once: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--slug" && argv[i + 1]) args.slug = argv[++i];
    else if (a === "--chat-url" && argv[i + 1]) args.chatUrl = argv[++i];
    else if (a === "--cdp-url" && argv[i + 1]) args.cdpUrl = argv[++i];
    else if (a === "--count" && argv[i + 1]) args.count = Math.max(1, Number(argv[++i]) || 1);
    else if (a === "--prompt" && argv[i + 1]) args.customPrompt = argv[++i];
    else if (a === "--draft") args.draft = true;
    else if (a === "--dry-run") args.dryRun = true;
    else if (a === "--timeout-ms" && argv[i + 1]) args.timeoutMs = Math.max(30_000, Number(argv[++i]) || 300_000);
    else if (a === "--watch") args.watch = true;
    else if (a === "--api-base" && argv[i + 1]) args.apiBase = argv[++i].replace(/\/$/, "");
    else if (a === "--poll-seconds" && argv[i + 1]) args.pollSeconds = Math.max(2, Number(argv[++i]) || 15);
    else if (a === "--max-jobs" && argv[i + 1]) args.maxJobs = Math.max(0, Number(argv[++i]) || 0);
    else if (a === "--once") args.once = true;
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

function normalizeZaiChapterMarkdown(rawText, expectedNumber) {
  const cleaned = rawText.replace(/\r\n/g, "\n").trim();
  if (!cleaned) return "";

  const lines = cleaned.split("\n");
  const headingRe =
    /^\s*(?:#{1,3}\s*)?(?:chương|chuong)\s+(\d+)\s*[:.\-–—]\s*(.+)$/i;

  let headingIdx = -1;
  let parsedNum = expectedNumber;
  let parsedTitle = "";

  const scanLimit = Math.min(lines.length, 40);
  for (let i = 0; i < scanLimit; i++) {
    const m = lines[i].trim().match(headingRe);
    if (!m) continue;
    const n = Number(m[1]);
    if (n === expectedNumber || headingIdx === -1) {
      headingIdx = i;
      parsedNum = Number.isFinite(n) && n > 0 ? n : expectedNumber;
      parsedTitle = m[2].trim();
      if (n === expectedNumber) break;
    }
  }

  const sliced = headingIdx >= 0 ? lines.slice(headingIdx) : lines;
  if (headingIdx >= 0 && parsedTitle) {
    sliced[0] = `# Chương ${parsedNum}: ${parsedTitle}`;
  }

  // Strip trailing Z.ai Generated files widget text if present.
  while (sliced.length > 0) {
    const tail = sliced[sliced.length - 1].trim();
    if (
      !tail ||
      /^(Generated files|Save to Cloud|·\s*md|\d+)$/.test(tail) &&
        sliced.slice(-5).some((l) => l.trim() === "Generated files")
    ) {
      sliced.pop();
    } else {
      break;
    }
  }

  return sliced.join("\n").trim();
}

function parseZaiSummaryOutput(rawText) {
  const trimmed = rawText.trim();
  if (!trimmed) return { summary: "", keyEvents: "", characterStates: "" };
  try {
    const fence = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    const candidate = fence ? fence[1].trim() : trimmed;
    const first = candidate.indexOf("{");
    const last = candidate.lastIndexOf("}");
    const jsonSlice = first >= 0 && last > first ? candidate.slice(first, last + 1) : candidate;
    const parsed = JSON.parse(jsonSlice);
    if (parsed && typeof parsed === "object" && typeof parsed.summary === "string") {
      return {
        summary: parsed.summary.trim(),
        keyEvents: typeof parsed.keyEvents === "string" ? parsed.keyEvents.trim() : "",
        characterStates: typeof parsed.characterStates === "string" ? parsed.characterStates.trim() : "",
      };
    }
  } catch {
    // Fallback to plain-text summary
  }
  return { summary: trimmed, keyEvents: "", characterStates: "" };
}

function parseChapterOutput(rawText, fallbackNumber, isPublished) {
  const cleaned = normalizeZaiChapterMarkdown(rawText, fallbackNumber);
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
  return page.evaluate((assistantCandidates) => {
    const extractProse = (node) => {
      if (!node) return "";
      const container =
        node.querySelector("#response-content-container > .markdown-prose") ||
        node.querySelector(".markdown-prose") ||
        node;
      if (container.children.length > 0) {
        const parts = [];
        for (const child of Array.from(container.children)) {
          if (child.matches(".toolCallTrace, .not-prose, button")) continue;
          const text = (child.innerText || child.textContent || "").trim();
          if (text) parts.push(text);
        }
        if (parts.length > 0) return parts.join("\n\n");
      }
      return (container.innerText || container.textContent || "").trim();
    };

    const explicit = Array.from(document.querySelectorAll('[data-message-author-role="assistant"]'))
      .map(extractProse)
      .filter((text) => text.length > 0);
    if (explicit.length > 0) return explicit[explicit.length - 1];

    const chatAssistants = Array.from(document.querySelectorAll(".chat-assistant"));
    if (chatAssistants.length > 0) {
      const lastNode = chatAssistants[chatAssistants.length - 1];
      const extracted = extractProse(lastNode);
      if (extracted) return extracted;
      return (lastNode.innerText || lastNode.textContent || "").trim();
    }

    const candidates = Array.from(document.querySelectorAll(assistantCandidates));
    const texts = candidates
      .map((node) => (node.innerText || node.textContent || "").trim())
      .filter((text) => text.length > 0);
    return texts.length > 0 ? texts[texts.length - 1] : "";
  }, ZAI_DOM.assistantCandidates);
}

async function isZaiGenerating(page) {
  return page.evaluate((stopSelector) => {
    const sendBtn = document.querySelector("#send-message-button");
    if (sendBtn) {
      const aria = (sendBtn.getAttribute("aria-label") || "").trim();
      if (aria && !/^send message$/i.test(aria)) {
        return true;
      }
    }
    const stopNodes = Array.from(document.querySelectorAll(stopSelector));
    return stopNodes.some((node) => node.offsetParent !== null);
  }, ZAI_DOM.stopButton);
}

async function waitForZaiResponse(page, previousText, timeoutMs = 300_000) {
  const start = Date.now();
  let lastText = previousText;
  let stableSince = Date.now();
  let lastProgressLog = 0;

  while (Date.now() - start < timeoutMs) {
    await page.waitForTimeout(1500);
    const currentText = await getLatestAssistantText(page);
    const generating = await isZaiGenerating(page);

    if (ZAI_DOM.loginText.test(currentText)) {
      throw new Error("LOGIN_REQUIRED: Phiên Z.ai đã hết hạn hoặc yêu cầu đăng nhập.");
    }
    if (ZAI_DOM.rateLimitText.test(currentText)) {
      throw new Error("RATE_LIMITED: Z.ai đang giới hạn yêu cầu.");
    }

    if (generating) {
      if (currentText && currentText !== lastText) {
        lastText = currentText;
      }
      stableSince = Date.now();
    } else if (currentText && currentText !== lastText) {
      lastText = currentText;
      stableSince = Date.now();
    } else if (
      currentText &&
      currentText !== previousText &&
      Date.now() - stableSince >= 8000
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

async function workerRequest(apiBase, token, method, pathname, body) {
  const response = await fetch(`${apiBase}${pathname}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const detail = payload?.error ? `: ${payload.error}` : "";
    throw new Error(`Worker API ${response.status}${detail}`);
  }
  return payload;
}

async function sendZaiPrompt(page, prompt) {
  const textbox = page.getByRole("textbox", { name: "Send a Message" });
  await textbox.waitFor({ state: "visible", timeout: 20_000 });
  await textbox.click();
  await textbox.fill(prompt);
  const sendBtn = page.getByRole("button", { name: "Send Message" });
  await sendBtn.waitFor({ state: "visible", timeout: 10_000 });
  await sendBtn.click();
}

function classifyInfraError(error) {
  const message = error instanceof Error ? error.message : String(error);
  if (message.startsWith("LOGIN_REQUIRED")) return ["LOGIN_REQUIRED", message];
  if (message.startsWith("RATE_LIMITED")) return ["RATE_LIMITED", message];
  if (message.startsWith("TIMEOUT")) return ["TIMEOUT", message];
  if (/connect|cdp|chrome|closed|target/i.test(message)) return ["CDP_UNAVAILABLE", message];
  if (/truncated|cụt|cut off/i.test(message)) return ["TRUNCATED", message];
  if (/empty|rỗng/i.test(message)) return ["EMPTY_RESPONSE", message];
  return ["TIMEOUT", message];
}

async function runWatch(args) {
  if (args.dryRun) {
    console.log("[dry-run] Watch mode: không claim job, không gửi worker request và không nộp kết quả.");
    console.log(`[dry-run] API: ${args.apiBase}; poll=${args.pollSeconds}s; runner=local`);
    return;
  }

  const token = process.env.FACTORY_WORKER_TOKEN?.trim();
  if (!token) throw new Error("FACTORY_WORKER_TOKEN is required for --watch.");

  console.log("Checking Factory API and worker authentication...");
  await workerRequest(
    args.apiBase,
    token,
    "GET",
    `/api/admin/factory?novelSlug=${encodeURIComponent(args.slug)}&limit=1`
  );
  console.log("Factory API authentication and database check passed.");

  const workerId = `local-${randomUUID()}`;
  let activeJob = null;
  let stopping = false;
  let heartbeatTimer = null;
  let processed = 0;

  const releaseActiveJob = async (code = "TIMEOUT", message = "Worker stopped by signal.") => {
    if (!activeJob) return;
    try {
      await workerRequest(
        args.apiBase,
        token,
        "POST",
        `/api/worker/factory/jobs/${activeJob.id}/fail`,
        { workerId, code, message, infra: true }
      );
      console.log(`[worker] Released job ${activeJob.id} back to pending.`);
    } catch (error) {
      console.error("Could not release active job:", error instanceof Error ? error.message : error);
    } finally {
      activeJob = null;
    }
  };

  const stop = () => {
    stopping = true;
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);

  const cdpEndpoint = resolveCdpEndpoint(args.cdpUrl);
  console.log(`Connecting to Chrome at: ${cdpEndpoint}`);
  const browser = await chromium.connectOverCDP(cdpEndpoint);

  try {
    const context = browser.contexts()[0];
    if (!context) throw new Error("CDP_UNAVAILABLE: No open Chrome browser context found.");

    let page = context.pages().find((p) => p.url().startsWith(args.chatUrl));
    if (!page) page = await context.newPage();
    if (!page.url().startsWith(args.chatUrl)) {
      console.log(`Opening ${args.chatUrl}...`);
      await page.goto(args.chatUrl, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2000);
    }
    if (page.url().includes("/auth")) {
      throw new Error("LOGIN_REQUIRED: Z.ai chuyển hướng tới trang đăng nhập.");
    }

    while (!stopping && (args.maxJobs === 0 || processed < args.maxJobs)) {
      const claim = await workerRequest(
        args.apiBase,
        token,
        "POST",
        "/api/worker/factory/claim",
        { workerId, runner: "local" }
      );

      if (!claim?.job) {
        if (args.once) {
          console.log("[worker] No claimable job right now.");
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, args.pollSeconds * 1000));
        continue;
      }

      activeJob = claim.job;
      console.log(`[worker] Claimed Chương ${activeJob.targetChapter} (job ${activeJob.id}).`);

      heartbeatTimer = setInterval(async () => {
        if (!activeJob) return;
        try {
          await workerRequest(args.apiBase, token, "POST", `/api/worker/factory/jobs/${activeJob.id}/heartbeat`, { workerId });
        } catch (error) {
          console.error("Heartbeat failed:", error instanceof Error ? error.message : error);
        }
      }, 60_000);

      try {
        const beforeText = await getLatestAssistantText(page);
        await sendZaiPrompt(page, activeJob.promptUsed);
        console.log("Waiting for Z.ai chapter response...");
        const rawChapterText = await waitForZaiResponse(page, beforeText, args.timeoutMs);
        const chapterText = normalizeZaiChapterMarkdown(rawChapterText, activeJob.targetChapter);

        const summaryBefore = await getLatestAssistantText(page);
        await sendZaiPrompt(
          page,
          `Hãy trích xuất trí nhớ chương vừa viết và trả về DUY NHẤT JSON hợp lệ (không thêm lời chào hay giải thích): {"summary":"Tóm tắt 160-240 ký tự tiếng Việt","keyEvents":"2-4 sự kiện/manh mối chính","characterStates":"Trạng thái/vị trí/lời hứa nhân vật cuối chương"}.`
        );
        console.log("Waiting for Z.ai summary response...");
        const rawSummary = await waitForZaiResponse(page, summaryBefore, args.timeoutMs);
        const structuredSummary = parseZaiSummaryOutput(rawSummary);

        const submit = await workerRequest(
          args.apiBase,
          token,
          "POST",
          `/api/worker/factory/jobs/${activeJob.id}/submit`,
          {
            workerId,
            content: chapterText,
            summary: structuredSummary.summary,
            keyEvents: structuredSummary.keyEvents,
            characterStates: structuredSummary.characterStates,
          }
        );
        console.log(`[worker] Submitted job ${activeJob.id}: ${submit.status} (qaScore=${submit.qaScore ?? "n/a"}).`);
        processed += 1;
        activeJob = null;
      } catch (error) {
        const [code, message] = classifyInfraError(error);
        await workerRequest(args.apiBase, token, "POST", `/api/worker/factory/jobs/${activeJob.id}/fail`, {
          workerId,
          code,
          message,
          infra: true,
        });
        console.error(`[worker] Infrastructure failure ${code}: ${message}`);
        processed += 1;
        activeJob = null;
      } finally {
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }

      if (args.once) break;
    }
  } finally {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    await releaseActiveJob();
    // On connectOverCDP, browser.close() only disconnects the CDP client so Node exits cleanly.
    await browser.close().catch(() => {});
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.watch) {
    await runWatch(args);
    return;
  }

  if (!process.env.DATABASE_URL) {
    throw new Error("Missing DATABASE_URL in .env.local or environment.");
  }

  const safeDb = assertSafeDatabase(process.env.DATABASE_URL);
  console.log(`Database host verified: ${safeDb.maskedHostname}`);
  const sql = pg(process.env.DATABASE_URL, { ssl: "require", prepare: false });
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

        let page = context.pages().find((p) => p.url().startsWith(args.chatUrl));
        if (!page) {
          page = await context.newPage();
        }
        if (!page.url().startsWith(args.chatUrl)) {
          console.log(`Opening ${args.chatUrl}...`);
          await page.goto(args.chatUrl, { waitUntil: "domcontentloaded" });
          await page.waitForTimeout(2000);
        }
        if (page.url().includes("/auth")) {
          throw new Error("LOGIN_REQUIRED: Z.ai chuyển hướng tới trang đăng nhập.");
        }

        for (let i = 0; i < args.count; i++) {
          const targetNum = nextChapterNum + i;
          const prompt =
            args.customPrompt ||
            `Hãy viết tiếp Chương ${targetNum} cho truyện "${novel.title}" (nối tiếp ngay sau Chương ${targetNum - 1}, giữ đúng văn phong, nhân vật và mạch truyện). Dòng đầu tiên ghi đúng định dạng: # Chương ${targetNum}: <Tiêu đề chương>, sau đó viết toàn văn chương.`;

          const beforeText = await getLatestAssistantText(page);
          console.log(`\n[${i + 1}/${args.count}] Sending prompt for Chương ${targetNum}...`);
          await sendZaiPrompt(page, prompt);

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

