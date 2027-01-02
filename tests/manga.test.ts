import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildMangaMediaKey,
  createMediaStorageService,
  getMediaStorageHealth,
  resolveStorageOrder,
  sanitizeMediaKey,
  type MediaStorageDrivers,
} from "../src/lib/media-storage.ts";
import {
  buildCharacterSheetImagePrompt,
  buildCharacterSheetNegativePrompt,
  buildCharacterVisualExtractionPrompt,
  buildFallbackCharacterVisuals,
  buildRawTextCharacterVisualExtractionPrompt,
  parseCharacterVisualExtractionOutput,
  scanNovelCharacterCandidates,
} from "../src/lib/manga-characters.ts";
import {
  beatsToPanelDrafts,
  buildBatchPromptsFromApprovedBeatsPrompt,
  buildFallbackStoryboard,
  buildMangaStoryboardPrompt,
  buildNarrativeBreakdownPrompt,
  estimateRecommendedPanelRange,
  parseBatchPromptsOutput,
  parseMangaStoryboardOutput,
  parseNarrativeBreakdownOutput,
} from "../src/lib/manga-adapter.ts";
import { lintMangaStoryboard } from "../src/lib/manga-linter.ts";
import {
  buildMangaPanelImagePrompt,
  buildNegativePromptForPanel,
  collectCharacterReferenceUrls,
  mapCameraAngleToPrompt,
  resolveColorAndStylePrompt,
  resolvePanelCharacters,
} from "../src/lib/manga-context.ts";
import {
  getVisibleMangaEpisodes,
  isMangaEpisodeVisible,
} from "../src/lib/manga-visibility.ts";
import {
  computeCanvasDimensions,
  wrapVietnameseText,
} from "../src/lib/manga-export.ts";
import { sanitizePromptForFluxSafety } from "../src/lib/manga-image-provider.ts";
import type { StructuredEntity } from "../src/types/novel.ts";

function createMockDrivers(overrides?: Partial<MediaStorageDrivers>): {
  drivers: MediaStorageDrivers;
  calls: string[];
} {
  const calls: string[] = [];
  const drivers: MediaStorageDrivers = {
    uploadVercelBlob: async (key) => {
      calls.push(`upload:vercel-blob:${key}`);
      return { url: `https://blob.vercel-storage.com/${key}`, key };
    },
    deleteVercelBlob: async (url) => {
      calls.push(`delete:vercel-blob:${url}`);
    },
    uploadR2: async (key) => {
      calls.push(`upload:r2:${key}`);
      return { url: `https://cdn.example.com/${key}`, key };
    },
    deleteR2: async (keyOrUrl) => {
      calls.push(`delete:r2:${keyOrUrl}`);
    },
    ...overrides,
  };
  return { drivers, calls };
}

describe("manga media storage", () => {
  it("sanitizes keys and builds character/panel paths", () => {
    assert.equal(sanitizeMediaKey("/manga/../ep-1/panel 01.png"), "manga/./ep-1/panel-01.png");
    assert.throws(() => sanitizeMediaKey("///"));
    const key = buildMangaMediaKey({
      novelSlug: "vox-famiglia",
      kind: "character",
      identifier: "tue-minh",
      ext: "png",
    });
    assert.match(key, /^manga\/vox-famiglia\/characters\/tue-minh-[a-z0-9]+\.png$/);
  });

  it("prioritizes vercel-blob in auto mode and keeps r2 as fallback", () => {
    const env = {
      MEDIA_STORAGE_PROVIDER: "auto",
      BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_test",
      R2_ACCOUNT_ID: "acc",
      R2_ACCESS_KEY_ID: "key",
      R2_SECRET_ACCESS_KEY: "secret",
      R2_BUCKET_NAME: "bucket",
      R2_PUBLIC_URL: "https://cdn.example.com",
    };
    const health = getMediaStorageHealth(env);
    assert.equal(health.activeDefault, "vercel-blob");
    assert.equal(health.fallbackBackend, "cloudflare-r2");
    assert.deepEqual(resolveStorageOrder("auto", env), [
      "vercel-blob",
      "cloudflare-r2",
    ]);
    assert.deepEqual(resolveStorageOrder("cloudflare-r2", env), [
      "cloudflare-r2",
      "vercel-blob",
    ]);
  });

  it("falls back to cloudflare-r2 when vercel-blob upload fails", async () => {
    const env = {
      MEDIA_STORAGE_PROVIDER: "auto",
      BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_test",
      R2_ACCOUNT_ID: "acc",
      R2_ACCESS_KEY_ID: "key",
      R2_SECRET_ACCESS_KEY: "secret",
      R2_BUCKET_NAME: "bucket",
      R2_PUBLIC_URL: "https://cdn.example.com",
    };
    const { drivers, calls } = createMockDrivers({
      uploadVercelBlob: async () => {
        calls.push("upload:vercel-blob:fail");
        throw new Error("Blob quota exceeded");
      },
    });
    const service = createMediaStorageService(env, drivers);
    const result = await service.uploadImage({
      key: "manga/test/panel-1.png",
      body: Buffer.from("png"),
      contentType: "image/png",
    });

    assert.equal(result.provider, "cloudflare-r2");
    assert.equal(result.url, "https://cdn.example.com/manga/test/panel-1.png");
    assert.deepEqual(calls, [
      "upload:vercel-blob:fail",
      "upload:r2:manga/test/panel-1.png",
    ]);
  });
});

describe("manga character visual extraction", () => {
  const entities: StructuredEntity[] = [
    {
      id: "tue-minh",
      name: "Tuệ Minh",
      role: "Nữ chính",
      currentState: "Ánh mắt sắc bén, tóc đen dài buộc nửa",
      status: "active",
    },
    {
      id: "old-ghost",
      name: "Lão Tam",
      role: "Phản diện",
      status: "deceased",
    },
  ];

  it("builds extraction prompt with art style and active entities", () => {
    const prompt = buildCharacterVisualExtractionPrompt({
      novelTitle: "Huyền Sử Gia Tộc",
      genre: "Huyền huyễn",
      artStylePrompt: "monochrome seinen manga",
      entities,
    });
    assert.ok(prompt.includes("Huyền Sử Gia Tộc"));
    assert.ok(prompt.includes("tue-minh"));
    assert.ok(prompt.includes("monochrome seinen manga"));
  });

  it("parses JSON array wrapped in markdown fences", () => {
    const raw = `\`\`\`json
[
  {
    "entityId": "tue-minh",
    "characterName": "Tuệ Minh",
    "appearancePrompt": "young woman, half-tied long black hair, sharp eyes",
    "outfitPrompt": "dark tailored coat"
  }
]
\`\`\``;
    const parsed = parseCharacterVisualExtractionOutput(raw, entities);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].entityId, "tue-minh");
    assert.equal(parsed[0].outfitPrompt, "dark tailored coat");
  });

  it("builds 0-token fallback skipping deceased entities", () => {
    const fallback = buildFallbackCharacterVisuals(entities);
    assert.equal(fallback.length, 1);
    assert.equal(fallback[0].entityId, "tue-minh");
  });

  it("builds raw-text extraction prompt for legacy novels without structuredEntities", () => {
    const prompt = buildRawTextCharacterVisualExtractionPrompt({
      novelTitle: "Truyện Cũ",
      genre: "Tiên hiệp",
      artStylePrompt: "monochrome manga",
      charactersText: "Lâm Phong: thiếu niên áo xanh",
      synopsis: "Hành trình tu tiên",
      sampleChapterText: "Chương 1: Khởi đầu",
    });
    assert.ok(prompt.includes("Lâm Phong"));
    assert.ok(prompt.includes("Hành trình tu tiên"));
  });
});

describe("manga storyboard adapter", () => {
  const sampleChapters = [
    {
      number: 1,
      title: "Mưa đêm Gia Định",
      content: [
        "Cơn mưa đầu mùa trút xuống mái ngói cổ.",
        "Tuệ Minh đứng lặng trước cổng từ đường, tay siết chặt phong thư.",
        "\"Vào trong thôi,\" Hạo Nhiên khẽ nói.",
        "Cánh cửa gỗ nặng nề khép lại sau lưng họ.",
      ],
      updatedAt: "2026-12-29T00:00:00Z",
    },
  ];

  const sampleSheets = [
    {
      id: 1,
      novelSlug: "vox-famiglia",
      entityId: "tue-minh",
      characterName: "Tuệ Minh",
      appearancePrompt: "young woman, black hair",
      outfitPrompt: "dark coat",
      referenceImageUrl: "",
      seed: null,
      updatedAt: "2026-12-29T00:00:00Z",
    },
  ];

  it("builds storyboard prompt with chapter text and character sheets", () => {
    const prompt = buildMangaStoryboardPrompt({
      novelTitle: "Huyền Sử Gia Tộc",
      genre: "Huyền huyễn",
      artStylePrompt: "monochrome seinen manga",
      targetPanels: 12,
      chapters: sampleChapters,
      characterSheets: sampleSheets,
    });
    assert.ok(prompt.includes("Mưa đêm Gia Định"));
    assert.ok(prompt.includes("tue-minh"));
    assert.ok(prompt.includes("12 khung"));
  });

  it("parses and normalizes storyboard JSON with bubbles and valid characterIds", () => {
    const raw = `\`\`\`json
[
  {
    "panelOrder": 1,
    "layoutType": "wide",
    "cameraAngle": "wide_establishing",
    "visualPrompt": "rainy night courtyard, old tiled roof",
    "characterIds": ["tue-minh", "unknown-id"],
    "bubbles": [
      { "type": "narration", "text": "Cơn mưa đầu mùa.", "x": -10, "y": 10, "w": 40, "h": 15 }
    ]
  },
  {
    "panelOrder": 2,
    "layoutType": "invalid_layout",
    "cameraAngle": "close_up",
    "visualPrompt": "close up on hand holding letter",
    "characterIds": ["tue-minh"],
    "bubbles": [
      { "type": "speech", "speaker": "Hạo Nhiên", "text": "Vào trong thôi." }
    ]
  }
]
\`\`\``;
    const panels = parseMangaStoryboardOutput(raw, ["tue-minh"]);
    assert.equal(panels.length, 2);
    assert.equal(panels[0].layoutType, "wide");
    assert.deepEqual(panels[0].characterIds, ["tue-minh"]);
    assert.equal(panels[0].bubblesJson[0].x, 2); // clamped from -10 to min 2
    assert.equal(panels[1].layoutType, "half"); // invalid normalized to half
    assert.equal(panels[1].aspectRatio, "3:4");
  });

  it("builds deterministic 0-token fallback storyboard", () => {
    const panels = buildFallbackStoryboard({
      chapters: sampleChapters,
      characterSheets: sampleSheets,
      targetPanels: 4,
    });
    assert.equal(panels.length, 4);
    assert.equal(panels[0].layoutType, "wide");
    assert.equal(panels[3].layoutType, "splash");
  });
});

describe("manga visual context packer", () => {
  it("packs monochrome art style, camera framing, character sheets, and no-text guard", () => {
    const prompt = buildMangaPanelImagePrompt({
      panel: {
        visualPrompt: "standing under heavy rain at ancient gate",
        cameraAngle: "low_angle",
        aspectRatio: "3:4",
        characterIds: ["tue-minh"],
      },
      config: {
        artStylePrompt: "seinen ink lineart",
        colorMode: "monochrome",
      },
      characterSheets: [
        {
          id: 1,
          novelSlug: "vox-famiglia",
          entityId: "tue-minh",
          characterName: "Tuệ Minh",
          appearancePrompt: "young woman, black hair",
          outfitPrompt: "dark coat",
          referenceImageUrl: "https://blob.vercel-storage.com/ref1.png",
          seed: null,
          updatedAt: "2026-12-29T00:00:00Z",
        },
        {
          id: 2,
          novelSlug: "vox-famiglia",
          entityId: "other",
          characterName: "Other",
          appearancePrompt: "old man",
          outfitPrompt: "robe",
          referenceImageUrl: "https://blob.vercel-storage.com/ref2.png",
          seed: null,
          updatedAt: "2026-12-29T00:00:00Z",
        },
      ],
    });

    assert.ok(prompt.includes("monochrome black and white manga"));
    assert.ok(prompt.includes("low-angle shot"));
    assert.ok(prompt.includes("young woman, black hair, wearing dark coat"));
    assert.ok(prompt.includes("masterpiece, best quality"));
    assert.ok(!prompt.includes("Tuệ Minh:"));
    assert.ok(!prompt.includes("old man"));
    assert.ok(prompt.includes("no speech bubbles"));
    // Composition-First: camera & scene action must precede character & style
    assert.ok(
      prompt.indexOf("standing under heavy rain") < prompt.indexOf("black hair")
    );
    assert.ok(
      prompt.indexOf("black hair") < prompt.indexOf("monochrome black and white")
    );

    const wideNeg = buildNegativePromptForPanel({
      cameraAngle: "wide_establishing",
      layoutType: "wide",
    });
    assert.ok(wideNeg.includes("close-up"));
    assert.ok(wideNeg.includes("portrait"));
    assert.ok(wideNeg.includes("bad hands"));

    const breakdownPrompt = buildNarrativeBreakdownPrompt({
      novelTitle: "Huyền Sử Gia Tộc",
      genre: "Huyền huyễn",
      targetPanels: 8,
      chapters: [
        {
          number: 1,
          title: "Mưa đêm",
          content: ["Tuệ Minh bước vào từ đường."],
          updatedAt: "2026-12-31T00:00:00Z",
        },
      ],
    });
    assert.ok(breakdownPrompt.includes("8 nhịp khung"));
    const beats = parseNarrativeBreakdownOutput(
      '[{"beatIndex":1,"storyBeat":"Tuệ Minh bước vào từ đường","location":"Từ đường","characters":["Tuệ Minh"],"emotionalTone":"tense"}]'
    );
    assert.equal(beats.length, 1);
    assert.equal(beats[0].storyBeat, "Tuệ Minh bước vào từ đường");
  });

  it("collects reference URLs only for characters in panel", () => {
    const urls = collectCharacterReferenceUrls(
      { characterIds: ["tue-minh"], visualPrompt: "scene" },
      [
        {
          id: 1,
          novelSlug: "vox-famiglia",
          entityId: "tue-minh",
          characterName: "Tuệ Minh",
          appearancePrompt: "black hair",
          outfitPrompt: "coat",
          referenceImageUrl: "https://blob.vercel-storage.com/ref1.png",
          seed: null,
          updatedAt: "2026-12-29T00:00:00Z",
        },
      ]
    );
    assert.deepEqual(urls, ["https://blob.vercel-storage.com/ref1.png"]);
    assert.ok(mapCameraAngleToPrompt("close_up").includes("close-up"));
  });

  it("auto-matches untagged characters from visualPrompt and bubbles", () => {
    const sheets = [
      {
        id: 1,
        novelSlug: "vox-famiglia",
        entityId: "tue-minh",
        characterName: "Tuệ Minh",
        appearancePrompt: "black hair",
        outfitPrompt: "coat",
        referenceImageUrl: "https://blob.vercel-storage.com/ref1.png",
        seed: null,
        updatedAt: "2026-12-29T00:00:00Z",
      },
    ];
    const matched = resolvePanelCharacters(
      {
        characterIds: [],
        visualPrompt: "a tense confrontation",
        bubblesJson: [
          {
            id: "b1",
            type: "speech",
            speaker: "Tuệ Minh",
            text: "Dừng lại!",
            x: 10,
            y: 10,
            w: 40,
            h: 15,
          },
        ],
      },
      sheets
    );
    assert.equal(matched.length, 1);
    assert.equal(matched[0].entityId, "tue-minh");
  });

  it("scans recurring Vietnamese character names across all chapters and builds portrait prompt", () => {
    const candidates = scanNovelCharacterCandidates(
      [
        {
          number: 1,
          title: "Ch 1",
          content: ["Hạo Nhiên bước vào sân.", "Bạch Vân đứng đợi sẵn."],
          updatedAt: "2026-12-29T00:00:00Z",
        },
        {
          number: 5,
          title: "Ch 5",
          content: ["Sau đó Bạch Vân quay lại nhìn Hạo Nhiên."],
          updatedAt: "2026-12-29T00:00:00Z",
        },
      ],
      ["Hạo Nhiên"]
    );
    assert.equal(candidates.length, 1);
    assert.equal(candidates[0].name, "Bạch Vân");
    assert.equal(candidates[0].count, 2);

    const portraitPrompt = buildCharacterSheetImagePrompt({
      sheet: {
        characterName: "Bạch Vân",
        appearancePrompt: "1girl, solo, young woman, silver hair",
        outfitPrompt: "white robe",
      },
      config: {
        artStylePrompt: "monochrome seinen manga",
        colorMode: "monochrome",
      },
    });
    assert.ok(portraitPrompt.includes("character sheet, reference sheet, model sheet"));
    assert.ok(portraitPrompt.includes("multiple views, turnaround"));
    assert.ok(portraitPrompt.includes("plain white background"));
    assert.ok(portraitPrompt.includes("silver hair"));
    assert.ok(!portraitPrompt.includes("NO color"));
    assert.ok(
      portraitPrompt.indexOf("silver hair") <
        portraitPrompt.indexOf("plain white background")
    );

    const monoCharNeg = buildCharacterSheetNegativePrompt("monochrome");
    assert.ok(monoCharNeg.includes("complex background"));
    assert.ok(monoCharNeg.includes("photorealistic"));
    assert.ok(monoCharNeg.includes("color"));

    // Verify full_color strips conflicting monochrome keywords
    const colorResolved = resolveColorAndStylePrompt(
      "monochrome japanese manga style, crisp black ink lineart, screentone halftone shading",
      "full_color"
    );
    assert.ok(colorResolved.startsWith("full-color vibrant digital webtoon"));
    assert.ok(!/monochrome|screentone|halftone|no color/i.test(colorResolved));

    const safe = sanitizePromptForFluxSafety("young girl with bloody robe");
    assert.ok(!safe.includes("young girl"));
    assert.ok(!safe.includes("bloody"));
  });

  it("supports 3-gate beats-first workflow and 0-token storyboard continuity linter", () => {
    const beats = parseNarrativeBreakdownOutput(
      JSON.stringify([
        {
          beatIndex: 1,
          storyBeat: "Tuệ Minh đứng trước cổng từ đường dưới mưa.",
          location: "Cổng từ đường ban đêm",
          transitionType: "scene-to-scene",
          characters: ["tue-minh"],
          layoutType: "wide",
          cameraAngle: "wide_establishing",
        },
        {
          beatIndex: 2,
          storyBeat: "Cô bước qua ngưỡng cửa.",
          location: "Phòng khách",
          transitionType: "action-to-action",
          characters: ["tue-minh"],
          layoutType: "half",
          cameraAngle: "medium",
        },
      ]),
      ["tue-minh"]
    );
    assert.equal(beats.length, 2);
    const drafts = beatsToPanelDrafts(beats);
    assert.equal(drafts[0].visualPrompt, "");
    assert.equal(drafts[0].sceneLocation, "Cổng từ đường ban đêm");

    const issues = lintMangaStoryboard(drafts);
    assert.ok(issues.some((i) => i.code === "missing_visual_prompt"));
    assert.ok(issues.some((i) => i.code === "abrupt_location_change"));

    const batchPrompt = buildBatchPromptsFromApprovedBeatsPrompt({
      novelTitle: "Huyền Sử Gia Tộc",
      genre: "Huyền huyễn",
      artStylePrompt: "monochrome manga",
      panels: drafts.map((d, idx) => ({ ...d, id: idx + 10 })),
      characterSheets: [],
    });
    assert.ok(batchPrompt.includes("Panel #1"));
    assert.ok(batchPrompt.includes("Cổng từ đường ban đêm"));
    assert.ok(batchPrompt.includes("CONTINUITY ANCHOR"));

    const range = estimateRecommendedPanelRange([
      {
        number: 1,
        title: "Chương dài",
        content: [Array(2200).fill("chữ").join(" ")],
      },
    ]);
    assert.equal(range.wordCount, 2200);
    assert.equal(range.recommended, 20);
    assert.ok(range.min >= 12 && range.max >= 20);

    const adaptiveBreakdown = buildNarrativeBreakdownPrompt({
      novelTitle: "Huyền Sử Gia Tộc",
      genre: "Huyền huyễn",
      targetPanels: 0,
      chapters: [
        {
          number: 1,
          title: "Mưa đêm",
          content: [Array(2200).fill("chữ").join(" ")],
        },
      ],
    });
    assert.ok(adaptiveBreakdown.includes("KHÔNG ép cứng một con số cố định"));
    assert.ok(adaptiveBreakdown.includes("Thiết lập (Setup) → Hành động/Lời thoại (Action) → Phản ứng (Reaction)"));

    const parsedBatch = parseBatchPromptsOutput(
      '[{"id":10,"cameraAngle":"wide_establishing","layoutType":"wide","visualPrompt":"standing at rainy temple gate at night"}]'
    );
    assert.equal(parsedBatch.length, 1);
    assert.equal(parsedBatch[0].id, 10);
  });
});

describe("manga public visibility", () => {
  it("hides drafts, generating, qa_review, failed, and future-scheduled episodes", () => {
    const now = new Date("2026-12-29T12:00:00.000Z");
    const episodes = [
      { id: 1, status: "published" as const, publishAt: null },
      {
        id: 2,
        status: "published" as const,
        publishAt: "2026-12-29T10:00:00.000Z",
      },
      {
        id: 3,
        status: "published" as const,
        publishAt: "2026-12-30T10:00:00.000Z",
      },
      { id: 4, status: "qa_review" as const, publishAt: null },
      { id: 5, status: "storyboard_draft" as const, publishAt: null },
    ];

    assert.equal(isMangaEpisodeVisible(episodes[0], now), true);
    assert.equal(isMangaEpisodeVisible(episodes[2], now), false);
    assert.deepEqual(
      getVisibleMangaEpisodes(episodes, now).map((e) => e.id),
      [1, 2]
    );
  });
});

describe("manga stage 5 export & full-color", () => {
  it("wraps Vietnamese dialogue lines cleanly for Canvas export", () => {
    const lines = wrapVietnameseText(
      "Cơn mưa đầu mùa trút xuống mái ngói cổ Gia Định.",
      18
    );
    assert.ok(lines.length >= 2);
    for (const line of lines) {
      assert.ok(line.length <= 18);
    }
  });

  it("computes canvas dimensions from aspect ratio", () => {
    assert.deepEqual(computeCanvasDimensions("16:9", 800), {
      width: 800,
      height: 450,
    });
    assert.deepEqual(computeCanvasDimensions("3:4", 900), {
      width: 900,
      height: 1200,
    });
  });

  it("builds full_color webtoon prompt when colorMode is full_color", () => {
    const prompt = buildMangaPanelImagePrompt({
      panel: {
        visualPrompt: "hero standing on neon rooftop",
        cameraAngle: "wide_establishing",
        aspectRatio: "16:9",
        characterIds: [],
      },
      config: {
        artStylePrompt: "full color korean webtoon style",
        colorMode: "full_color",
      },
      characterSheets: [],
    });
    assert.ok(prompt.includes("full-color vibrant digital webtoon illustration"));
    assert.ok(!prompt.includes("NO color"));
  });
});

