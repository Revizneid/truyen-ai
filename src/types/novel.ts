export type NovelStatus = "Hoàn thành" | "Đang ra";

export type Genre = string;

export interface Chapter {
  number: number;
  title: string;
  content: string[]; // Array of paragraphs
  updatedAt: string;
  isPublished?: boolean; // undefined or true = published
  publishAt?: string | null; // ISO datetime for scheduled publishing
  views?: number;
  wordCount?: number;
  source?: "factory-job" | "factory-local-script" | "manual";
}

export interface Novel {
  slug: string;
  title: string;
  author: string;
  genre: Genre;
  status: NovelStatus;
  year: number;
  synopsis: string;
  monogram: string; // 2-character minimalist spine monogram
  accentTone: string; // Subtle muted stone/earth tone for minimalist book spine
  tags?: string[];
  views?: number;
  chapters: Chapter[];
}

export interface ChapterRevision {
  id: number;
  novelSlug: string;
  chapterNumber: number;
  title: string;
  content: string[];
  savedAt: string;
}

export interface QualityIssue {
  slug: string;
  novelTitle: string;
  level: "warning" | "info";
  message: string;
}

export type FactoryProvider = "zai-web" | "zai-api" | "gemini";

export type FactoryJobStatus =
  | "pending"
  | "running"
  | "qa_review"
  | "completed"
  | "failed";

export interface StructuredEntity {
  id: string;
  name: string;
  aliases?: string[];
  role?: string;
  voiceNote?: string;
  desire?: string;
  flaw?: string;
  secret?: string;
  relationships?: string;
  currentState?: string;
  status?: "active" | "inactive" | "deceased";
}

export type PlotThreadKind = "main" | "subplot" | "character_arc" | "mystery";
export type PlotThreadStatus = "planted" | "active" | "climax" | "resolved" | "parked";

export interface PlotThread {
  id: string;
  kind: PlotThreadKind;
  title: string;
  summary?: string;
  status: PlotThreadStatus;
  focusCharacters?: string;
  lastMentionedChapter?: number;
}

export interface PronounRule {
  id: string;
  from: string;
  to: string;
  callAs: string;
  selfAs: string;
  context?: string;
}

export interface ContinuityLedgerItem {
  id: string;
  kind: "hook" | "item" | "injury" | "location" | "promise";
  title: string;
  detail?: string;
  status: "open" | "resolved";
  introducedChapter?: number;
  resolvedChapter?: number;
}

export interface StylePackCharacterVoice {
  character: string;
  voice: string;
}

export interface StylePack {
  exemplars: string[];
  bannedPhrases: string[];
  characterVoices: StylePackCharacterVoice[];
}

export type RecentChaptersContextMode = "auto" | "keep-1" | "keep-2";

export type ContextBlockCategory =
  | "core"
  | "style"
  | "entities"
  | "pronouns"
  | "ledger"
  | "arc_history"
  | "recent_summaries"
  | "recent_chapters"
  | "beat_sheet";

export interface ContextBlockPreview {
  id: string;
  category: ContextBlockCategory;
  title: string;
  chars: number;
  estTokens: number;
  pinned: boolean;
  excluded: boolean;
  selectable: boolean;
  preview: string;
}

export interface PostApproveSuggestions {
  completedArcTitles: string[];
  suggestedHooks: string[];
  characterStateHint: string;
}

export interface StoryBible {
  novelSlug: string;
  worldRules: string;
  characters: string;
  plotOutline: string;
  styleGuide: string;
  currentArc: string;
  loreGlossary?: string;
  structuredEntities?: StructuredEntity[];
  pronounMatrix?: PronounRule[];
  continuityLedger?: ContinuityLedgerItem[];
  plotThreads?: PlotThread[];
  referencePatternIds?: number[];
  stylePack?: StylePack;
  targetWords: number;
  updatedAt: string;
}

export interface ChapterSummary {
  novelSlug: string;
  chapterNumber: number;
  summary: string;
  keyEvents: string;
  characterStates: string;
  createdAt: string;
}

export type FactoryProductionMode = "economy" | "studio-quality";

export type FactoryJobStage =
  | "queued"
  | "outline_done"
  | "draft_done"
  | "length_checked"
  | "summary_done"
  | "critic_done";

export type FactoryTaskType =
  | "outline"
  | "writer"
  | "scene_writer"
  | "word_count"
  | "summary"
  | "critic"
  | "polish"
  | "utility"
  | "sync_memory"
  | "regression"
  | "audit"
  | "corpus";

export type LintRuleId =
  | "repeated-phrase"
  | "repeated-opening"
  | "glossary-mismatch"
  | "ai-cliche"
  | "foreign-or-modern"
  | "long-connector-sentence";

export type LintSeverity = "info" | "warning";

export interface LintIssue {
  ruleId: LintRuleId;
  severity: LintSeverity;
  paragraphIndex: number;
  snippet: string;
  message: string;
}

export interface ProseLintConfig {
  disabledRules?: LintRuleId[];
  customCliches?: string[];
  wordCountToleranceRatio?: number;
}

export type ChapterWritingMode = "standard" | "scene-by-scene";

export interface SceneDraftCheckpoint {
  sceneNumber: number;
  title: string;
  text: string;
  wordCount: number;
}

export interface FactoryJobStagePayload {
  promptVersion?: string;
  outline?: string;
  draftText?: string;
  title?: string;
  paragraphs?: string[];
  wordCount?: number;
  summary?: string;
  keyEvents?: string;
  characterStates?: string;
  lintIssues?: LintIssue[];
  writingMode?: ChapterWritingMode;
  sceneDrafts?: SceneDraftCheckpoint[];
  completedScenes?: number;
  totalScenes?: number;
  updatedAt?: string;
}

export interface FactoryPipeline {
  novelSlug: string;
  enabled: boolean;
  provider: FactoryProvider;
  chatUrl: string;
  autoPublish: boolean;
  publishIntervalHours: number;
  publishTimeLocal: string;
  minWords: number;
  maxWords: number;
  productionMode?: FactoryProductionMode;
  plannedChapters?: number;
  structureTemplate?: string;
  enableCritic?: boolean;
  enableContextCache?: boolean;
  lintConfig?: ProseLintConfig;
  recentChaptersMode?: RecentChaptersContextMode;
  updatedAt: string;
}

export interface FactoryJob {
  id: number;
  novelSlug: string;
  targetChapter: number;
  chapterNumber: number;
  status: FactoryJobStatus;
  stage?: FactoryJobStage;
  promptVersion?: string;
  promptUsed: string;
  promptChars?: number;
  qaScore: number | null;
  qaNotes: string | null;
  attempts: number;
  scheduledPublishAt: string | null;
  errorLog: string | null;
  lastError: string | null;
  nextRetryAt: string | null;
  runner: FactoryRunner;
  workerId: string | null;
  lockedAt: string | null;
  leaseExpiresAt: string | null;
  updatedAt: string;
  createdAt: string;
  finishedAt: string | null;
}

export type ThemeMode = "light" | "sepia" | "dark";
export type ReaderFont = "serif" | "sans";
export type ContentWidth = "narrow" | "medium" | "wide";

export interface ReaderSettings {
  theme: ThemeMode;
  font: ReaderFont;
  fontSize: number; // 16 - 26
  lineHeight: number; // 1.6 | 1.8 | 2.0
  width: ContentWidth;
}

export interface ReadingProgress {
  slug: string;
  chapterNumber: number;
  scrollPercent: number;
  updatedAt: number;
}

export type FactoryRunner = "local" | "cloud";

export type HumanDecision =
  | "approved_as_is"
  | "minor_manual_edit"
  | "major_rewrite"
  | "ai_polished"
  | "rewrite_requested"
  | "rejected";

export type DecisionReasonTag =
  | "sai xưng hô"
  | "sáo ngữ"
  | "lạc Beat Sheet"
  | "lệch độ dài"
  | "lỗi mạch truyện"
  | "khác";

export interface FactoryJobDraft {
  jobId: number;
  title: string;
  content: string[];
  summary: string;
  qaJson: string;
  initialTitle?: string | null;
  initialContent?: string[] | null;
  promptVersion?: string;
  humanDecision?: HumanDecision | null;
  decisionReasons?: string[];
  editRatio?: number | null;
  polishCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PromptQualityStat {
  promptVersion: string;
  model: string;
  totalReviewed: number;
  approvedCount: number;
  approvedAsIsCount: number;
  approvedAsIsRate: number;
  rewriteCount: number;
  rejectedCount: number;
  avgEditRatio: number | null;
  avgPolishCount: number;
  avgQaScore: number | null;
}

export type AuditLens = "full_editor" | "continuity" | "developmental";

export type EditorialVerdict =
  | "publish_ready"
  | "minor_revision"
  | "major_revision"
  | "structural_rewrite";

export type AuditIssueCategory =
  | "dead_character"
  | "pronoun_drift"
  | "timeline_conflict"
  | "plot_contradiction"
  | "item_injury_drift"
  | "location_jump"
  | "stale_hook"
  | "character_ooc"
  | "chapter_seam"
  | "glossary_mismatch"
  | "missing_memory"
  | "structure_gap"
  | "pacing_drag"
  | "weak_stakes"
  | "flat_dialogue"
  | "exposition_dump"
  | "weak_hook"
  | "subplot_imbalance"
  | "power_creep";

export type AuditIssueStatus = "open" | "resolved" | "dismissed";

export interface EditorialScorecard {
  logic: number;
  pacing: number;
  character: number;
  stakes: number;
  prose: number;
  retention: number;
}

export interface EditorialProposal {
  id: string;
  priority: "high" | "medium" | "low";
  title: string;
  rationale: string;
  actionPlan: string;
  chapterNumbers: number[];
}

export interface EditorialLetter {
  verdict: EditorialVerdict;
  editorialMemo: string;
  scorecard: EditorialScorecard;
  strengths: string[];
  readerDropRisks: string[];
  proposals: EditorialProposal[];
}

export interface StoryAuditIssue {
  id: string;
  source: "static" | "llm";
  category: AuditIssueCategory;
  severity: CriticSeverity;
  chapterNumbers: number[];
  evidence: string;
  message: string;
  rationale?: string;
  suggestion: string;
  options?: string[];
  status: AuditIssueStatus;
}

export interface StoryAuditRun {
  id: number;
  novelSlug: string;
  scopeLabel: string;
  startChapter: number;
  endChapter: number;
  mode: "static" | "deep";
  lens?: AuditLens;
  model: string;
  promptTokens: number;
  outputTokens: number;
  summary: string;
  overallScore: number | null;
  editorialLetter?: EditorialLetter | null;
  issues: StoryAuditIssue[];
  createdAt: string;
}

export interface StudioEvalRun {
  id: number;
  novelSlug: string;
  targetChapter: number;
  promptVersion: string;
  mode: "dry-run" | "live";
  model: string;
  promptTokens: number;
  outputTokens: number;
  llmCalls: number;
  linterScore: number | null;
  criticScore: number | null;
  linterIssuesCount: number;
  outputPreview: string[];
  promptPreviewChars: number;
  notes: string | null;
  createdAt: string;
}

export type AiKeyTier = "free" | "paid";

export type AiKeyStatus = "active" | "cooldown" | "exhausted" | "invalid";

export interface AiApiKeySummary {
  id: number | null;
  source: "db" | "env";
  provider: "gemini" | "zai-api";
  label: string;
  accountHint: string;
  keyPreview: string;
  tier: AiKeyTier;
  priority: number;
  enabled: boolean;
  status: AiKeyStatus;
  cooldownUntil: string | null;
  exhaustedModels: Record<string, string>;
  requestsToday: number;
  tokensToday: number;
  usageDatePt: string;
  consecutiveErrors: number;
  lastError: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AiUsageLogEntry {
  id: number;
  keyId: number | null;
  keyLabel: string;
  provider: string;
  model: string;
  taskType: string;
  novelSlug: string | null;
  jobId: number | null;
  statusCode: number;
  promptTokens: number;
  outputTokens: number;
  durationMs: number;
  promptVersion?: string;
  errorMessage: string | null;
  createdAt: string;
}

export interface DraftRevisionSnapshot {
  savedAt: string;
  instruction: string;
  title: string;
  content: string[];
  summary: string;
  wordCount: number;
  score: number;
}

export type StoryArcStatus = "planned" | "active" | "completed";

export interface StoryArc {
  id: number;
  novelSlug: string;
  arcIndex: number;
  title: string;
  startChapter: number;
  endChapter: number;
  goal: string;
  keyConflicts: string;
  resolutionTarget: string;
  status: StoryArcStatus;
  createdAt: string;
  updatedAt: string;
}

export type BlueprintStatus = "planned" | "drafted" | "approved";

export type ChapterRole =
  | "setup"
  | "escalation"
  | "twist"
  | "climax"
  | "aftermath";

export type PacingMode = "fast-action" | "balanced" | "slow-burn";

export interface SceneBeat {
  sceneNumber: number;
  title: string;
  summary: string;
  targetWords: number;
}

export interface ChapterBlueprint {
  id: number;
  novelSlug: string;
  chapterNumber: number;
  arcId: number | null;
  workingTitle: string;
  sceneBeats: SceneBeat[];
  mustIncludeHooks: string;
  continuityNotes: string;
  chapterRole?: ChapterRole;
  tensionScore?: number;
  pacingMode?: PacingMode;
  plotThreadIds?: string[];
  writingMode?: ChapterWritingMode;
  pinnedContextIds?: string[];
  excludedContextIds?: string[];
  status: BlueprintStatus;
  createdAt: string;
  updatedAt: string;
}

export type CriticSeverity = "high" | "medium" | "low";

export type CriticCategory =
  | "character_name"
  | "world_rule"
  | "beat_sheet"
  | "structure"
  | "style";

export interface CriticIssue {
  category: CriticCategory;
  severity: CriticSeverity;
  paragraphIndex: number | null;
  message: string;
  suggestion: string;
}

export interface ContinuityCriticReport {
  checkedAt: string;
  overallScore: number;
  verdict: "pass" | "needs_polish";
  summary: string;
  issues: CriticIssue[];
}

export interface DailyStudioStat {
  date: string;
  requests: number;
  successCount: number;
  errorCount: number;
  promptTokens: number;
  outputTokens: number;
  chaptersCompleted: number;
  avgLatencyMs: number;
  estimatedUsd: number;
  freeTierSavedUsd: number;
}

export interface ModelUsageStat {
  model: string;
  requests: number;
  successCount: number;
  promptTokens: number;
  outputTokens: number;
  avgLatencyMs: number;
  estimatedUsd: number;
}

export interface NovelUsageStat {
  novelSlug: string;
  requests: number;
  totalTokens: number;
  chaptersCompleted: number;
  avgQaScore: number | null;
}

export interface StudioWeeklyAnalytics {
  days: number;
  sinceDate: string;
  totals: {
    totalRequests: number;
    successRate: number;
    totalPromptTokens: number;
    totalOutputTokens: number;
    totalChapters: number;
    avgQaScore: number | null;
    avgLatencyMs: number;
    totalEstimatedUsd: number;
    totalFreeTierSavedUsd: number;
  };
  daily: DailyStudioStat[];
  byModel: ModelUsageStat[];
  byNovel: NovelUsageStat[];
}

export interface FactoryScheduleEntry {
  kind: "chapter" | "job";
  jobId?: number;
  status?: FactoryJobStatus;
  novelSlug: string;
  chapterNumber: number;
  title: string;
  publishAt: string;
}

export interface FactoryScheduleDay {
  date: string;
  entries: FactoryScheduleEntry[];
  empty: boolean;
}

export type ReferenceWorkSourceType =
  | "upload"
  | "url"
  | "manual"
  | "builtin"
  | "ai_discovery";

export type ReferencePatternKind =
  | "pacing_pattern"
  | "beat_template"
  | "character_archetype"
  | "world_motif"
  | "style_fingerprint";

export interface ReferenceWork {
  id: number;
  title: string;
  authorOrSource: string;
  sourceType: ReferenceWorkSourceType;
  sourceUrl: string;
  genre: string;
  tags: string[];
  summaryNotes: string;
  createdAt: string;
}

export interface ReferencePattern {
  id: number;
  workId: number;
  workTitle?: string;
  kind: ReferencePatternKind;
  genre: string;
  title: string;
  description: string;
  structuredPayload: Record<string, unknown>;
  qualityRating: number;
  usageCount: number;
  createdAt: string;
}

export interface CorpusDiscoveryCandidate {
  title: string;
  authorOrSource: string;
  genre: string;
  tags: string[];
  whyAcclaimed: string;
  reviewHighlights: string;
  pacingStructure: string;
  characterDynamics: string;
  worldMotifs: string;
  proseStyle: string;
}
