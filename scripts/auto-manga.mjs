#!/usr/bin/env node
/**
 * Local GPU ComfyUI Worker for Mộc Văn Manga Studio.
 *
 * Polls /api/worker/manga/claim using FACTORY_WORKER_TOKEN, runs ComfyUI
 * locally (http://127.0.0.1:8188), and uploads the generated panel artwork
 * back to /api/worker/manga/panels/[panelId]/submit.
 *
 * Usage:
 *   npm.cmd run auto:manga -- --watch
 *   npm.cmd run auto:manga -- --watch --novel=vox-famiglia --comfy=http://127.0.0.1:8188
 */

import fs from "node:fs";

const args = process.argv.slice(2);
const watchMode = args.includes("--watch");
const fastMode = args.includes("--fast");
const noIpAdapter = args.includes("--no-ipadapter");
const ipAdapterWeight = Number(
  args.find((a) => a.startsWith("--ipadapter-weight="))?.split("=")[1] || 0.65
);
const novelArg = args.find((a) => a.startsWith("--novel="))?.split("=")[1] || "";
const comfyUrl = (
  args.find((a) => a.startsWith("--comfy="))?.split("=")[1] ||
  process.env.COMFYUI_URL ||
  "http://127.0.0.1:8188"
).replace(/\/+$/, "");
const apiBaseUrl = (
  args.find((a) => a.startsWith("--api="))?.split("=")[1] ||
  process.env.MOCVAN_BASE_URL ||
  "https://mocvan.vercel.app"
).replace(/\/+$/, "");
const checkpointName =
  args.find((a) => a.startsWith("--checkpoint="))?.split("=")[1] ||
  process.env.COMFYUI_CHECKPOINT ||
  "sd_xl_base_1.0.safetensors";
const stepsArg = Number(
  args.find((a) => a.startsWith("--steps="))?.split("=")[1] ||
  (fastMode ? 10 : 24)
);
const workflowPath =
  args.find((a) => a.startsWith("--workflow="))?.split("=")[1] ||
  process.env.COMFYUI_WORKFLOW_PATH ||
  "";

const workerToken = (process.env.FACTORY_WORKER_TOKEN || "").trim();
if (!workerToken) {
  console.error("Missing FACTORY_WORKER_TOKEN in environment.");
  process.exit(1);
}

function dimensionsForAspect(aspectRatio, jobType = "panel") {
  if (jobType === "character_sheet") {
    // Multi-view turnarounds need wider horizontal canvas so faces are not squished
    return fastMode ? { width: 768, height: 512 } : { width: 960, height: 544 };
  }
  if (fastMode) {
    switch (aspectRatio) {
      case "16:9":
        return { width: 512, height: 288 };
      case "9:16":
        return { width: 288, height: 512 };
      case "1:1":
        return { width: 384, height: 384 };
      case "3:4":
      default:
        return { width: 384, height: 512 };
    }
  }
  switch (aspectRatio) {
    case "16:9":
      return { width: 1024, height: 576 };
    case "9:16":
      return { width: 576, height: 1024 };
    case "1:1":
      return { width: 768, height: 768 };
    case "3:4":
    default:
      return { width: 768, height: 1024 };
  }
}

function buildComfyWorkflow({
  prompt,
  negativePrompt,
  aspectRatio,
  seed,
  referenceFilenames = [],
  jobType = "panel",
}) {
  const defaultNegative =
    "lowres, bad anatomy, bad hands, missing fingers, extra digit, fewer digits, worst quality, low quality, jpeg artifacts, deformed face, ugly, duplicate, text, speech bubble, dialogue box, watermark, signature, blurry";

  if (workflowPath && fs.existsSync(workflowPath)) {
    const raw = fs.readFileSync(workflowPath, "utf8");
    const replaced = raw
      .replaceAll("{{PROMPT}}", JSON.stringify(prompt).slice(1, -1))
      .replaceAll(
        "{{NEGATIVE_PROMPT}}",
        JSON.stringify(negativePrompt || defaultNegative).slice(1, -1)
      )
      .replaceAll("{{SEED}}", String(seed));
    return JSON.parse(replaced);
  }

  const { width, height } = dimensionsForAspect(aspectRatio, jobType);
  const useIpAdapter = referenceFilenames.length > 0 && !noIpAdapter;
  const workflow = {
    "3": {
      class_type: "KSampler",
      inputs: {
        seed,
        steps: stepsArg,
        cfg: 7,
        sampler_name: "euler_ancestral",
        scheduler: "karras",
        denoise: 1,
        model: useIpAdapter ? ["15", 0] : ["4", 0],
        positive: ["6", 0],
        negative: ["7", 0],
        latent_image: ["5", 0],
      },
    },
    "4": {
      class_type: "CheckpointLoaderSimple",
      inputs: { ckpt_name: checkpointName },
    },
    "10": {
      class_type: "CLIPSetLastLayer",
      inputs: {
        clip: ["4", 1],
        stop_at_clip_layer: -2,
      },
    },
    "5": {
      class_type: "EmptyLatentImage",
      inputs: { width, height, batch_size: 1 },
    },
    "6": {
      class_type: "CLIPTextEncode",
      inputs: { text: prompt, clip: ["10", 0] },
    },
    "7": {
      class_type: "CLIPTextEncode",
      inputs: {
        text: negativePrompt || defaultNegative,
        clip: ["10", 0],
      },
    },
    "8": {
      class_type: "VAEDecode",
      inputs: { samples: ["3", 0], vae: ["4", 2] },
    },
    "9": {
      class_type: "SaveImage",
      inputs: { filename_prefix: "mocvan_manga", images: ["8", 0] },
    },
  };

  if (useIpAdapter) {
    workflow["11"] = {
      class_type: "IPAdapterUnifiedLoader",
      inputs: {
        model: ["4", 0],
        preset: "PLUS (high strength)",
      },
    };
    workflow["12"] = {
      class_type: "LoadImage",
      inputs: {
        image: referenceFilenames[0],
      },
    };

    let imageNodeRef = ["12", 0];
    if (referenceFilenames.length >= 2) {
      workflow["13"] = {
        class_type: "LoadImage",
        inputs: {
          image: referenceFilenames[1],
        },
      };
      workflow["14"] = {
        class_type: "ImageBatch",
        inputs: {
          image1: ["12", 0],
          image2: ["13", 0],
        },
      };
      imageNodeRef = ["14", 0];
    }

    workflow["15"] = {
      class_type: "IPAdapterAdvanced",
      inputs: {
        model: ["11", 0],
        ipadapter: ["11", 1],
        image: imageNodeRef,
        weight: ipAdapterWeight,
        weight_type: "linear",
        combine_embeds: referenceFilenames.length >= 2 ? "average" : "concat",
        start_at: 0.0,
        end_at: 0.85,
        embeds_scaling: "V only",
      },
    };
  }

  return workflow;
}

async function uploadReferenceImagesToComfy(urls) {
  if (!Array.isArray(urls) || urls.length === 0 || noIpAdapter) return [];
  const uploaded = [];
  for (const url of urls.slice(0, 2)) {
    try {
      const imgRes = await fetch(url);
      if (!imgRes.ok) continue;
      const contentType = imgRes.headers.get("content-type") || "image/png";
      const ext = contentType.includes("jpeg") || contentType.includes("jpg") ? "jpg" : "png";
      const blob = new Blob([await imgRes.arrayBuffer()], { type: contentType });
      const form = new FormData();
      form.append("image", blob, `mocvan_ref_${Date.now()}_${uploaded.length}.${ext}`);
      form.append("overwrite", "true");

      const upRes = await fetch(`${comfyUrl}/upload/image`, {
        method: "POST",
        body: form,
      });
      if (!upRes.ok) continue;
      const data = await upRes.json();
      if (data?.name) uploaded.push(data.name);
    } catch (err) {
      console.warn(
        `[auto-manga] Skip reference image upload (${url}):`,
        err instanceof Error ? err.message : err
      );
    }
  }
  return uploaded;
}

async function claimNextJob() {
  const res = await fetch(`${apiBaseUrl}/api/worker/manga/claim`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${workerToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(novelArg ? { novelSlug: novelArg } : {}),
  });
  if (!res.ok) {
    throw new Error(`Claim HTTP ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  return data.job || null;
}

async function runComfyPrompt(job) {
  const seed = Math.floor(Math.random() * 1_000_000_000);
  const referenceFilenames =
    job.jobType === "character_sheet"
      ? []
      : await uploadReferenceImagesToComfy(job.referenceImageUrls || []);
  if (referenceFilenames.length > 0) {
    console.log(
      `[auto-manga] Using IP-Adapter (${referenceFilenames.length} ref, weight=${ipAdapterWeight})`
    );
  }
  const workflow = buildComfyWorkflow({
    prompt: job.prompt,
    negativePrompt: job.negativePrompt,
    aspectRatio: job.aspectRatio,
    seed,
    referenceFilenames,
    jobType: job.jobType || "panel",
  });

  const queueRes = await fetch(`${comfyUrl}/prompt`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: workflow }),
  });
  if (!queueRes.ok) {
    throw new Error(`ComfyUI /prompt HTTP ${queueRes.status}: ${await queueRes.text()}`);
  }
  const { prompt_id: promptId } = await queueRes.json();

  for (let i = 0; i < 900; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const histRes = await fetch(`${comfyUrl}/history/${encodeURIComponent(promptId)}`);
    if (!histRes.ok) continue;
    const hist = await histRes.json();
    const entry = hist[promptId];
    if (entry?.status?.status_str === "error") {
      throw new Error(`ComfyUI execution error: ${JSON.stringify(entry.status.messages || []).slice(0, 240)}`);
    }
    if (!entry?.outputs) continue;

    for (const nodeOut of Object.values(entry.outputs)) {
      const img = nodeOut?.images?.[0];
      if (img?.filename) {
        const viewUrl = `${comfyUrl}/view?filename=${encodeURIComponent(img.filename)}&subfolder=${encodeURIComponent(img.subfolder || "")}&type=${encodeURIComponent(img.type || "output")}`;
        const imgRes = await fetch(viewUrl);
        if (!imgRes.ok) {
          throw new Error(`ComfyUI /view HTTP ${imgRes.status}`);
        }
        return Buffer.from(await imgRes.arrayBuffer());
      }
    }
  }

  throw new Error("ComfyUI generation timed out");
}

async function submitPanelImage(panelId, buffer) {
  const res = await fetch(
    `${apiBaseUrl}/api/worker/manga/panels/${panelId}/submit`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${workerToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        imageBase64: buffer.toString("base64"),
        mimeType: "image/png",
      }),
    }
  );
  if (!res.ok) {
    throw new Error(`Submit HTTP ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

async function failPanelJob(panelId, errorMessage) {
  await fetch(`${apiBaseUrl}/api/worker/manga/panels/${panelId}/fail`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${workerToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ errorMessage }),
  }).catch(() => { });
}

async function submitCharacterSheetImage(sheetId, buffer) {
  const res = await fetch(
    `${apiBaseUrl}/api/worker/manga/characters/${sheetId}/submit`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${workerToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        imageBase64: buffer.toString("base64"),
        mimeType: "image/png",
      }),
    }
  );
  if (!res.ok) {
    throw new Error(`Submit character HTTP ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

async function failCharacterSheetJob(sheetId, errorMessage) {
  await fetch(`${apiBaseUrl}/api/worker/manga/characters/${sheetId}/fail`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${workerToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ errorMessage }),
  }).catch(() => {});
}

async function runOnce() {
  const job = await claimNextJob();
  if (!job) return false;

  if (job.jobType === "character_sheet") {
    console.log(
      `[auto-manga] Claimed character sheet "${job.characterName}" (${job.novelSlug}, id=${job.sheetId})`
    );
    try {
      const buffer = await runComfyPrompt(job);
      const result = await submitCharacterSheetImage(job.sheetId, buffer);
      console.log(
        `[auto-manga] Uploaded character sheet "${job.characterName}" -> ${result.url}`
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        `[auto-manga] Failed character sheet "${job.characterName}": ${message}`
      );
      await failCharacterSheetJob(job.sheetId, message);
    }
    return true;
  }

  console.log(
    `[auto-manga] Claimed panel #${job.panelOrder} (ep ${job.episodeNumber}, ${job.novelSlug}, id=${job.panelId})`
  );
  try {
    const buffer = await runComfyPrompt(job);
    const result = await submitPanelImage(job.panelId, buffer);
    console.log(`[auto-manga] Uploaded panel #${job.panelOrder} -> ${result.url}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[auto-manga] Failed panel #${job.panelOrder}: ${message}`);
    await failPanelJob(job.panelId, message);
  }
  return true;
}

async function main() {
  console.log(`[auto-manga] API=${apiBaseUrl} | ComfyUI=${comfyUrl} | watch=${watchMode}`);
  do {
    try {
      const worked = await runOnce();
      if (!worked && watchMode) {
        await new Promise((r) => setTimeout(r, 5000));
      } else if (!watchMode) {
        break;
      }
    } catch (err) {
      console.error("[auto-manga] Loop error:", err instanceof Error ? err.message : err);
      if (!watchMode) break;
      await new Promise((r) => setTimeout(r, 8000));
    }
  } while (watchMode);
}

main();

