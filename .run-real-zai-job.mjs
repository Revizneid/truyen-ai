import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

const apiBase = process.env.FACTORY_API_BASE || "https://mocvan.vercel.app";
const token = process.env.FACTORY_WORKER_TOKEN?.trim();
const chatUrl = process.env.ZAI_CHAT_URL || "https://chat.z.ai/c/838cfb03-6604-4356-afcf-2cb41f9753b9";
if (!token) throw new Error("FACTORY_WORKER_TOKEN is required");

async function request(method, pathname, body) {
  const res = await fetch(`${apiBase}${pathname}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Worker API ${res.status}: ${payload?.error || "unknown"}`);
  return payload;
}

async function assistantText(page) {
  return page.evaluate(() => {
    const explicit = Array.from(document.querySelectorAll('[data-message-author-role="assistant"]'))
      .map((node) => (node.innerText || node.textContent || "").trim())
      .filter(Boolean);
    if (explicit.length) return explicit[explicit.length - 1];
    const candidates = Array.from(document.querySelectorAll('.markdown-prose, [class*="assistant"], [class*="message-content"]'))
      .map((node) => (node.innerText || node.textContent || "").trim())
      .filter(Boolean);
    return candidates.length ? candidates[candidates.length - 1] : "";
  });
}

async function waitResponse(page, previous, timeoutMs = 300000) {
  const start = Date.now();
  let last = previous;
  let stableSince = Date.now();
  let progressLog = 0;
  while (Date.now() - start < timeoutMs) {
    await page.waitForTimeout(1500);
    const current = await assistantText(page);
    if (/đăng nhập|login required|session expired|phiên đăng nhập/i.test(current)) throw new Error("LOGIN_REQUIRED");
    if (current && current !== last) {
      last = current;
      stableSince = Date.now();
    } else if (current && current !== previous && Date.now() - stableSince >= 8000) {
      return current;
    }
    const elapsed = Date.now() - start;
    if (elapsed - progressLog >= 30000) {
      console.log(`WAITING_ZAI=${Math.floor(elapsed / 1000)}s`);
      progressLog = elapsed;
    }
  }
  throw new Error("TIMEOUT");
}

async function sendPrompt(page, prompt) {
  const textbox = page.getByRole("textbox", { name: "Send a Message" });
  await textbox.waitFor({ state: "visible", timeout: 20000 });
  await textbox.click();
  await textbox.fill(prompt);
  const send = page.getByRole("button", { name: "Send Message" });
  await send.waitFor({ state: "visible", timeout: 10000 });
  await send.click();
}

const workerId = `local-persistent-${randomUUID()}`;
const claim = await request("POST", "/api/worker/factory/claim", { workerId, runner: "local" });
if (!claim?.job) throw new Error("NO_PENDING_JOB");
console.log(`CLAIMED_JOB=${claim.job.id}`);
console.log(`TARGET_CHAPTER=${claim.job.targetChapter}`);

const context = await chromium.launchPersistentContext("C:\\Temp\\mocvan-zai-active", {
  channel: "chrome",
  headless: false,
  args: ["--disable-blink-features=AutomationControlled", "--remote-debugging-port=9222"],
});

try {
  let page = context.pages().find((p) => p.url().includes("chat.z.ai")) || context.pages()[0];
  if (!page) page = await context.newPage();
  console.log("OPENING_ZAI");
  await page.goto(chatUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(5000);
  console.log(`ZAI_URL=${page.url()}`);
  if (page.url().includes("/auth")) throw new Error("LOGIN_REQUIRED");

  const beforeChapter = await assistantText(page);
  await sendPrompt(page, claim.job.promptUsed);
  console.log("WAITING_CHAPTER");
  const chapterText = await waitResponse(page, beforeChapter);

  const beforeSummary = await assistantText(page);
  await sendPrompt(page, "Hãy tóm tắt chương vừa viết trong 150–250 chữ tiếng Việt. Chỉ trả về phần tóm tắt, không thêm lời chào hoặc giải thích.");
  console.log("WAITING_SUMMARY");
  const summary = await waitResponse(page, beforeSummary);

  const submit = await request("POST", `/api/worker/factory/jobs/${claim.job.id}/submit`, { workerId, content: chapterText, summary });
  console.log(`SUBMIT_STATUS=${submit.status}`);
  console.log(`QA_SCORE=${submit.qaScore}`);
} finally {
  await context.close().catch(() => {});
}
