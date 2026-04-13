"use client";

import Link from "next/link";
import { FormEvent, MouseEvent, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { API_BASE_URL, apiRequest, getToken } from "@/lib/api";
import {
  IconBack,
  IconClip,
  IconCompose,
  IconFrame,
  IconScript,
  IconSearch,
  IconStudio,
} from "../../../../components/ui-icons";

type EpisodeDetail = {
  id: string;
  title: string;
  status: string;
  series: {
    id: string;
    title: string;
    style?: string;
    characters?: Array<{
      id: string;
      name: string;
      referenceImageUrl?: string | null;
      imageAsset?: {
        id: string;
        objectKey: string;
        bucket: string;
        provider?: string;
      } | null;
    }>;
  };
  scripts: {
    id: string;
    rewrittenText: string | null;
    confirmedText: string | null;
    version: number;
  }[];
  scenes: Array<{
    id: string;
    sceneIndex: number;
    durationSec?: number;
    scriptText: string;
    keyframePrompt?: string | null;
    keyframePromptConfirmed?: boolean;
    clipPrompt?: string | null;
    clipPromptConfirmed?: boolean;
    keyframes: Array<{
      id: string;
      prompt?: string | null;
      media?: {
        id: string;
        objectKey: string;
        bucket: string;
        provider?: string;
      } | null;
    }>;
    clips: Array<{
      id: string;
      prompt?: string | null;
      media?: {
        id: string;
        objectKey: string;
        bucket: string;
        provider?: string;
      } | null;
    }>;
  }>;
  compositions: Array<{
    id: string;
    status: string;
    transitionConfig?: Record<string, unknown> | null;
    output?: { id: string } | null;
  }>;
};

type JobTask = {
  id: string;
  status: string;
  type?: string;
  retryCount?: number;
  maxRetries?: number;
  errorMessage?: string | null;
};

type MediaPreview = {
  id: string;
  objectKey: string;
  bucket: string;
  provider?: string;
};
type SeriesCharacter = NonNullable<
  EpisodeDetail["series"]["characters"]
>[number];
type ScenePromptPayload = {
  id: string;
  sceneIndex: number;
  scriptText: string;
  keyframePrompt?: string | null;
  keyframePromptConfirmed?: boolean;
};
type ScenePromptResponse = { scenes: ScenePromptPayload[] };
type ClipPromptPayload = {
  id: string;
  sceneIndex: number;
  scriptText: string;
  clipPrompt?: string | null;
  clipPromptConfirmed?: boolean;
};
type ClipPromptResponse = { scenes: ClipPromptPayload[] };

export type StudioStep = "script" | "keyframes" | "clips" | "compose";
const SCENE_WINDOW_SIZE = 3;

type EpisodeStudioWorkbenchProps = {
  step: StudioStep;
};

function stageIdFromStep(step: StudioStep) {
  if (step === "script") return "stage-script";
  if (step === "keyframes") return "stage-keyframe";
  if (step === "clips") return "stage-clip";
  return "stage-compose";
}

function stepRoute(episodeId: string, step: StudioStep) {
  return `/episodes/${episodeId}/studio/${step}`;
}

function clampWindowStart(
  value: number,
  total: number,
  windowSize = SCENE_WINDOW_SIZE,
) {
  const maxStart = Math.max(total - windowSize, 0);
  return Math.max(0, Math.min(value, maxStart));
}

function buildSceneHintLines(sceneText: string) {
  const lines: string[] = [];
  if (/(清晨|早晨|晨光|日出)/.test(sceneText)) {
    lines.push("时间氛围：清晨暖光、空气感、自然肤色。");
  } else if (/(夜|夜晚|深夜|黄昏|傍晚|霓虹)/.test(sceneText)) {
    lines.push("时间氛围：夜景低照度，保留高光层次和人物轮廓。");
  }

  if (/(卧室|客厅|室内|房间|教室|办公室|厨房|书房)/.test(sceneText)) {
    lines.push("空间氛围：室内构图，环境元素与人物关系自然。");
  } else if (/(街道|公园|海边|山|操场|天台|户外|公路)/.test(sceneText)) {
    lines.push("空间氛围：户外景深与层次更明显，增强现场感。");
  }

  if (/(奔跑|跑|走|推门|开门|转身|抬头|回头|拥抱|挥手)/.test(sceneText)) {
    lines.push("动作重点：突出动作瞬间，避免站桩式摆拍。");
  } else if (/(坐|写|阅读|思考|发呆|凝视|对话|倾听)/.test(sceneText)) {
    lines.push("动作重点：细节表情与手部动作自然克制。");
  }

  if (/(坚定|勇气|希望|治愈|温柔|放松|平静|自信)/.test(sceneText)) {
    lines.push("情绪重点：神态自然，不夸张。");
  }
  return lines;
}

function removeLegacyStylePhrase(style?: string) {
  if (!style) return "";
  return style
    .replaceAll(
      "温暖低饱和色调，快剪日常碎片+慢镜头感悟时刻，bgm轻柔转励志，节奏张弛有度",
      "",
    )
    .replace(
      /温暖低饱和色调\s*[，,、;；]?\s*快剪日常碎片\+?慢镜头感悟时刻\s*[，,、;；]?\s*bgm轻柔转励志\s*[，,、;；]?\s*节奏张弛有度/g,
      "",
    )
    .replace(/\s{2,}/g, " ")
    .replace(/^[，,、;；\s]+|[，,、;；\s]+$/g, "")
    .trim();
}

function normalizeKeyframePromptText(prompt?: string | null) {
  if (!prompt) return "";
  return removeLegacyStylePhrase(prompt)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function normalizeClipPromptText(prompt?: string | null) {
  if (!prompt) return "";
  return prompt.replace(/\n{3,}/g, "\n\n").trim();
}

function buildSceneStyle(style: string | undefined, sceneText: string) {
  const sanitizedStyle = removeLegacyStylePhrase(style);
  let sceneStyle = "电影感写实风格";

  if (/(清晨|早晨|晨光|日出)/.test(sceneText)) {
    sceneStyle = "清晨写实电影风，暖光通透，层次柔和";
  } else if (/(夜|夜晚|深夜|黄昏|傍晚|霓虹)/.test(sceneText)) {
    sceneStyle = "夜景电影风，低照度高层次，冷暖对比明确";
  } else if (/(室内|卧室|客厅|书房|办公室|教室)/.test(sceneText)) {
    sceneStyle = "室内叙事写实风，空间关系清晰，人物与环境平衡";
  } else if (/(户外|街道|公园|海边|山|公路|操场)/.test(sceneText)) {
    sceneStyle = "户外电影纪实风，景深自然，环境氛围突出";
  }

  return sanitizedStyle
    ? `${sceneStyle}；融合系列调性：${sanitizedStyle}`
    : sceneStyle;
}

function buildDefaultKeyframePrompt(sceneText: string, style?: string) {
  const sceneHintLines = buildSceneHintLines(sceneText);
  return [
    `风格：${buildSceneStyle(style, sceneText)}`,
    `分镜内容：${sceneText}`,
    "生成要求：角色主体保持与参考图同一人物身份（脸型、五官、发型、年龄感一致）。",
    `场景协调：动作、服装、妆造、道具、机位和光线以当前分镜内容为准，不照搬参考图。${
      sceneHintLines.length > 0 ? `\n${sceneHintLines.join("\n")}` : ""
    }`,
    "背景要求：背景必须根据当前分镜重建，不沿用参考图背景布局与机位。",
    "分镜差异：避免与其他分镜重复同一动作和同款穿搭（除非脚本明确要求）。",
    "画面约束：1080x1920竖屏，禁止字幕、文字、logo、水印与任何可读字符。",
  ].join("\n");
}

type ComposeTemplateId =
  | "motivation"
  | "knowledge"
  | "daily_vlog"
  | "cinematic";
type ComposeTransitionType = "cut" | "fade" | "smoothleft" | "circleopen";
type ComposeSubtitleStyle = "cinematic" | "minimal" | "headline";
type ComposeBgmPreset = "uplift" | "focus" | "calm";

type ComposeTemplateOption = {
  id: ComposeTemplateId;
  title: string;
  description: string;
  transitionType: ComposeTransitionType;
  transitionDurationSec: number;
  subtitleStyle: ComposeSubtitleStyle;
  bgmPreset: ComposeBgmPreset;
  bgmVolume: number;
};

type ComposeTtsVoiceOption = {
  value: string;
  label: string;
};

const COMPOSE_TEMPLATE_OPTIONS: ComposeTemplateOption[] = [
  {
    id: "motivation",
    title: "励志成长（热门）",
    description: "热门励志开场+收束片尾，情绪递进更有张力。",
    transitionType: "fade",
    transitionDurationSec: 0.36,
    subtitleStyle: "headline",
    bgmPreset: "uplift",
    bgmVolume: 0.4,
  },
  {
    id: "knowledge",
    title: "知识表达（热门）",
    description: "热门知识模板，片头钩子更直接，片尾引导收藏。",
    transitionType: "smoothleft",
    transitionDurationSec: 0.28,
    subtitleStyle: "minimal",
    bgmPreset: "focus",
    bgmVolume: 0.34,
  },
  {
    id: "daily_vlog",
    title: "日常Vlog（热门）",
    description: "热门Vlog片头片尾，轻快自然，陪伴感更强。",
    transitionType: "circleopen",
    transitionDurationSec: 0.26,
    subtitleStyle: "cinematic",
    bgmPreset: "calm",
    bgmVolume: 0.36,
  },
  {
    id: "cinematic",
    title: "电影叙事（热门）",
    description: "热门电影感开场与收尾，沉浸氛围更明显。",
    transitionType: "fade",
    transitionDurationSec: 0.45,
    subtitleStyle: "cinematic",
    bgmPreset: "calm",
    bgmVolume: 0.3,
  },
];

const DEFAULT_COMPOSE_TTS_VOICE_OPTIONS: ComposeTtsVoiceOption[] = [
  { value: "female_warm_zh", label: "温暖女声（情感）" },
  { value: "female_story_zh", label: "叙事女声（治愈）" },
  { value: "male_calm_zh", label: "沉稳男声（温厚）" },
  { value: "female_neutral_zh", label: "标准女声" },
  { value: "male_neutral_zh", label: "标准男声" },
];

function recommendComposeTemplate(text: string): ComposeTemplateId {
  if (/(教程|步骤|知识|方法|技巧|干货|科普)/.test(text)) return "knowledge";
  if (/(vlog|日常|生活|记录|一天|随拍|通勤)/i.test(text))
    return "daily_vlog";
  if (/(电影|叙事|氛围|故事|情绪|独白|治愈)/.test(text))
    return "cinematic";
  return "motivation";
}

export function EpisodeStudioWorkbench({ step }: EpisodeStudioWorkbenchProps) {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [episode, setEpisode] = useState<EpisodeDetail | null>(null);
  const [scriptInput, setScriptInput] = useState("");
  const [confirmedScript, setConfirmedScript] = useState("");
  const [composeVoice, setComposeVoice] = useState("female_warm_zh");
  const [composeVoiceOptions, setComposeVoiceOptions] = useState<
    ComposeTtsVoiceOption[]
  >(DEFAULT_COMPOSE_TTS_VOICE_OPTIONS);
  const [composeNarrationMode, setComposeNarrationMode] = useState<
    "tts" | "upload"
  >("tts");
  const [composeNarrationAssetId, setComposeNarrationAssetId] = useState("");
  const [composeNarrationName, setComposeNarrationName] = useState("");
  const [uploadingNarration, setUploadingNarration] = useState(false);
  const [composePreviewMode, setComposePreviewMode] = useState<
    "template" | "final"
  >("final");
  const [composeTimelineSceneIndex, setComposeTimelineSceneIndex] = useState(0);
  const [composeTemplateId, setComposeTemplateId] =
    useState<ComposeTemplateId>("motivation");
  const [composeTransitionType, setComposeTransitionType] =
    useState<ComposeTransitionType>("fade");
  const [composeTransitionDurationSec, setComposeTransitionDurationSec] =
    useState(0.36);
  const [composePlaybackRate, setComposePlaybackRate] = useState(0.9);
  const [composeIntroEnabled, setComposeIntroEnabled] = useState(true);
  const [composeIntroDurationSec, setComposeIntroDurationSec] = useState(1.2);
  const [composeOutroEnabled, setComposeOutroEnabled] = useState(true);
  const [composeOutroDurationSec, setComposeOutroDurationSec] = useState(1.2);
  const [composeSubtitleEnabled, setComposeSubtitleEnabled] = useState(true);
  const [composeSubtitleStyle, setComposeSubtitleStyle] =
    useState<ComposeSubtitleStyle>("headline");
  const [composeSubtitleBottomOffset, setComposeSubtitleBottomOffset] =
    useState(64);
  const [composeBgmEnabled, setComposeBgmEnabled] = useState(true);
  const [composeBgmPreset, setComposeBgmPreset] =
    useState<ComposeBgmPreset>("uplift");
  const [composeBgmVolume, setComposeBgmVolume] = useState(0.4);
  const [composeBgmAssetId, setComposeBgmAssetId] = useState("");
  const [composeBgmName, setComposeBgmName] = useState("");
  const [uploadingBgm, setUploadingBgm] = useState(false);
  const [composeTtsAvailable, setComposeTtsAvailable] = useState(true);
  const [composeTemplateTouched, setComposeTemplateTouched] = useState(false);
  const [job, setJob] = useState<JobTask | null>(null);
  const [jobProgress, setJobProgress] = useState(0);
  const [jobPollCount, setJobPollCount] = useState(0);
  const [jobActionHint, setJobActionHint] = useState("");
  const [requestedStageId, setRequestedStageId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loadingEpisode, setLoadingEpisode] = useState(true);
  const [mediaPreviewUrls, setMediaPreviewUrls] = useState<
    Record<string, string>
  >({});
  const [outputPreviewUrl, setOutputPreviewUrl] = useState("");
  const [templatePreviewUrl, setTemplatePreviewUrl] = useState("");
  const [keyframeSceneCursor, setKeyframeSceneCursor] = useState(0);
  const [clipSceneCursor, setClipSceneCursor] = useState(0);
  const [scenePromptMap, setScenePromptMap] = useState<Record<string, string>>(
    {},
  );
  const [keyframePromptMap, setKeyframePromptMap] = useState<
    Record<string, string>
  >({});
  const [clipPromptMap, setClipPromptMap] = useState<Record<string, string>>(
    {},
  );
  const [confirmingScript, setConfirmingScript] = useState(false);
  const [generatingScenePrompts, setGeneratingScenePrompts] = useState(false);
  const [savingScenePromptId, setSavingScenePromptId] = useState<string | null>(
    null,
  );
  const [regeneratingScenePromptId, setRegeneratingScenePromptId] = useState<
    string | null
  >(null);
  const [confirmingScenePrompts, setConfirmingScenePrompts] = useState(false);
  const [savingKeyframePromptId, setSavingKeyframePromptId] = useState<
    string | null
  >(null);
  const [confirmingKeyframePromptId, setConfirmingKeyframePromptId] = useState<
    string | null
  >(null);
  const [syncingKeyframePrompts, setSyncingKeyframePrompts] = useState(false);
  const [generatingClipPrompts, setGeneratingClipPrompts] = useState(false);
  const [savingClipPromptId, setSavingClipPromptId] = useState<string | null>(
    null,
  );
  const [regeneratingClipPromptId, setRegeneratingClipPromptId] = useState<
    string | null
  >(null);
  const [confirmingClipPromptId, setConfirmingClipPromptId] = useState<
    string | null
  >(null);
  const [syncingClipPrompts, setSyncingClipPrompts] = useState(false);
  const [toastMessage, setToastMessage] = useState("");
  const [seriesCharactersFallback, setSeriesCharactersFallback] = useState<
    SeriesCharacter[]
  >([]);
  const [selectedCharacterIds, setSelectedCharacterIds] = useState<string[]>(
    [],
  );

  const currentStageId = useMemo(() => stageIdFromStep(step), [step]);
  const composeRecommendedTemplate = useMemo(() => {
    const scriptText =
      confirmedScript ||
      episode?.scripts[0]?.confirmedText ||
      episode?.scripts[0]?.rewrittenText ||
      "";
    return recommendComposeTemplate(scriptText);
  }, [confirmedScript, episode?.scripts]);
  const selectedComposeTemplate = useMemo(
    () =>
      COMPOSE_TEMPLATE_OPTIONS.find((item) => item.id === composeTemplateId) ??
      COMPOSE_TEMPLATE_OPTIONS[0],
    [composeTemplateId],
  );
  const composeVoiceSelectOptions = useMemo(() => {
    const options = [...composeVoiceOptions];
    if (!options.some((item) => item.value === composeVoice)) {
      options.unshift({
        value: composeVoice,
        label: `自定义音色（${composeVoice}）`,
      });
    }
    return options;
  }, [composeVoice, composeVoiceOptions]);
  const composeVoiceLabel = useMemo(() => {
    return (
      composeVoiceSelectOptions.find((item) => item.value === composeVoice)
        ?.label ?? composeVoice
    );
  }, [composeVoice, composeVoiceSelectOptions]);
  const scenePromptConfirmToastKey = `studio:scene-prompts-confirmed:${id}`;

  function isRunningStatus(status?: string) {
    return status === "PENDING" || status === "RUNNING";
  }

  const isJobRunning = isRunningStatus(job?.status);

  function inferStageFromPath(path: string) {
    if (path.includes("/script/generate")) return "stage-script";
    if (path.includes("/scenes/keyframes/generate")) return "stage-keyframe";
    if (path.includes("/scenes/clips/generate")) return "stage-clip";
    if (path.includes("/compose")) return "stage-compose";
    return null;
  }

  function inferActionHintFromStage(stageId: string | null) {
    if (stageId === "stage-script") return "正在生成并改写视频脚本";
    if (stageId === "stage-keyframe") return "正在批量生成分镜关键帧";
    if (stageId === "stage-clip") return "正在批量生成分镜视频分片";
    if (stageId === "stage-compose") return "正在执行剪辑合成";
    return "任务执行中";
  }

  function stageFromJobType(type?: string) {
    if (type === "SCRIPT_GENERATION") return "stage-script";
    if (type === "KEYFRAME_GENERATION") return "stage-keyframe";
    if (type === "CLIP_GENERATION") return "stage-clip";
    if (type === "COMPOSITION") return "stage-compose";
    return requestedStageId;
  }

  function statusText(status: string) {
    if (status === "PENDING") return "排队中";
    if (status === "RUNNING") return "运行中";
    if (status === "SUCCEEDED") return "已完成";
    if (status === "FAILED") return "失败";
    if (status === "CANCELED") return "已取消";
    return status;
  }

  function statusClass(status: string) {
    if (status === "FAILED") return "status-pill error";
    if (status === "PENDING" || status === "RUNNING") return "status-pill warn";
    return "status-pill";
  }

  function formatDuration(seconds: number) {
    const safe = Math.max(0, Math.round(seconds));
    const minute = Math.floor(safe / 60);
    const second = safe % 60;
    return `${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`;
  }

  function isPreviewComposition(item: EpisodeDetail["compositions"][number]) {
    const transition = item.transitionConfig;
    if (!transition || typeof transition !== "object") return false;
    return transition.previewOnly === true;
  }

  function selectComposeTemplate(template: ComposeTemplateOption) {
    setComposeTemplateId(template.id);
    setComposeTransitionType(template.transitionType);
    setComposeTransitionDurationSec(template.transitionDurationSec);
    setComposeSubtitleStyle(template.subtitleStyle);
    setComposeBgmPreset(template.bgmPreset);
    setComposeBgmVolume(template.bgmVolume);
    setComposeTemplateTouched(true);
  }

  async function uploadNarrationAudio(file: File) {
    const token = getToken();
    if (!token) {
      setError("登录状态已失效，请重新登录");
      router.replace("/login");
      return;
    }

    setError("");
    setUploadingNarration(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("mediaType", "AUDIO");
      form.append("folder", "narration");

      const response = await fetch(`${API_BASE_URL}/media/upload`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`${response.status} ${response.statusText}: ${text}`);
      }
      const uploaded = (await response.json()) as {
        id: string;
      };
      if (!uploaded.id) {
        throw new Error("上传成功但未返回可用音频资源ID");
      }
      setComposeNarrationAssetId(uploaded.id);
      setComposeNarrationName(file.name);
      setComposeNarrationMode("upload");
    } catch (err) {
      setError(resolveErrorMessage(err, "旁白音频上传失败"));
    } finally {
      setUploadingNarration(false);
    }
  }

  async function uploadBgmAudio(file: File) {
    const token = getToken();
    if (!token) {
      setError("登录状态已失效，请重新登录");
      router.replace("/login");
      return;
    }

    setError("");
    setUploadingBgm(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("mediaType", "AUDIO");
      form.append("folder", "bgm");

      const response = await fetch(`${API_BASE_URL}/media/upload`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`${response.status} ${response.statusText}: ${text}`);
      }
      const uploaded = (await response.json()) as {
        id: string;
      };
      if (!uploaded.id) {
        throw new Error("上传成功但未返回可用音频资源ID");
      }
      setComposeBgmAssetId(uploaded.id);
      setComposeBgmName(file.name);
      setComposeBgmEnabled(true);
    } catch (err) {
      setError(resolveErrorMessage(err, "背景音乐上传失败"));
    } finally {
      setUploadingBgm(false);
    }
  }

  function buildComposePayload(previewOnly: boolean) {
    return {
      narrationMode: composeNarrationMode,
      narrationAssetId:
        composeNarrationMode === "upload"
          ? composeNarrationAssetId || undefined
          : undefined,
      voice: composeVoice,
      previewOnly,
      previewDurationSec: previewOnly ? 4 : undefined,
      transitionConfig: {
        templateId: composeTemplateId,
        transitionType: composeTransitionType,
        transitionDurationSec: composeTransitionDurationSec,
        playbackRate: composePlaybackRate,
        introEnabled: composeIntroEnabled,
        introDurationSec: composeIntroDurationSec,
        outroEnabled: composeOutroEnabled,
        outroDurationSec: composeOutroDurationSec,
        bgmEnabled: composeBgmEnabled,
        bgmPreset: composeBgmPreset,
        bgmVolume: composeBgmVolume,
        bgmAssetId: composeBgmAssetId || undefined,
      },
      subtitleConfig: {
        enabled: composeSubtitleEnabled,
        style: composeSubtitleStyle,
        bottomOffset: composeSubtitleBottomOffset,
      },
    };
  }

  function ensureComposeNarrationReady() {
    if (composeNarrationMode === "tts" && !composeTtsAvailable) {
      setComposeNarrationMode("upload");
      setError("当前环境未配置 TTS，请切换为“上传音频”并上传旁白后再重试");
      return false;
    }
    if (composeNarrationMode === "upload" && !composeNarrationAssetId) {
      setError("请先上传旁白音频后再生成成片");
      return false;
    }
    return true;
  }

  function resolveErrorMessage(err: unknown, fallback: string) {
    if (err instanceof Error) {
      if (err.message.startsWith("401")) {
        router.replace("/login");
        return "登录状态已失效，请重新登录";
      }
      if (
        err.message.includes("Missing env: DOUBAO_TTS_ENDPOINT") ||
        err.message.includes("未配置 TTS")
      ) {
        setComposeNarrationMode("upload");
        return "当前环境未配置 TTS，请切换为“上传音频”并上传旁白后再重试";
      }
      return err.message;
    }
    return fallback;
  }

  async function loadComposeCapabilities() {
    try {
      const capability = await apiRequest<{
        ttsAvailable?: boolean;
        ttsProviders?: string[];
        preferredTtsProvider?: string | null;
        voiceOptions?: ComposeTtsVoiceOption[];
      }>(
        `/episodes/compose/capabilities`,
      );
      setComposeTtsAvailable(capability.ttsAvailable !== false);
      if (Array.isArray(capability.voiceOptions) && capability.voiceOptions.length > 0) {
        setComposeVoiceOptions(capability.voiceOptions);
        const allowed = new Set(capability.voiceOptions.map((item) => item.value));
        if (!allowed.has(composeVoice)) {
          setComposeVoice(capability.voiceOptions[0].value);
        }
      } else {
        setComposeVoiceOptions(DEFAULT_COMPOSE_TTS_VOICE_OPTIONS);
      }
      if (capability.ttsAvailable === false) {
        if (composeNarrationMode === "tts") {
          setComposeNarrationMode("upload");
        }
        setError((prev) =>
          prev?.trim()
            ? prev
            : "当前环境未配置 TTS，请选择“上传音频”并上传旁白后生成成片。",
        );
      }
    } catch {
      setComposeTtsAvailable(true);
      setComposeVoiceOptions(DEFAULT_COMPOSE_TTS_VOICE_OPTIONS);
    }
  }

  async function loadEpisode() {
    setLoadingEpisode(true);
    try {
      const data = await apiRequest<EpisodeDetail>(`/episodes/${id}`);
      setEpisode(data);
      if (data.scripts[0]?.confirmedText) {
        setConfirmedScript(data.scripts[0].confirmedText);
      } else if (data.scripts[0]?.rewrittenText) {
        setConfirmedScript(data.scripts[0].rewrittenText);
      }
      setError("");
    } catch (err) {
      setError(resolveErrorMessage(err, "加载失败"));
    } finally {
      setLoadingEpisode(false);
    }
  }

  async function checkJob(jobId: string) {
    const detail = await apiRequest<JobTask>(`/jobs/${jobId}`);
    setJob(detail);
    setJobPollCount((count) => count + 1);
    if (detail.status === "SUCCEEDED" || detail.status === "FAILED") {
      setJobProgress(100);
      setRequestedStageId(stageFromJobType(detail.type));
      await loadEpisode();
    }
  }

  async function trigger(path: string, body?: Record<string, unknown>) {
    if (isJobRunning) return;
    setError("");
    try {
      const stageId = inferStageFromPath(path);
      const result = await apiRequest<JobTask>(path, {
        method: "POST",
        body: JSON.stringify(body ?? {}),
      });
      setRequestedStageId(stageId);
      setJobActionHint(inferActionHintFromStage(stageId));
      setJobPollCount(0);
      setJobProgress(8);
      setJob({
        id: result.id,
        status: result.status ?? "PENDING",
        type: result.type,
        retryCount: result.retryCount,
        maxRetries: result.maxRetries,
      });
    } catch (err) {
      setError(resolveErrorMessage(err, "触发任务失败"));
    }
  }

  useEffect(() => {
    loadEpisode();
    loadComposeCapabilities();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (composeTemplateTouched) return;
    const nextTemplate = COMPOSE_TEMPLATE_OPTIONS.find(
      (item) => item.id === composeRecommendedTemplate,
    );
    if (!nextTemplate) return;
    setComposeTemplateId(nextTemplate.id);
    setComposeTransitionType(nextTemplate.transitionType);
    setComposeTransitionDurationSec(nextTemplate.transitionDurationSec);
    setComposeSubtitleStyle(nextTemplate.subtitleStyle);
    setComposeBgmPreset(nextTemplate.bgmPreset);
    setComposeBgmVolume(nextTemplate.bgmVolume);
  }, [composeRecommendedTemplate, composeTemplateTouched]);

  useEffect(() => {
    setSeriesCharactersFallback([]);
    setSelectedCharacterIds([]);
    setComposeTemplateTouched(false);
    setComposePreviewMode("final");
    setComposeTimelineSceneIndex(0);
    setComposeNarrationMode("tts");
    setComposeVoice("female_warm_zh");
    setComposeNarrationAssetId("");
    setComposeNarrationName("");
    setComposePlaybackRate(0.9);
    setComposeIntroEnabled(true);
    setComposeIntroDurationSec(1.2);
    setComposeOutroEnabled(true);
    setComposeOutroDurationSec(1.2);
    setComposeSubtitleBottomOffset(64);
    setComposeBgmAssetId("");
    setComposeBgmName("");
    setTemplatePreviewUrl("");
  }, [id]);

  useEffect(() => {
    if (!episode?.series?.id) return;
    const episodeCharacters = episode.series.characters ?? [];
    if (episodeCharacters.length > 0) {
      setSeriesCharactersFallback(episodeCharacters);
      return;
    }

    let canceled = false;
    apiRequest<{ characters?: SeriesCharacter[] }>(
      `/series/${episode.series.id}`,
    )
      .then((seriesDetail) => {
        if (canceled) return;
        setSeriesCharactersFallback(seriesDetail.characters ?? []);
      })
      .catch(() => {
        if (canceled) return;
        setSeriesCharactersFallback([]);
      });

    return () => {
      canceled = true;
    };
  }, [episode?.series?.id, episode?.series?.characters]);

  useEffect(() => {
    const mergedCharacters =
      (episode?.series?.characters?.length
        ? episode.series.characters
        : seriesCharactersFallback) ?? [];
    if (mergedCharacters.length === 0) {
      if (selectedCharacterIds.length > 0) {
        setSelectedCharacterIds([]);
      }
      return;
    }
    const validIds = new Set(mergedCharacters.map((item) => item.id));
    const next = selectedCharacterIds.filter((item) => validIds.has(item));
    if (next.length !== selectedCharacterIds.length) {
      setSelectedCharacterIds(next);
    }
  }, [
    episode?.series?.characters,
    seriesCharactersFallback,
    selectedCharacterIds,
  ]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const message = window.sessionStorage.getItem(scenePromptConfirmToastKey);
    if (!message) return;
    setToastMessage(message);
    window.sessionStorage.removeItem(scenePromptConfirmToastKey);
  }, [scenePromptConfirmToastKey]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(""), 2800);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
    if (!job?.id) return;
    const timer = setInterval(() => {
      checkJob(job.id).catch((err) => {
        setError(resolveErrorMessage(err, "任务状态查询失败"));
      });
    }, 2000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id]);

  useEffect(() => {
    if (!job || !isRunningStatus(job.status)) return;
    const timer = setInterval(() => {
      setJobProgress((prev) => {
        const cap = job.status === "PENDING" ? 35 : 92;
        if (prev >= cap) return prev;
        const delta = job.status === "PENDING" ? 1.6 : 2.4;
        return Math.min(cap, prev + delta);
      });
    }, 900);
    return () => clearInterval(timer);
  }, [job?.id, job?.status]);

  useEffect(() => {
    if (!episode) return;
    const episodeCharacters = episode.series?.characters ?? [];
    const effectiveCharacters =
      episodeCharacters.length > 0
        ? episodeCharacters
        : seriesCharactersFallback;
    const medias = episode.scenes
      .flatMap((scene) => [scene.keyframes[0]?.media, scene.clips[0]?.media])
      .filter((media): media is MediaPreview => Boolean(media));
    const characterMedias = effectiveCharacters
      .map((character) => character.imageAsset)
      .filter((media): media is MediaPreview => Boolean(media));
    const allMedias = [...medias, ...characterMedias];
    const unresolved = allMedias.filter((media) => !mediaPreviewUrls[media.id]);
    if (unresolved.length === 0) return;

    let canceled = false;
    Promise.all(
      unresolved.map(async (media) => {
        if (media.bucket === "external") {
          return [media.id, media.objectKey] as const;
        }
        const signed = await apiRequest<{ url: string }>(
          `/media/${media.id}/presigned-url`,
        );
        return [media.id, signed.url] as const;
      }),
    )
      .then((entries) => {
        if (canceled) return;
        setMediaPreviewUrls((prev) => ({
          ...prev,
          ...Object.fromEntries(entries),
        }));
      })
      .catch((err) => {
        if (canceled) return;
        setError(resolveErrorMessage(err, "媒体预览地址获取失败"));
      });

    return () => {
      canceled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episode, seriesCharactersFallback]);

  const latestOutputMediaId = episode?.compositions.find(
    (item) => item.output?.id && !isPreviewComposition(item),
  )?.output?.id;
  const latestTemplatePreviewMediaId = episode?.compositions.find(
    (item) => item.output?.id && isPreviewComposition(item),
  )?.output?.id;
  const composeScenes = episode?.scenes ?? [];
  const composePlaybackRateSafe = Math.max(0.72, Math.min(1.25, composePlaybackRate));
  const resolveRenderSceneDurationSec = (sceneDurationSec?: number) => {
    const sourceDuration =
      sceneDurationSec && Number.isFinite(sceneDurationSec)
        ? Math.max(2.5, sceneDurationSec)
        : 4;
    return Math.max(1.8, sourceDuration / composePlaybackRateSafe);
  };
  const activeComposeScene =
    composeScenes[composeTimelineSceneIndex] ?? composeScenes[0] ?? null;
  const activeComposeSceneDuration = resolveRenderSceneDurationSec(
    activeComposeScene?.durationSec,
  );
  const composeTotalDurationSec = composeScenes.reduce((sum, scene) => {
    const duration = resolveRenderSceneDurationSec(scene.durationSec);
    return sum + duration;
  }, 0);
  const composeBoundaryDurationSec =
    (composeIntroEnabled ? composeIntroDurationSec : 0) +
    (composeOutroEnabled ? composeOutroDurationSec : 0);
  const composeEstimatedDurationSec =
    composeTotalDurationSec + composeBoundaryDurationSec;
  const composeSceneRateVisuals = composeScenes.map((scene) => {
    const sourceDurationSec =
      scene.durationSec && Number.isFinite(scene.durationSec)
        ? Math.max(2.5, scene.durationSec)
        : 4;
    const renderDurationSec = resolveRenderSceneDurationSec(scene.durationSec);
    const deltaSec = renderDurationSec - sourceDurationSec;
    const speedState =
      composePlaybackRateSafe < 0.99
        ? "slow"
        : composePlaybackRateSafe > 1.01
          ? "fast"
          : "normal";
    const speedLabel =
      speedState === "slow"
        ? "慢放"
        : speedState === "fast"
          ? "加速"
          : "原速";
    const meterPercent = Math.max(
      0,
      Math.min(100, ((composePlaybackRateSafe - 0.72) / (1.25 - 0.72)) * 100),
    );
    return {
      sceneId: scene.id,
      sceneIndex: scene.sceneIndex,
      sourceDurationSec,
      renderDurationSec,
      deltaSec,
      speedState,
      speedLabel,
      meterPercent,
    };
  });

  useEffect(() => {
    if (!latestOutputMediaId) {
      setOutputPreviewUrl("");
      return;
    }
    let canceled = false;
    apiRequest<{ url: string }>(`/media/${latestOutputMediaId}/presigned-url`)
      .then((res) => {
        if (canceled) return;
        setOutputPreviewUrl(res.url);
      })
      .catch(() => {
        if (canceled) return;
        setOutputPreviewUrl("");
      });
    return () => {
      canceled = true;
    };
  }, [latestOutputMediaId]);

  useEffect(() => {
    if (composeScenes.length === 0) {
      setComposeTimelineSceneIndex(0);
      return;
    }
    if (composeTimelineSceneIndex > composeScenes.length - 1) {
      setComposeTimelineSceneIndex(composeScenes.length - 1);
    }
  }, [composeScenes.length, composeTimelineSceneIndex]);

  useEffect(() => {
    if (!latestTemplatePreviewMediaId) {
      setTemplatePreviewUrl("");
      return;
    }
    let canceled = false;
    apiRequest<{ url: string }>(
      `/media/${latestTemplatePreviewMediaId}/presigned-url`,
    )
      .then((res) => {
        if (canceled) return;
        setTemplatePreviewUrl(res.url);
      })
      .catch(() => {
        if (canceled) return;
        setTemplatePreviewUrl("");
      });
    return () => {
      canceled = true;
    };
  }, [latestTemplatePreviewMediaId]);

  function applyScenePromptResponse(payload: ScenePromptResponse) {
    const map = Object.fromEntries(
      payload.scenes.map((scene) => [
        scene.id,
        normalizeKeyframePromptText(scene.keyframePrompt),
      ]),
    );
    setScenePromptMap((prev) => ({ ...prev, ...map }));
    setKeyframePromptMap((prev) => ({ ...prev, ...map }));
  }

  async function generateScenePrompts(forceRegenerate = false) {
    if (generatingScenePrompts) return;
    setError("");
    setGeneratingScenePrompts(true);
    try {
      const result = await apiRequest<ScenePromptResponse>(
        `/episodes/${id}/scenes/prompts/generate`,
        {
          method: "POST",
          body: JSON.stringify({ forceRegenerate }),
        },
      );
      applyScenePromptResponse(result);
      await loadEpisode();
      return result;
    } catch (err) {
      setError(resolveErrorMessage(err, "分镜关键帧提示语生成失败"));
      return null;
    } finally {
      setGeneratingScenePrompts(false);
    }
  }

  async function saveScenePrompt(sceneId: string) {
    if (savingScenePromptId) return;
    const prompt = normalizeKeyframePromptText(scenePromptMap[sceneId]);
    if (!prompt) {
      setError("关键帧提示语不能为空，请补充后再保存");
      return;
    }
    setError("");
    setSavingScenePromptId(sceneId);
    try {
      const updated = await apiRequest<ScenePromptPayload>(
        `/scenes/${sceneId}/prompt`,
        {
          method: "PUT",
          body: JSON.stringify({ prompt }),
        },
      );
      const normalized = normalizeKeyframePromptText(updated.keyframePrompt);
      setScenePromptMap((prev) => ({ ...prev, [sceneId]: normalized }));
      setKeyframePromptMap((prev) => ({ ...prev, [sceneId]: normalized }));
      await loadEpisode();
    } catch (err) {
      setError(resolveErrorMessage(err, "分镜提示语保存失败"));
    } finally {
      setSavingScenePromptId(null);
    }
  }

  async function regenerateScenePrompt(sceneId: string) {
    if (regeneratingScenePromptId) return;
    setError("");
    setRegeneratingScenePromptId(sceneId);
    try {
      const updated = await apiRequest<ScenePromptPayload>(
        `/scenes/${sceneId}/prompt`,
        {
          method: "PUT",
          body: JSON.stringify({ regenerate: true }),
        },
      );
      const normalized = normalizeKeyframePromptText(updated.keyframePrompt);
      setScenePromptMap((prev) => ({ ...prev, [sceneId]: normalized }));
      setKeyframePromptMap((prev) => ({ ...prev, [sceneId]: normalized }));
      await loadEpisode();
    } catch (err) {
      setError(resolveErrorMessage(err, "分镜提示语重新生成失败"));
    } finally {
      setRegeneratingScenePromptId(null);
    }
  }

  async function confirmScenePromptsAndGoNext() {
    if (!episode || confirmingScenePrompts) return;
    const prompts = episode.scenes.map((scene) => ({
      sceneId: scene.id,
      prompt: normalizeKeyframePromptText(
        scenePromptMap[scene.id] ?? scene.keyframePrompt ?? "",
      ),
    }));
    const hasEmptyPrompt = prompts.some((item) => !item.prompt);
    if (hasEmptyPrompt) {
      setError("请先补齐并保存所有分镜关键帧提示语后再确认");
      return;
    }
    setError("");
    setConfirmingScenePrompts(true);
    try {
      await apiRequest(`/episodes/${id}/scenes/prompts/confirm`, {
        method: "PUT",
        body: JSON.stringify({ prompts }),
      });
      await loadEpisode();
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem(
          scenePromptConfirmToastKey,
          "分镜关键帧提示语确认成功，已进入第二步",
        );
      }
      router.push(stepRoute(id, "keyframes"));
    } catch (err) {
      setError(resolveErrorMessage(err, "分镜提示语确认失败"));
    } finally {
      setConfirmingScenePrompts(false);
    }
  }

  function buildKeyframePromptConfirmPayload() {
    if (!episode) return [];
    return episode.scenes.map((scene) => ({
      sceneId: scene.id,
      prompt: normalizeKeyframePromptText(
        keyframePromptMap[scene.id] ?? scene.keyframePrompt ?? "",
      ),
    }));
  }

  async function syncAndConfirmKeyframePrompts() {
    const prompts = buildKeyframePromptConfirmPayload();
    if (prompts.length === 0) {
      setError("暂无可确认的分镜提示语，请先完成第一步");
      return false;
    }
    if (prompts.some((item) => !item.prompt)) {
      setError("存在空的关键帧提示语，请先补齐后再继续");
      return false;
    }
    setError("");
    setSyncingKeyframePrompts(true);
    try {
      await apiRequest(`/episodes/${id}/scenes/prompts/confirm`, {
        method: "PUT",
        body: JSON.stringify({ prompts }),
      });
      await loadEpisode();
      return true;
    } catch (err) {
      setError(resolveErrorMessage(err, "关键帧提示语同步确认失败"));
      return false;
    } finally {
      setSyncingKeyframePrompts(false);
    }
  }

  async function saveKeyframePrompt(sceneId: string, confirmAfterSave = false) {
    const normalizedPrompt = normalizeKeyframePromptText(
      keyframePromptMap[sceneId],
    );
    if (!normalizedPrompt) {
      setError("关键帧提示语不能为空，请补充后再保存");
      return;
    }
    setError("");
    if (confirmAfterSave) {
      setConfirmingKeyframePromptId(sceneId);
    } else {
      setSavingKeyframePromptId(sceneId);
    }

    try {
      await apiRequest(`/scenes/${sceneId}/prompt`, {
        method: "PUT",
        body: JSON.stringify({ prompt: normalizedPrompt }),
      });
      setKeyframePromptMap((prev) => ({
        ...prev,
        [sceneId]: normalizedPrompt,
      }));

      if (confirmAfterSave) {
        const confirmed = await syncAndConfirmKeyframePrompts();
        if (!confirmed) return;
        setToastMessage("分镜提示语已确认，可直接用于关键帧生成");
      } else {
        await loadEpisode();
        setToastMessage("分镜提示语已保存");
      }
    } catch (err) {
      setError(resolveErrorMessage(err, "关键帧提示语保存失败"));
    } finally {
      setSavingKeyframePromptId(null);
      setConfirmingKeyframePromptId(null);
    }
  }

  async function handleBatchGenerateKeyframes() {
    if (isJobRunning || syncingKeyframePrompts) return;
    const synced = await syncAndConfirmKeyframePrompts();
    if (!synced) return;

    await trigger(`/episodes/${id}/scenes/keyframes/generate`, {
      selectedCharacterIds: requiresCharacterSelection
        ? selectedCharacterIds
        : undefined,
    });
  }

  function applyClipPromptResponse(payload: ClipPromptResponse) {
    const map = Object.fromEntries(
      payload.scenes.map((scene) => [
        scene.id,
        normalizeClipPromptText(scene.clipPrompt),
      ]),
    );
    setClipPromptMap((prev) => ({ ...prev, ...map }));
  }

  function buildClipPromptConfirmPayload() {
    if (!episode) return [];
    return episode.scenes.map((scene) => ({
      sceneId: scene.id,
      prompt: normalizeClipPromptText(
        clipPromptMap[scene.id] ?? scene.clipPrompt ?? "",
      ),
    }));
  }

  async function generateClipPrompts(forceRegenerate = false) {
    if (generatingClipPrompts) return null;
    setError("");
    setGeneratingClipPrompts(true);
    try {
      const result = await apiRequest<ClipPromptResponse>(
        `/episodes/${id}/scenes/clips/prompts/generate`,
        {
          method: "POST",
          body: JSON.stringify({ forceRegenerate }),
        },
      );
      applyClipPromptResponse(result);
      await loadEpisode();
      return result;
    } catch (err) {
      setError(resolveErrorMessage(err, "分镜视频提示语生成失败"));
      return null;
    } finally {
      setGeneratingClipPrompts(false);
    }
  }

  async function syncAndConfirmClipPrompts() {
    const prompts = buildClipPromptConfirmPayload();
    if (prompts.length === 0) {
      setError("暂无可确认的视频提示语，请先生成分镜视频提示语");
      return false;
    }
    if (prompts.some((item) => !item.prompt)) {
      setError("存在空的视频提示语，请先补齐后再继续");
      return false;
    }
    setError("");
    setSyncingClipPrompts(true);
    try {
      await apiRequest(`/episodes/${id}/scenes/clips/prompts/confirm`, {
        method: "PUT",
        body: JSON.stringify({ prompts }),
      });
      await loadEpisode();
      return true;
    } catch (err) {
      setError(resolveErrorMessage(err, "视频提示语同步确认失败"));
      return false;
    } finally {
      setSyncingClipPrompts(false);
    }
  }

  async function saveClipPrompt(sceneId: string, confirmAfterSave = false) {
    const normalizedPrompt = normalizeClipPromptText(clipPromptMap[sceneId]);
    if (!normalizedPrompt) {
      setError("视频提示语不能为空，请补充后再保存");
      return;
    }
    setError("");
    if (confirmAfterSave) {
      setConfirmingClipPromptId(sceneId);
    } else {
      setSavingClipPromptId(sceneId);
    }

    try {
      await apiRequest(`/scenes/${sceneId}/clip-prompt`, {
        method: "PUT",
        body: JSON.stringify({ prompt: normalizedPrompt }),
      });
      setClipPromptMap((prev) => ({
        ...prev,
        [sceneId]: normalizedPrompt,
      }));

      if (confirmAfterSave) {
        const confirmed = await syncAndConfirmClipPrompts();
        if (!confirmed) return;
        setToastMessage("该分镜视频提示语已确认");
      } else {
        await loadEpisode();
        setToastMessage("视频提示语已保存");
      }
    } catch (err) {
      setError(resolveErrorMessage(err, "视频提示语保存失败"));
    } finally {
      setSavingClipPromptId(null);
      setConfirmingClipPromptId(null);
    }
  }

  async function regenerateClipPrompt(sceneId: string) {
    if (regeneratingClipPromptId) return;
    setError("");
    setRegeneratingClipPromptId(sceneId);
    try {
      const updated = await apiRequest<ClipPromptPayload>(
        `/scenes/${sceneId}/clip-prompt`,
        {
          method: "PUT",
          body: JSON.stringify({ regenerate: true }),
        },
      );
      const normalized = normalizeClipPromptText(updated.clipPrompt);
      setClipPromptMap((prev) => ({ ...prev, [sceneId]: normalized }));
      await loadEpisode();
    } catch (err) {
      setError(resolveErrorMessage(err, "视频提示语重新生成失败"));
    } finally {
      setRegeneratingClipPromptId(null);
    }
  }

  async function handleBatchGenerateClips() {
    if (isJobRunning || syncingClipPrompts) return;
    const synced = await syncAndConfirmClipPrompts();
    if (!synced) return;
    await trigger(`/episodes/${id}/scenes/clips/generate`);
  }

  async function confirmScript(event: FormEvent) {
    event.preventDefault();
    if (confirmingScript) return;
    setError("");
    setConfirmingScript(true);
    try {
      await apiRequest(`/episodes/${id}/script/confirm`, {
        method: "PUT",
        body: JSON.stringify({ confirmedText: confirmedScript }),
      });
      const prompts = await generateScenePrompts(true);
      if (!prompts) {
        setToastMessage("脚本确认成功，请手动点击“一键生成分镜提示语”继续");
        return;
      }
      setToastMessage("脚本确认成功，请逐条确认分镜关键帧提示语后进入下一步");
    } catch (err) {
      setError(resolveErrorMessage(err, "脚本确认失败"));
    } finally {
      setConfirmingScript(false);
    }
  }

  async function regenerateKeyframe(sceneId: string, prompt?: string) {
    const normalizedPrompt = normalizeKeyframePromptText(prompt);
    if (normalizedPrompt) {
      setKeyframePromptMap((prev) => ({
        ...prev,
        [sceneId]: normalizedPrompt,
      }));
    }

    async function requestRegenerate() {
      return apiRequest(`/scenes/${sceneId}/keyframe`, {
        method: "PUT",
        body: JSON.stringify({
          prompt: normalizedPrompt || undefined,
        }),
      });
    }

    try {
      await requestRegenerate();
      await loadEpisode();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "关键帧优化失败";
      if (
        message.includes("运行中的批量关键帧任务") &&
        typeof window !== "undefined"
      ) {
        setToastMessage("检测到批量任务占用，正在取消并自动重试当前分镜...");
        await new Promise((resolve) => window.setTimeout(resolve, 2500));
        try {
          await requestRegenerate();
          await loadEpisode();
          setToastMessage("当前分镜关键帧已重新生成");
          return;
        } catch (retryError) {
          setError(resolveErrorMessage(retryError, "关键帧优化失败"));
          return;
        }
      }
      setError(resolveErrorMessage(err, "关键帧优化失败"));
    }
  }

  async function regenerateClip(sceneId: string, prompt?: string) {
    try {
      await apiRequest(`/scenes/${sceneId}/clip`, {
        method: "PUT",
        body: JSON.stringify({ prompt: prompt?.trim() || undefined }),
      });
      await loadEpisode();
    } catch (err) {
      setError(resolveErrorMessage(err, "视频分片优化失败"));
    }
  }

  async function confirmCompose() {
    try {
      await apiRequest(`/episodes/${id}/compose/confirm`, {
        method: "PUT",
        body: JSON.stringify({}),
      });
      await loadEpisode();
    } catch (err) {
      setError(resolveErrorMessage(err, "成片确认失败"));
    }
  }

  const getMediaUrl = (media?: MediaPreview | null) => {
    if (!media) return "";
    return (
      mediaPreviewUrls[media.id] ??
      (media.bucket === "external" ? media.objectKey : "")
    );
  };
  const activeComposeKeyframeUrl = activeComposeScene?.keyframes[0]?.media
    ? getMediaUrl(activeComposeScene.keyframes[0].media)
    : "";
  const activeComposeClipUrl = activeComposeScene?.clips[0]?.media
    ? getMediaUrl(activeComposeScene.clips[0].media)
    : "";

  const getCharacterReferenceUrl = (character: SeriesCharacter) => {
    const media = character.imageAsset;
    if (media?.id && mediaPreviewUrls[media.id]) {
      return mediaPreviewUrls[media.id];
    }
    if (media?.bucket === "external") {
      return media.objectKey;
    }
    return character.referenceImageUrl ?? "";
  };

  const isPlaceholderClipMedia = (
    media?: MediaPreview | null,
    resolvedUrl?: string,
  ) => {
    if (!media) return false;
    const raw = `${media.objectKey || ""} ${resolvedUrl || ""}`.toLowerCase();
    const provider = (media.provider ?? "").toLowerCase();
    return (
      provider === "fallback" ||
      raw.includes("samplelib.com/lib/preview/mp4/sample-5s.mp4")
    );
  };

  useEffect(() => {
    if (!episode) return;
    setKeyframeSceneCursor((prev) =>
      clampWindowStart(prev, episode.scenes.length),
    );
    setClipSceneCursor((prev) => clampWindowStart(prev, episode.scenes.length));
    setScenePromptMap((prev) => {
      const next: Record<string, string> = {};
      for (const scene of episode.scenes) {
        const serverPrompt = normalizeKeyframePromptText(scene.keyframePrompt);
        const cachedPrompt = normalizeKeyframePromptText(prev[scene.id]);
        next[scene.id] = serverPrompt || cachedPrompt;
      }
      return next;
    });
    setKeyframePromptMap((prev) => {
      const next: Record<string, string> = {};
      for (const scene of episode.scenes) {
        const defaultPrompt = buildDefaultKeyframePrompt(
          scene.scriptText,
          episode.series?.style,
        );
        const scenePrompt = normalizeKeyframePromptText(scene.keyframePrompt);
        const latestPrompt = normalizeKeyframePromptText(
          scene.keyframes[0]?.prompt,
        );
        const cachedPrompt = normalizeKeyframePromptText(prev[scene.id]);
        next[scene.id] =
          scenePrompt || latestPrompt || cachedPrompt || defaultPrompt;
      }
      return next;
    });
    setClipPromptMap((prev) => {
      const next: Record<string, string> = {};
      for (const scene of episode.scenes) {
        next[scene.id] =
          normalizeClipPromptText(scene.clipPrompt) ||
          normalizeClipPromptText(prev[scene.id]) ||
          normalizeClipPromptText(scene.clips[0]?.prompt) ||
          "";
      }
      return next;
    });
  }, [episode]);

  const keyframeScenes = episode?.scenes ?? [];
  const clipScenes = episode?.scenes ?? [];
  const hasScriptText = Boolean(
    episode?.scripts?.[0]?.confirmedText ||
    episode?.scripts?.[0]?.rewrittenText,
  );
  const hasScenes = keyframeScenes.length > 0;
  const scenePromptsAllConfirmed =
    hasScenes &&
    keyframeScenes.every(
      (scene) =>
        Boolean(scene.keyframePromptConfirmed) &&
        Boolean(normalizeKeyframePromptText(scene.keyframePrompt)),
    );
  const keyframePromptsReadyForGeneration =
    hasScenes &&
    keyframeScenes.every((scene) =>
      Boolean(
        normalizeKeyframePromptText(
          keyframePromptMap[scene.id] ?? scene.keyframePrompt ?? "",
        ),
      ),
    );
  const canConfirmScenePrompts =
    !isJobRunning &&
    !confirmingScenePrompts &&
    hasScenes &&
    keyframeScenes.every((scene) =>
      Boolean(
        normalizeKeyframePromptText(
          scenePromptMap[scene.id] ?? scene.keyframePrompt,
        ),
      ),
    );
  const episodeCharacters = episode?.series?.characters ?? [];
  const seriesCharacters =
    episodeCharacters.length > 0 ? episodeCharacters : seriesCharactersFallback;
  const selectedCharacterReferenceUrls = seriesCharacters
    .filter((character) => selectedCharacterIds.includes(character.id))
    .map((character) => getCharacterReferenceUrl(character))
    .filter((value): value is string => Boolean(value));
  const requiresCharacterSelection = seriesCharacters.length > 0;
  const canBatchGenerateKeyframes =
    !isJobRunning &&
    !syncingKeyframePrompts &&
    !savingKeyframePromptId &&
    !confirmingKeyframePromptId &&
    keyframePromptsReadyForGeneration &&
    (!requiresCharacterSelection || selectedCharacterReferenceUrls.length > 0);
  const clipPromptsReadyForGeneration =
    clipScenes.length > 0 &&
    clipScenes.every((scene) =>
      Boolean(
        normalizeClipPromptText(
          clipPromptMap[scene.id] ?? scene.clipPrompt ?? "",
        ),
      ),
    );
  const clipPromptsAllConfirmed =
    clipScenes.length > 0 &&
    clipScenes.every(
      (scene) =>
        Boolean(scene.clipPromptConfirmed) &&
        Boolean(normalizeClipPromptText(scene.clipPrompt)),
    );
  const hasUnsavedClipPromptChanges = clipScenes.some((scene) => {
    const serverPrompt = normalizeClipPromptText(scene.clipPrompt);
    const draftPrompt = normalizeClipPromptText(
      clipPromptMap[scene.id] ?? scene.clipPrompt ?? "",
    );
    return draftPrompt !== serverPrompt;
  });
  const canBatchGenerateClips =
    !isJobRunning &&
    !syncingClipPrompts &&
    !savingClipPromptId &&
    !confirmingClipPromptId &&
    clipPromptsReadyForGeneration &&
    !hasUnsavedClipPromptChanges;
  const keyframeMaxStart = Math.max(
    keyframeScenes.length - SCENE_WINDOW_SIZE,
    0,
  );
  const clipMaxStart = Math.max(clipScenes.length - SCENE_WINDOW_SIZE, 0);
  const visibleKeyframeScenes = keyframeScenes.slice(
    keyframeSceneCursor,
    keyframeSceneCursor + SCENE_WINDOW_SIZE,
  );
  const visibleClipScenes = clipScenes.slice(
    clipSceneCursor,
    clipSceneCursor + SCENE_WINDOW_SIZE,
  );
  const hasUnsavedKeyframePromptChanges = keyframeScenes.some((scene) => {
    const serverPrompt = normalizeKeyframePromptText(scene.keyframePrompt);
    const draftPrompt = normalizeKeyframePromptText(
      keyframePromptMap[scene.id] ?? scene.keyframePrompt ?? "",
    );
    return draftPrompt !== serverPrompt;
  });

  function shouldBlockNavigationWithUnsavedKeyframes() {
    return step === "keyframes" && hasUnsavedKeyframePromptChanges;
  }

  function confirmNavigateWithUnsavedKeyframes(event: MouseEvent<HTMLElement>) {
    if (!shouldBlockNavigationWithUnsavedKeyframes()) return;
    if (typeof window === "undefined") return;
    const ok = window.confirm(
      "当前关键帧提示语有未保存修改，离开后将丢失。确定继续离开吗？",
    );
    if (!ok) {
      event.preventDefault();
    }
  }

  useEffect(() => {
    if (!shouldBlockNavigationWithUnsavedKeyframes()) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [step, hasUnsavedKeyframePromptChanges]);

  const runningStageId = isJobRunning ? stageFromJobType(job?.type) : null;
  const stageItems = [
    {
      id: "stage-script",
      step: "script" as const,
      title: "脚本改写",
      icon: <IconScript size={14} />,
      ready: scenePromptsAllConfirmed,
      running: runningStageId === "stage-script",
    },
    {
      id: "stage-keyframe",
      step: "keyframes" as const,
      title: "关键帧生成",
      icon: <IconFrame size={14} />,
      ready: Boolean(
        episode?.scenes?.some((scene) => Boolean(scene.keyframes?.[0]?.media)),
      ),
      running: runningStageId === "stage-keyframe",
    },
    {
      id: "stage-clip",
      step: "clips" as const,
      title: "分镜视频",
      icon: <IconClip size={14} />,
      ready: Boolean(
        episode?.scenes?.some((scene) => {
          const media = scene.clips?.[0]?.media;
          if (!media) return false;
          return !isPlaceholderClipMedia(media, getMediaUrl(media));
        }),
      ),
      running: runningStageId === "stage-clip",
    },
    {
      id: "stage-compose",
      step: "compose" as const,
      title: "视频剪辑",
      icon: <IconCompose size={14} />,
      ready: Boolean(latestOutputMediaId),
      running: runningStageId === "stage-compose",
    },
  ];

  return (
    <section
      className="page page-fluid"
      aria-busy={loadingEpisode || isJobRunning}
    >
      <div className="page-actions-fixed">
        <Link
          href={episode ? `/series/${episode.series.id}` : "/series"}
          className="btn btn-ghost"
          onClick={confirmNavigateWithUnsavedKeyframes}
        >
          <span className="btn-content">
            <IconBack size={15} />
            返回系列
          </span>
        </Link>
      </div>

      <section className="card glass-card header-row">
        <div>
          <h1 className="title hero-title">
            创作工作台 ·{" "}
            {loadingEpisode ? "加载中" : (episode?.title ?? "加载失败")}
          </h1>
          <div className="meta-row">
            <span className={statusClass(episode?.status ?? "PENDING")}>
              状态：{episode?.status ?? "-"}
            </span>
            <span className="meta-pill">Studio Pipeline</span>
            <span className="meta-pill">
              {stageItems.find((item) => item.id === currentStageId)?.title}
            </span>
          </div>
        </div>
      </section>

      {toastMessage ? (
        <div className="studio-toast success" role="status" aria-live="polite">
          {toastMessage}
        </div>
      ) : null}

      {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : null}
      {isJobRunning ? (
        <section
          className="card studio-running-banner"
          style={{ marginTop: 12 }}
        >
          <div
            className="meta-row"
            style={{ justifyContent: "space-between", alignItems: "center" }}
          >
            <span className="studio-running-title">
              <span className="studio-running-dot" />
              {jobActionHint || "任务执行中"}
            </span>
            <span className="meta-pill mono">{Math.round(jobProgress)}%</span>
          </div>
          <div
            className="studio-progress-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(jobProgress)}
            aria-label="当前任务进度"
          >
            <div
              className="studio-progress-fill"
              style={{ width: `${jobProgress}%` }}
            />
          </div>
        </section>
      ) : null}
      {job ? (
        <div className="card" style={{ marginTop: 12 }}>
          <div
            className="meta-row"
            style={{ justifyContent: "space-between", alignItems: "center" }}
          >
            <span className={statusClass(job.status)}>
              当前任务：{statusText(job.status)}
            </span>
            <span className="meta-pill mono">{job.id}</span>
          </div>
          <div className="meta-row" style={{ marginTop: 8 }}>
            <span className="meta-pill">
              {jobActionHint ||
                inferActionHintFromStage(stageFromJobType(job.type) ?? null)}
            </span>
            <span className="meta-pill mono">轮询次数：{jobPollCount}</span>
            {typeof job.retryCount === "number" &&
            typeof job.maxRetries === "number" ? (
              <span className="meta-pill mono">
                重试：{job.retryCount}/{job.maxRetries}
              </span>
            ) : null}
          </div>
          {isJobRunning ? (
            <div
              className="studio-progress-track"
              style={{ marginTop: 10 }}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(jobProgress)}
              aria-label="轮询任务进度"
            >
              <div
                className="studio-progress-fill"
                style={{ width: `${jobProgress}%` }}
              />
            </div>
          ) : null}
          {job.errorMessage ? (
            <p
              style={{ color: "var(--danger)", marginBottom: 0, marginTop: 8 }}
            >
              错误：{job.errorMessage}
            </p>
          ) : null}
        </div>
      ) : null}

      <section
        className="card glass-card studio-step-topbar"
        style={{ marginTop: 12 }}
      >
        <div className="studio-step-tabs">
          {stageItems.map((stageItem, index) => (
            <Link
              key={stageItem.id}
              href={stepRoute(id, stageItem.step)}
              onClick={(event) => {
                if (stageItem.step !== "keyframes") {
                  confirmNavigateWithUnsavedKeyframes(event);
                }
              }}
              className={`studio-step-link ${stageItem.ready ? "ready" : ""} ${stageItem.running ? "running" : ""} ${
                stageItem.id === currentStageId ? "active" : ""
              }`}
            >
              <span className="studio-step-num">{index + 1}</span>
              <span className="studio-step-meta">
                <span className="studio-step-title">
                  <span className="btn-content">
                    {stageItem.icon}
                    {stageItem.title}
                  </span>
                </span>
                <span
                  className={`meta-pill ${stageItem.running ? "studio-running-pill" : ""}`}
                >
                  {stageItem.running
                    ? "运行中"
                    : stageItem.ready
                      ? "已完成"
                      : "待处理"}
                </span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="studio-main" style={{ marginTop: 12 }}>
        {step === "script" ? (
          <article
            className={`card glass-card studio-stage ${runningStageId === "stage-script" ? "studio-stage-running" : ""}`}
          >
            <h2 className="title section-title">
              第一步：脚本改写与关键帧导演提示语
            </h2>
            <div className="studio-stage-grid">
              <div className="studio-edit-pane">
                <textarea
                  className="textarea"
                  rows={5}
                  placeholder="输入文案/音频转写参考（多段可换行）"
                  value={scriptInput}
                  onChange={(e) => setScriptInput(e.target.value)}
                />
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <button
                    className="btn btn-primary"
                    disabled={isJobRunning}
                    onClick={() =>
                      trigger(`/episodes/${id}/script/generate`, {
                        textInputs: [scriptInput],
                      })
                    }
                  >
                    <span className="btn-content">
                      <IconScript size={15} />
                      {runningStageId === "stage-script" && isJobRunning
                        ? "脚本生成中..."
                        : "生成脚本"}
                    </span>
                  </button>
                  <button
                    className="btn btn-ghost"
                    disabled={isJobRunning}
                    onClick={() =>
                      trigger(`/episodes/${id}/script/generate`, {
                        textInputs: [scriptInput],
                      })
                    }
                  >
                    <span className="btn-content">
                      <IconSearch size={15} />
                      重新生成
                    </span>
                  </button>
                </div>
                <form onSubmit={confirmScript} style={{ marginTop: 10 }}>
                  <textarea
                    className="textarea"
                    rows={6}
                    value={confirmedScript}
                    onChange={(e) => setConfirmedScript(e.target.value)}
                  />
                  <button
                    className="btn btn-primary"
                    type="submit"
                    style={{ marginTop: 8 }}
                    disabled={
                      isJobRunning ||
                      confirmingScript ||
                      !confirmedScript.trim()
                    }
                  >
                    <span className="btn-content">
                      <IconStudio size={15} />
                      {confirmingScript
                        ? "确认并生成提示语中..."
                        : "确认脚本并生成分镜提示语"}
                    </span>
                  </button>
                </form>
              </div>
              <div className="studio-preview-pane">
                <div className="card">
                  <p className="mono muted" style={{ marginTop: 0 }}>
                    SCRIPT PREVIEW
                  </p>
                  {confirmedScript ? (
                    <p style={{ whiteSpace: "pre-wrap", marginBottom: 0 }}>
                      {confirmedScript}
                    </p>
                  ) : (
                    <p className="muted">
                      暂无确认脚本，先生成并确认第一步内容。
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="card scene-carousel" style={{ marginTop: 10 }}>
              <div className="scene-index-toolbar">
                <div className="scene-index-info">
                  <span className="meta-pill">
                    导演模式：分镜关键帧静态画面提示语
                  </span>
                  <span className="meta-pill">
                    分镜数：{keyframeScenes.length}
                  </span>
                  <span className="meta-pill">
                    {scenePromptsAllConfirmed
                      ? "提示语已全部确认"
                      : "待确认提示语"}
                  </span>
                </div>
                <div className="scene-carousel-actions">
                  <button
                    className="btn btn-ghost"
                    type="button"
                    disabled={
                      !hasScriptText ||
                      isJobRunning ||
                      confirmingScript ||
                      generatingScenePrompts
                    }
                    onClick={() => generateScenePrompts(false)}
                  >
                    <span className="btn-content">
                      <IconScript size={14} />
                      {generatingScenePrompts
                        ? "生成中..."
                        : "一键生成分镜提示语"}
                    </span>
                  </button>
                  <button
                    className="btn btn-ghost"
                    type="button"
                    disabled={
                      !hasScriptText ||
                      isJobRunning ||
                      confirmingScript ||
                      generatingScenePrompts
                    }
                    onClick={() => generateScenePrompts(true)}
                  >
                    <span className="btn-content">
                      <IconSearch size={14} />
                      全部重新生成
                    </span>
                  </button>
                </div>
              </div>

              {!hasScriptText ? (
                <p className="muted" style={{ marginBottom: 0 }}>
                  请先生成并确认脚本，然后系统会自动给出每个分镜的关键帧描述提示语。
                </p>
              ) : null}

              {hasScriptText && keyframeScenes.length === 0 ? (
                <p className="muted" style={{ marginBottom: 0 }}>
                  暂无分镜提示语，请点击“一键生成分镜提示语”。
                </p>
              ) : null}

              {keyframeScenes.length > 0 ? (
                <>
                  <div className="scene-card-grid">
                    {keyframeScenes.map((scene) => (
                      <article className="card scene-card" key={scene.id}>
                        <p style={{ marginTop: 0 }}>
                          <strong>分镜 {scene.sceneIndex}：</strong>
                          {scene.scriptText}
                        </p>
                        <label
                          className="mono muted"
                          htmlFor={`scene-prompt-${scene.id}`}
                        >
                          关键帧描述提示语（可直接编辑）
                        </label>
                        <textarea
                          id={`scene-prompt-${scene.id}`}
                          className="textarea"
                          rows={5}
                          value={scenePromptMap[scene.id] ?? ""}
                          onChange={(event) =>
                            setScenePromptMap((prev) => ({
                              ...prev,
                              [scene.id]: event.target.value,
                            }))
                          }
                          placeholder="AI 导演已根据当前分镜生成提示语，可按需微调后保存"
                        />
                        <div className="scene-carousel-actions">
                          <button
                            className="btn btn-ghost"
                            type="button"
                            disabled={
                              isJobRunning ||
                              generatingScenePrompts ||
                              Boolean(regeneratingScenePromptId) ||
                              savingScenePromptId === scene.id
                            }
                            onClick={() => saveScenePrompt(scene.id)}
                          >
                            <span className="btn-content">
                              <IconStudio size={14} />
                              {savingScenePromptId === scene.id
                                ? "保存中..."
                                : "保存描述"}
                            </span>
                          </button>
                          <button
                            className="btn btn-ghost"
                            type="button"
                            disabled={
                              isJobRunning ||
                              generatingScenePrompts ||
                              Boolean(savingScenePromptId) ||
                              regeneratingScenePromptId === scene.id
                            }
                            onClick={() => regenerateScenePrompt(scene.id)}
                          >
                            <span className="btn-content">
                              <IconSearch size={14} />
                              {regeneratingScenePromptId === scene.id
                                ? "重生成中..."
                                : "重新生成描述"}
                            </span>
                          </button>
                        </div>
                        <span className="meta-pill">
                          {scene.keyframePromptConfirmed
                            ? "该分镜已确认"
                            : "该分镜待确认"}
                        </span>
                      </article>
                    ))}
                  </div>
                  <div className="scene-carousel-actions">
                    <button
                      className="btn btn-primary"
                      type="button"
                      disabled={!canConfirmScenePrompts}
                      onClick={confirmScenePromptsAndGoNext}
                    >
                      <span className="btn-content">
                        <IconFrame size={14} />
                        {confirmingScenePrompts
                          ? "确认中..."
                          : "确认全部提示语并进入下一步"}
                      </span>
                    </button>
                    {!canConfirmScenePrompts && !scenePromptsAllConfirmed ? (
                      <span className="muted">
                        请先补齐每个分镜提示语，再确认进入第二步。
                      </span>
                    ) : null}
                  </div>
                </>
              ) : null}
            </div>
          </article>
        ) : null}

        {step === "keyframes" ? (
          <article
            className={`card glass-card studio-stage ${runningStageId === "stage-keyframe" ? "studio-stage-running" : ""}`}
          >
            <h2 className="title section-title">第二步：关键帧生成</h2>
            <div className="studio-edit-pane">
              {hasUnsavedKeyframePromptChanges ? (
                <p style={{ color: "var(--danger)", marginBottom: 0 }}>
                  当前有未保存的关键帧提示语修改，请先“保存并确认提示语”或点击“同步并确认全部提示语”。
                </p>
              ) : null}
              <button
                className="btn btn-primary"
                disabled={!canBatchGenerateKeyframes}
                onClick={handleBatchGenerateKeyframes}
              >
                <span className="btn-content">
                  <IconFrame size={15} />
                  {syncingKeyframePrompts
                    ? "同步提示语中..."
                    : runningStageId === "stage-keyframe" && isJobRunning
                      ? "关键帧生成中..."
                      : "批量生成关键帧"}
                </span>
              </button>
              <button
                className="btn btn-ghost"
                type="button"
                disabled={
                  isJobRunning ||
                  syncingKeyframePrompts ||
                  !keyframePromptsReadyForGeneration
                }
                onClick={syncAndConfirmKeyframePrompts}
              >
                <span className="btn-content">
                  <IconStudio size={14} />
                  {syncingKeyframePrompts
                    ? "同步中..."
                    : "同步并确认全部提示语"}
                </span>
              </button>
              <p className="muted" style={{ marginBottom: 0 }}>
                先确认当前分镜提示语，再选择角色参考图并批量生成关键帧。参考图仅用于锁定角色身份，动作与服装会按分镜场景自动匹配。
              </p>
              {!keyframePromptsReadyForGeneration ? (
                <p style={{ color: "var(--danger)", marginBottom: 0 }}>
                  请先补齐每个分镜的关键帧提示语，再执行批量生成。
                </p>
              ) : null}
              {requiresCharacterSelection &&
              selectedCharacterReferenceUrls.length === 0 ? (
                <p style={{ color: "var(--danger)", marginBottom: 0 }}>
                  请至少选择1个角色参考图后，再批量生成关键帧。
                </p>
              ) : null}
            </div>

            <div className="card" style={{ marginTop: 10 }}>
              <p className="mono muted" style={{ marginTop: 0 }}>
                角色参考图（仅锁定角色身份一致性）
              </p>
              {seriesCharacters.length > 0 ? (
                <>
                  <p className="muted" style={{ marginTop: 0 }}>
                    多角色可多选。必须至少选择1个角色参考图，才能批量生成关键帧。系统不会照搬参考图动作或穿搭。
                  </p>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fill, minmax(140px, 1fr))",
                      gap: 10,
                    }}
                  >
                    {seriesCharacters.map((character) => {
                      const previewUrl = getCharacterReferenceUrl(character);
                      const selected = selectedCharacterIds.includes(
                        character.id,
                      );
                      const disabledSelect = !previewUrl;
                      return (
                        <button
                          type="button"
                          className="card"
                          key={character.id}
                          disabled={disabledSelect}
                          onClick={() => {
                            setSelectedCharacterIds((prev) => {
                              if (prev.includes(character.id)) {
                                return prev.filter(
                                  (idItem) => idItem !== character.id,
                                );
                              }
                              return [...prev, character.id];
                            });
                          }}
                          style={{
                            padding: 8,
                            textAlign: "left",
                            borderColor: selected
                              ? "rgba(79, 140, 231, 0.65)"
                              : undefined,
                            boxShadow: selected
                              ? "0 0 0 2px rgba(79, 140, 231, 0.18)"
                              : undefined,
                            cursor: disabledSelect ? "not-allowed" : "pointer",
                            opacity: disabledSelect ? 0.7 : 1,
                          }}
                        >
                          <p
                            className="mono muted"
                            style={{ marginTop: 0, marginBottom: 6 }}
                          >
                            <input
                              type="checkbox"
                              checked={selected}
                              readOnly
                              style={{
                                marginRight: 6,
                                verticalAlign: "middle",
                              }}
                            />
                            {character.name || "角色"}
                          </p>
                          {previewUrl ? (
                            <div className="media-frame">
                              <img
                                src={previewUrl}
                                alt={`${character.name || "角色"}参考图`}
                              />
                            </div>
                          ) : (
                            <div className="preview-empty">
                              <p className="muted">无参考图</p>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <p className="muted" style={{ marginBottom: 0 }}>
                    已选择 {selectedCharacterIds.length} 个角色参考图
                  </p>
                </>
              ) : (
                <p className="muted" style={{ marginBottom: 0 }}>
                  当前系列暂无可用角色参考图，请先在系列中确认角色形象后再生成关键帧。
                </p>
              )}
            </div>

            {keyframeScenes.length > 0 ? (
              <div className="card scene-carousel" style={{ marginTop: 10 }}>
                <div className="scene-index-toolbar">
                  <div className="scene-index-info">
                    <span className="meta-pill">
                      总分镜：{keyframeScenes.length}
                    </span>
                    <span className="meta-pill mono">
                      当前展示：{keyframeSceneCursor + 1}-
                      {Math.min(
                        keyframeSceneCursor + SCENE_WINDOW_SIZE,
                        keyframeScenes.length,
                      )}
                    </span>
                  </div>
                  <div className="scene-carousel-actions">
                    <button
                      className="btn btn-ghost"
                      type="button"
                      disabled={keyframeSceneCursor <= 0}
                      onClick={() =>
                        setKeyframeSceneCursor((prev) =>
                          clampWindowStart(prev - 1, keyframeScenes.length),
                        )
                      }
                    >
                      向左
                    </button>
                    <button
                      className="btn btn-ghost"
                      type="button"
                      disabled={keyframeSceneCursor >= keyframeMaxStart}
                      onClick={() =>
                        setKeyframeSceneCursor((prev) =>
                          clampWindowStart(prev + 1, keyframeScenes.length),
                        )
                      }
                    >
                      向右
                    </button>
                  </div>
                </div>

                <div className="scene-index-strip">
                  {keyframeScenes.map((scene, index) => (
                    <button
                      key={scene.id}
                      type="button"
                      className={`scene-index-btn ${
                        index >= keyframeSceneCursor &&
                        index < keyframeSceneCursor + SCENE_WINDOW_SIZE
                          ? "active"
                          : ""
                      }`}
                      onClick={() =>
                        setKeyframeSceneCursor(
                          clampWindowStart(index, keyframeScenes.length),
                        )
                      }
                    >
                      分镜 {scene.sceneIndex}
                    </button>
                  ))}
                </div>

                <div className="scene-card-grid">
                  {visibleKeyframeScenes.map((scene) => (
                    <article className="card scene-card" key={scene.id}>
                      <p style={{ marginTop: 0 }}>
                        <strong>分镜 {scene.sceneIndex}：</strong>
                        {scene.scriptText}
                      </p>
                      {scene.keyframes[0]?.media &&
                      getMediaUrl(scene.keyframes[0].media) ? (
                        <div className="media-frame">
                          <img
                            src={getMediaUrl(scene.keyframes[0].media)}
                            alt={`分镜${scene.sceneIndex}关键帧`}
                          />
                        </div>
                      ) : (
                        <div className="preview-empty">
                          <p className="muted">暂无关键帧</p>
                        </div>
                      )}
                      <label
                        className="mono muted"
                        htmlFor={`kf-prompt-${scene.id}`}
                      >
                        关键帧提示语
                      </label>
                      <p className="muted" style={{ margin: 0 }}>
                        已自动带入第一步确认提示语；可继续微调并保存/确认后再生成关键帧。
                      </p>
                      <textarea
                        id={`kf-prompt-${scene.id}`}
                        className="textarea"
                        rows={4}
                        value={keyframePromptMap[scene.id] ?? ""}
                        onChange={(event) =>
                          setKeyframePromptMap((prev) => ({
                            ...prev,
                            [scene.id]: event.target.value,
                          }))
                        }
                        placeholder="已预填场景一致性模板，可继续微调后重生成该分镜关键帧"
                      />
                      <div className="scene-carousel-actions">
                        <button
                          className="btn btn-ghost"
                          type="button"
                          disabled={
                            isJobRunning ||
                            syncingKeyframePrompts ||
                            Boolean(confirmingKeyframePromptId) ||
                            savingKeyframePromptId === scene.id
                          }
                          onClick={() => saveKeyframePrompt(scene.id, false)}
                        >
                          <span className="btn-content">
                            <IconStudio size={14} />
                            {savingKeyframePromptId === scene.id
                              ? "保存中..."
                              : "保存提示语"}
                          </span>
                        </button>
                        <button
                          className="btn btn-ghost"
                          type="button"
                          disabled={
                            isJobRunning ||
                            syncingKeyframePrompts ||
                            Boolean(savingKeyframePromptId) ||
                            confirmingKeyframePromptId === scene.id
                          }
                          onClick={() => saveKeyframePrompt(scene.id, true)}
                        >
                          <span className="btn-content">
                            <IconFrame size={14} />
                            {confirmingKeyframePromptId === scene.id
                              ? "确认中..."
                              : "保存并确认提示语"}
                          </span>
                        </button>
                        <button
                          className="btn btn-primary"
                          type="button"
                          disabled={isJobRunning || syncingKeyframePrompts}
                          onClick={() =>
                            regenerateKeyframe(
                              scene.id,
                              keyframePromptMap[scene.id],
                            )
                          }
                        >
                          <span className="btn-content">
                            <IconSearch size={15} />
                            优化并重生成关键帧
                          </span>
                        </button>
                      </div>
                      <span className="meta-pill">
                        {scene.keyframePromptConfirmed
                          ? "提示语已确认"
                          : "提示语待确认"}
                      </span>
                    </article>
                  ))}
                </div>

                {keyframeMaxStart > 0 ? (
                  <div className="scene-scrollbar-wrap">
                    <label
                      className="mono muted"
                      htmlFor="scene-keyframe-scroll"
                    >
                      快速滚动
                    </label>
                    <input
                      id="scene-keyframe-scroll"
                      className="scene-scrollbar"
                      type="range"
                      min={0}
                      max={keyframeMaxStart}
                      step={1}
                      value={keyframeSceneCursor}
                      onChange={(event) =>
                        setKeyframeSceneCursor(Number(event.target.value))
                      }
                    />
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="card muted" style={{ marginTop: 10 }}>
                暂无分镜，请先完成脚本阶段。
              </div>
            )}
          </article>
        ) : null}

        {step === "clips" ? (
          <article
            className={`card glass-card studio-stage ${runningStageId === "stage-clip" ? "studio-stage-running" : ""}`}
          >
            <h2 className="title section-title">第三步：分镜视频</h2>
            <div className="studio-edit-pane">
              <button
                className="btn btn-primary"
                disabled={!canBatchGenerateClips}
                onClick={handleBatchGenerateClips}
              >
                <span className="btn-content">
                  <IconClip size={15} />
                  {syncingClipPrompts
                    ? "同步提示语中..."
                    : runningStageId === "stage-clip" && isJobRunning
                    ? "分镜视频生成中..."
                    : "批量生成分镜视频"}
                </span>
              </button>
              <button
                className="btn btn-ghost"
                type="button"
                disabled={
                  isJobRunning ||
                  generatingClipPrompts ||
                  syncingClipPrompts ||
                  !clipPromptsReadyForGeneration
                }
                onClick={syncAndConfirmClipPrompts}
              >
                <span className="btn-content">
                  <IconStudio size={14} />
                  {syncingClipPrompts
                    ? "确认中..."
                    : "同步并确认全部视频提示语"}
                </span>
              </button>
              <div className="scene-carousel-actions">
                <button
                  className="btn btn-ghost"
                  type="button"
                  disabled={isJobRunning || generatingClipPrompts}
                  onClick={() => generateClipPrompts(false)}
                >
                  <span className="btn-content">
                    <IconScript size={14} />
                    {generatingClipPrompts
                      ? "生成中..."
                      : "一键生成分镜视频提示语"}
                  </span>
                </button>
                <button
                  className="btn btn-ghost"
                  type="button"
                  disabled={isJobRunning || generatingClipPrompts}
                  onClick={() => generateClipPrompts(true)}
                >
                  <span className="btn-content">
                    <IconSearch size={14} />
                    全部分镜提示语重生成
                  </span>
                </button>
              </div>
              <p className="muted" style={{ marginBottom: 0 }}>
                先生成并确认每个分镜视频提示语，再批量生成分镜视频。视频提示语会结合分镜脚本与关键帧视觉信息生成，统一输出 1080x1920 竖屏。
              </p>
              {!clipPromptsReadyForGeneration ? (
                <p style={{ color: "var(--danger)", marginBottom: 0 }}>
                  请先为每个分镜生成并保存视频提示语。
                </p>
              ) : null}
              {clipPromptsReadyForGeneration && !clipPromptsAllConfirmed ? (
                <p style={{ color: "var(--danger)", marginBottom: 0 }}>
                  请先确认全部分镜视频提示语，再执行批量生成分镜视频。
                </p>
              ) : null}
              {hasUnsavedClipPromptChanges ? (
                <p style={{ color: "var(--danger)", marginBottom: 0 }}>
                  存在未保存的视频提示语修改，请先保存并确认后再批量生成。
                </p>
              ) : null}
            </div>

            {clipScenes.length > 0 ? (
              <div className="card scene-carousel" style={{ marginTop: 10 }}>
                <div className="scene-index-toolbar">
                  <div className="scene-index-info">
                    <span className="meta-pill">
                      总分镜：{clipScenes.length}
                    </span>
                    <span className="meta-pill mono">
                      当前展示：{clipSceneCursor + 1}-
                      {Math.min(
                        clipSceneCursor + SCENE_WINDOW_SIZE,
                        clipScenes.length,
                      )}
                    </span>
                  </div>
                  <div className="scene-carousel-actions">
                    <button
                      className="btn btn-ghost"
                      type="button"
                      disabled={clipSceneCursor <= 0}
                      onClick={() =>
                        setClipSceneCursor((prev) =>
                          clampWindowStart(prev - 1, clipScenes.length),
                        )
                      }
                    >
                      向左
                    </button>
                    <button
                      className="btn btn-ghost"
                      type="button"
                      disabled={clipSceneCursor >= clipMaxStart}
                      onClick={() =>
                        setClipSceneCursor((prev) =>
                          clampWindowStart(prev + 1, clipScenes.length),
                        )
                      }
                    >
                      向右
                    </button>
                  </div>
                </div>

                <div className="scene-index-strip">
                  {clipScenes.map((scene, index) => (
                    <button
                      key={scene.id}
                      type="button"
                      className={`scene-index-btn ${
                        index >= clipSceneCursor &&
                        index < clipSceneCursor + SCENE_WINDOW_SIZE
                          ? "active"
                          : ""
                      }`}
                      onClick={() =>
                        setClipSceneCursor(
                          clampWindowStart(index, clipScenes.length),
                        )
                      }
                    >
                      分镜 {scene.sceneIndex}
                    </button>
                  ))}
                </div>

                <div className="scene-card-grid">
                  {visibleClipScenes.map((scene) => {
                    const clipMedia = scene.clips[0]?.media;
                    const clipUrl = getMediaUrl(clipMedia);
                    const isPlaceholderClip = isPlaceholderClipMedia(
                      clipMedia,
                      clipUrl,
                    );
                    const keyframeMedia = scene.keyframes[0]?.media;
                    const keyframeUrl = getMediaUrl(keyframeMedia);
                    return (
                      <article className="card scene-card" key={scene.id}>
                        <p style={{ marginTop: 0 }}>
                          <strong>分镜 {scene.sceneIndex}：</strong>
                          {scene.scriptText}
                        </p>
                        {keyframeMedia && keyframeUrl ? (
                          <div className="media-frame" style={{ marginBottom: 8 }}>
                            <img
                              src={keyframeUrl}
                              alt={`分镜${scene.sceneIndex}关键帧参考`}
                            />
                          </div>
                        ) : (
                          <div className="preview-empty" style={{ marginBottom: 8 }}>
                            <p className="muted">暂无关键帧参考图</p>
                          </div>
                        )}
                        {clipMedia && clipUrl && !isPlaceholderClip ? (
                          <div className="media-frame">
                            <video
                              src={clipUrl}
                              controls
                              playsInline
                              preload="metadata"
                            />
                          </div>
                        ) : (
                          <div className="preview-empty">
                            <p className="muted">
                              {isPlaceholderClip
                                ? "该分镜生成失败，请优化提示语后重生成"
                                : "暂无视频分片"}
                            </p>
                          </div>
                        )}
                        <label
                          className="mono muted"
                          htmlFor={`clip-prompt-${scene.id}`}
                        >
                          视频提示语
                        </label>
                        <textarea
                          id={`clip-prompt-${scene.id}`}
                          className="textarea"
                          rows={4}
                          value={clipPromptMap[scene.id] ?? ""}
                          onChange={(event) =>
                            setClipPromptMap((prev) => ({
                              ...prev,
                              [scene.id]: event.target.value,
                            }))
                          }
                          placeholder="可编辑提示语后重新生成该分镜视频"
                        />
                        <div className="scene-carousel-actions">
                          <button
                            className="btn btn-ghost"
                            type="button"
                            disabled={
                              isJobRunning ||
                              syncingClipPrompts ||
                              Boolean(confirmingClipPromptId) ||
                              savingClipPromptId === scene.id
                            }
                            onClick={() => saveClipPrompt(scene.id, false)}
                          >
                            <span className="btn-content">
                              <IconStudio size={14} />
                              {savingClipPromptId === scene.id
                                ? "保存中..."
                                : "保存提示语"}
                            </span>
                          </button>
                          <button
                            className="btn btn-ghost"
                            type="button"
                            disabled={
                              isJobRunning ||
                              syncingClipPrompts ||
                              Boolean(savingClipPromptId) ||
                              confirmingClipPromptId === scene.id
                            }
                            onClick={() => saveClipPrompt(scene.id, true)}
                          >
                            <span className="btn-content">
                              <IconFrame size={14} />
                              {confirmingClipPromptId === scene.id
                                ? "确认中..."
                                : "保存并确认提示语"}
                            </span>
                          </button>
                          <button
                            className="btn btn-ghost"
                            type="button"
                            disabled={
                              isJobRunning ||
                              syncingClipPrompts ||
                              Boolean(savingClipPromptId) ||
                              regeneratingClipPromptId === scene.id
                            }
                            onClick={() => regenerateClipPrompt(scene.id)}
                          >
                            <span className="btn-content">
                              <IconSearch size={14} />
                              {regeneratingClipPromptId === scene.id
                                ? "重生成中..."
                                : "重生成提示语"}
                            </span>
                          </button>
                          <button
                            className="btn btn-primary"
                            type="button"
                            disabled={isJobRunning || syncingClipPrompts}
                            onClick={() =>
                              regenerateClip(scene.id, clipPromptMap[scene.id])
                            }
                          >
                            <span className="btn-content">
                              <IconClip size={15} />
                              优化并重生成视频
                            </span>
                          </button>
                        </div>
                        <span className="meta-pill">
                          {scene.clipPromptConfirmed
                            ? "视频提示语已确认"
                            : "视频提示语待确认"}
                        </span>
                      </article>
                    );
                  })}
                </div>

                {clipMaxStart > 0 ? (
                  <div className="scene-scrollbar-wrap">
                    <label className="mono muted" htmlFor="scene-clip-scroll">
                      快速滚动
                    </label>
                    <input
                      id="scene-clip-scroll"
                      className="scene-scrollbar"
                      type="range"
                      min={0}
                      max={clipMaxStart}
                      step={1}
                      value={clipSceneCursor}
                      onChange={(event) =>
                        setClipSceneCursor(Number(event.target.value))
                      }
                    />
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="card muted" style={{ marginTop: 10 }}>
                暂无分镜，请先完成脚本阶段。
              </div>
            )}
          </article>
        ) : null}

        {step === "compose" ? (
          <article
            className={`card glass-card studio-stage ${runningStageId === "stage-compose" ? "studio-stage-running" : ""}`}
          >
            <h2 className="title section-title">第四步：视频剪辑</h2>
            <div className="compose-editor-shell">
              <div className="compose-editor-main">
                <section className="card compose-preview-card">
                  <div className="compose-preview-head">
                    <p className="mono muted" style={{ margin: 0 }}>
                      简版视频编辑器 · 预览窗
                    </p>
                    <div className="compose-preview-switch">
                      <button
                        type="button"
                        className={`scene-index-btn ${
                          composePreviewMode === "template" ? "active" : ""
                        }`}
                        onClick={() => setComposePreviewMode("template")}
                      >
                        模板小样
                      </button>
                      <button
                        type="button"
                        className={`scene-index-btn ${
                          composePreviewMode === "final" ? "active" : ""
                        }`}
                        onClick={() => setComposePreviewMode("final")}
                      >
                        最终成片
                      </button>
                    </div>
                  </div>
                  {composePreviewMode === "template" ? (
                    templatePreviewUrl ? (
                      <div className="media-frame compose-preview-frame">
                        <video
                          src={templatePreviewUrl}
                          controls
                          playsInline
                          preload="metadata"
                        />
                      </div>
                    ) : (
                      <div className="preview-empty compose-preview-empty">
                        <p className="muted">
                          点击“生成模板小样（3-5秒）”后显示
                        </p>
                      </div>
                    )
                  ) : outputPreviewUrl ? (
                    <div className="media-frame compose-preview-frame">
                      <video
                        src={outputPreviewUrl}
                        controls
                        playsInline
                        preload="metadata"
                      />
                    </div>
                  ) : (
                    <div className="preview-empty compose-preview-empty">
                      <p className="muted">成片预览将在合成成功后显示</p>
                    </div>
                  )}
                  <div className="compose-preview-meta">
                    <span className="meta-pill">
                      总分镜：{composeScenes.length}
                    </span>
                    <span className="meta-pill mono">
                      预计时长：{formatDuration(composeEstimatedDurationSec)}
                    </span>
                    <span className="meta-pill mono">
                      播放速率：{composePlaybackRateSafe.toFixed(2)}x
                    </span>
                    <span className="meta-pill">
                      当前模板：{selectedComposeTemplate.title}
                    </span>
                  </div>
                </section>

                <aside className="card compose-inspector-card">
                  <p className="mono muted" style={{ marginTop: 0 }}>
                    参数面板
                  </p>
                  <div className="compose-template-grid">
                    {COMPOSE_TEMPLATE_OPTIONS.map((template) => (
                      <button
                        type="button"
                        key={template.id}
                        className={`compose-template-card ${
                          composeTemplateId === template.id ? "active" : ""
                        }`}
                        onClick={() => selectComposeTemplate(template)}
                      >
                        <p className="compose-template-title">{template.title}</p>
                        <p className="muted" style={{ margin: 0 }}>
                          {template.description}
                        </p>
                        {composeRecommendedTemplate === template.id ? (
                          <span className="meta-pill">推荐</span>
                        ) : null}
                      </button>
                    ))}
                  </div>

                  <div className="compose-control-grid">
                    <label className="compose-field">
                      <span className="mono muted">视频过场</span>
                      <select
                        className="select"
                        value={composeTransitionType}
                        onChange={(event) => {
                          setComposeTransitionType(
                            event.target.value as ComposeTransitionType,
                          );
                          setComposeTemplateTouched(true);
                        }}
                      >
                        <option value="fade">淡入淡出</option>
                        <option value="smoothleft">横向滑动</option>
                        <option value="circleopen">圆形展开</option>
                        <option value="cut">硬切</option>
                      </select>
                    </label>
                    <label className="compose-field">
                      <span className="mono muted">过场时长（秒）</span>
                      <input
                        className="input"
                        type="number"
                        min={0.1}
                        max={1.2}
                        step={0.05}
                        value={composeTransitionDurationSec}
                        onChange={(event) => {
                          const value = Number(event.target.value);
                          if (!Number.isFinite(value)) return;
                          setComposeTransitionDurationSec(value);
                          setComposeTemplateTouched(true);
                        }}
                      />
                    </label>
                    <label className="compose-field">
                      <span className="mono muted">播放速率（x）</span>
                      <input
                        className="input"
                        type="number"
                        min={0.72}
                        max={1.25}
                        step={0.01}
                        value={composePlaybackRate}
                        onChange={(event) => {
                          const value = Number(event.target.value);
                          if (!Number.isFinite(value)) return;
                          const clamped = Math.max(0.72, Math.min(1.25, value));
                          setComposePlaybackRate(clamped);
                        }}
                      />
                    </label>
                    <label className="compose-field">
                      <span className="mono muted">片头时长（秒）</span>
                      <input
                        className="input"
                        type="number"
                        min={0.8}
                        max={4}
                        step={0.1}
                        value={composeIntroDurationSec}
                        disabled={!composeIntroEnabled}
                        onChange={(event) => {
                          const value = Number(event.target.value);
                          if (!Number.isFinite(value)) return;
                          const clamped = Math.max(0.8, Math.min(4, value));
                          setComposeIntroDurationSec(clamped);
                        }}
                      />
                    </label>
                    <label className="compose-field">
                      <span className="mono muted">片尾时长（秒）</span>
                      <input
                        className="input"
                        type="number"
                        min={0.8}
                        max={4}
                        step={0.1}
                        value={composeOutroDurationSec}
                        disabled={!composeOutroEnabled}
                        onChange={(event) => {
                          const value = Number(event.target.value);
                          if (!Number.isFinite(value)) return;
                          const clamped = Math.max(0.8, Math.min(4, value));
                          setComposeOutroDurationSec(clamped);
                        }}
                      />
                    </label>
                    <label className="compose-field">
                      <span className="mono muted">旁白来源</span>
                      <select
                        className="select"
                        value={composeNarrationMode}
                        onChange={(event) => {
                          const nextMode = event.target.value as "tts" | "upload";
                          if (nextMode === "tts" && !composeTtsAvailable) {
                            setComposeNarrationMode("upload");
                            setError(
                              "当前环境未配置 TTS，请切换为“上传音频”并上传旁白后再重试",
                            );
                            return;
                          }
                          setComposeNarrationMode(nextMode);
                        }}
                      >
                        <option value="tts" disabled={!composeTtsAvailable}>
                          {composeTtsAvailable
                            ? "AI语音（TTS）"
                            : "AI语音（TTS 未配置）"}
                        </option>
                        <option value="upload">上传音频</option>
                      </select>
                    </label>
                    <label className="compose-field">
                      <span className="mono muted">TTS音色</span>
                      <select
                        className="select"
                        value={composeVoice}
                        onChange={(event) => setComposeVoice(event.target.value)}
                        disabled={composeNarrationMode !== "tts"}
                      >
                        {composeVoiceSelectOptions.map((item) => (
                          <option key={item.value} value={item.value}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    {!composeTtsAvailable ? (
                      <p className="muted" style={{ margin: 0 }}>
                        当前环境未配置 TTS，请选择“上传音频”并上传旁白后生成成片。
                      </p>
                    ) : null}
                    <label className="compose-field">
                      <span className="mono muted">字幕样式</span>
                      <select
                        className="select"
                        value={composeSubtitleStyle}
                        onChange={(event) => {
                          setComposeSubtitleStyle(
                            event.target.value as ComposeSubtitleStyle,
                          );
                          setComposeTemplateTouched(true);
                        }}
                      >
                        <option value="headline">高亮短句</option>
                        <option value="cinematic">电影感</option>
                        <option value="minimal">极简信息</option>
                      </select>
                    </label>
                    <label className="compose-field">
                      <span className="mono muted">字幕底部偏移（px）</span>
                      <input
                        className="input"
                        type="number"
                        min={42}
                        max={120}
                        step={2}
                        value={composeSubtitleBottomOffset}
                        disabled={!composeSubtitleEnabled}
                        onChange={(event) => {
                          const raw = Number(event.target.value);
                          if (!Number.isFinite(raw)) return;
                          const clamped = Math.max(42, Math.min(120, raw));
                          setComposeSubtitleBottomOffset(clamped);
                        }}
                      />
                    </label>
                    <label className="compose-field">
                      <span className="mono muted">BGM风格</span>
                      <select
                        className="select"
                        value={composeBgmPreset}
                        onChange={(event) => {
                          setComposeBgmPreset(
                            event.target.value as ComposeBgmPreset,
                          );
                          setComposeTemplateTouched(true);
                        }}
                      >
                        <option value="uplift">励志节奏</option>
                        <option value="focus">专注表达</option>
                        <option value="calm">柔和治愈</option>
                      </select>
                    </label>
                    <label className="compose-field">
                      <span className="mono muted">BGM音量（0-1.6）</span>
                      <input
                        className="input"
                        type="number"
                        min={0}
                        max={1.6}
                        step={0.01}
                        value={composeBgmVolume}
                        onChange={(event) => {
                          const value = Number(event.target.value);
                          if (!Number.isFinite(value)) return;
                          setComposeBgmVolume(value);
                          setComposeTemplateTouched(true);
                        }}
                      />
                    </label>
                  </div>

                  <div className="compose-toggle-row">
                    <label className="muted compose-toggle-item">
                      <input
                        type="checkbox"
                        checked={composeIntroEnabled}
                        onChange={(event) =>
                          setComposeIntroEnabled(event.target.checked)
                        }
                      />
                      启用片头
                    </label>
                    <label className="muted compose-toggle-item">
                      <input
                        type="checkbox"
                        checked={composeOutroEnabled}
                        onChange={(event) =>
                          setComposeOutroEnabled(event.target.checked)
                        }
                      />
                      启用片尾
                    </label>
                    <label className="muted compose-toggle-item">
                      <input
                        type="checkbox"
                        checked={composeSubtitleEnabled}
                        onChange={(event) =>
                          setComposeSubtitleEnabled(event.target.checked)
                        }
                      />
                      启用字幕
                    </label>
                    <label className="muted compose-toggle-item">
                      <input
                        type="checkbox"
                        checked={composeBgmEnabled}
                        onChange={(event) =>
                          setComposeBgmEnabled(event.target.checked)
                        }
                      />
                      启用背景音乐
                    </label>
                  </div>
                  <p className="muted">
                    字幕位置仅支持底部区域，避免遮挡画面主体。
                  </p>
                  <p className="muted">
                    播放速率小于 1.00 会放慢画面节奏；大于 1.00 会加快节奏。
                  </p>

                  <div className="compose-upload-row">
                    <label className="btn btn-ghost" style={{ minHeight: 42 }}>
                      <span className="btn-content">
                        {uploadingNarration ? "上传中..." : "上传旁白音频"}
                      </span>
                      <input
                        type="file"
                        accept="audio/*,.mp3,.wav,.m4a,.aac"
                        style={{ display: "none" }}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (!file) return;
                          void uploadNarrationAudio(file);
                          event.currentTarget.value = "";
                        }}
                      />
                    </label>
                    <div className="mono muted" style={{ alignSelf: "center" }}>
                      {composeNarrationAssetId
                        ? `已选旁白：${composeNarrationName || composeNarrationAssetId}`
                        : "未上传旁白音频"}
                    </div>
                  </div>
                  <div className="compose-upload-row">
                    <label className="btn btn-ghost" style={{ minHeight: 42 }}>
                      <span className="btn-content">
                        {uploadingBgm ? "上传中..." : "上传背景音乐"}
                      </span>
                      <input
                        type="file"
                        accept="audio/*,.mp3,.wav,.m4a,.aac"
                        style={{ display: "none" }}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (!file) return;
                          void uploadBgmAudio(file);
                          event.currentTarget.value = "";
                        }}
                      />
                    </label>
                    <div className="meta-row" style={{ alignSelf: "center" }}>
                      <div className="mono muted">
                        {composeBgmAssetId
                          ? `已选BGM：${composeBgmName || composeBgmAssetId}`
                          : "未上传背景音乐（默认使用系统BGM）"}
                      </div>
                      {composeBgmAssetId ? (
                        <button
                          className="btn btn-ghost"
                          type="button"
                          onClick={() => {
                            setComposeBgmAssetId("");
                            setComposeBgmName("");
                          }}
                        >
                          改用系统BGM
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="compose-actions-row">
                    <button
                      className="btn btn-ghost"
                      disabled={
                        isJobRunning ||
                        (composeNarrationMode === "tts" && !composeTtsAvailable) ||
                        (composeNarrationMode === "upload" &&
                          !composeNarrationAssetId)
                      }
                      onClick={() => {
                        if (!ensureComposeNarrationReady()) return;
                        setComposePreviewMode("template");
                        trigger(`/episodes/${id}/compose`, buildComposePayload(true));
                      }}
                    >
                      <span className="btn-content">
                        <IconSearch size={15} />
                        生成模板小样（3-5秒）
                      </span>
                    </button>
                    <button
                      className="btn btn-primary"
                      disabled={
                        isJobRunning ||
                        (composeNarrationMode === "tts" && !composeTtsAvailable) ||
                        (composeNarrationMode === "upload" &&
                          !composeNarrationAssetId)
                      }
                      onClick={() => {
                        if (!ensureComposeNarrationReady()) return;
                        setComposePreviewMode("final");
                        trigger(`/episodes/${id}/compose`, buildComposePayload(false));
                      }}
                    >
                      <span className="btn-content">
                        <IconCompose size={15} />
                        {runningStageId === "stage-compose" && isJobRunning
                          ? "合成中..."
                          : `生成最终成片`}
                      </span>
                    </button>
                    <button
                      className="btn btn-ghost"
                      onClick={confirmCompose}
                      disabled={isJobRunning || !latestOutputMediaId}
                    >
                      <span className="btn-content">
                        <IconStudio size={15} />
                        最终确认系列视频
                      </span>
                    </button>
                  </div>
                  {latestOutputMediaId ? (
                    <p className="mono" style={{ marginTop: 10 }}>
                      成片输出：{latestOutputMediaId}
                    </p>
                  ) : (
                    <p className="muted" style={{ marginTop: 10 }}>
                      先生成最终成片，再执行“最终确认系列视频”。
                    </p>
                  )}
                </aside>
              </div>

              <section className="card compose-timeline-card">
                <div className="compose-timeline-head">
                  <p className="mono muted" style={{ margin: 0 }}>
                    时间轴
                  </p>
                  <span className="meta-pill">
                    分镜 {composeScenes.length} · {formatDuration(composeEstimatedDurationSec)}
                  </span>
                </div>

                <div className="compose-track">
                  <span className="compose-track-label">视频轨</span>
                  <div className="compose-track-lane">
                    {composeScenes.length > 0 ? (
                      <>
                        {composeIntroEnabled ? (
                          <div className="compose-transition-chip">
                            <span>片头片段</span>
                            <strong>{composeIntroDurationSec.toFixed(1)}s</strong>
                          </div>
                        ) : null}
                        {composeScenes.map((scene, index) => (
                          <button
                            type="button"
                            key={scene.id}
                            className={`compose-clip-chip ${
                              index === composeTimelineSceneIndex ? "active" : ""
                            }`}
                            style={{
                              flexGrow: Math.max(
                                1,
                                resolveRenderSceneDurationSec(scene.durationSec),
                              ),
                            }}
                            onClick={() => setComposeTimelineSceneIndex(index)}
                          >
                            <strong>分镜{scene.sceneIndex}</strong>
                            <span>
                              {formatDuration(
                                resolveRenderSceneDurationSec(scene.durationSec),
                              )}
                            </span>
                          </button>
                        ))}
                        {composeOutroEnabled ? (
                          <div className="compose-transition-chip">
                            <span>片尾片段</span>
                            <strong>{composeOutroDurationSec.toFixed(1)}s</strong>
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <div className="muted">暂无分镜视频，请先完成第三步。</div>
                    )}
                  </div>
                </div>

                <div className="compose-track">
                  <span className="compose-track-label">转场轨</span>
                  <div className="compose-track-lane">
                    {composeScenes.length > 1 ? (
                      Array.from({ length: composeScenes.length - 1 }).map(
                        (_, index) => (
                          <div className="compose-transition-chip" key={index}>
                            <span>
                              分镜{composeScenes[index].sceneIndex} → 分镜
                              {composeScenes[index + 1].sceneIndex}
                            </span>
                            <strong>
                              {composeTransitionType} · {composeTransitionDurationSec}s
                            </strong>
                          </div>
                        ),
                      )
                    ) : (
                      <div className="muted">至少需要2个分镜才会出现转场。</div>
                    )}
                  </div>
                </div>

                <div className="compose-track">
                  <span className="compose-track-label">调速轨</span>
                  <div className="compose-track-lane">
                    {composeSceneRateVisuals.length > 0 ? (
                      composeSceneRateVisuals.map((item, index) => (
                        <div
                          className={`compose-speed-chip ${
                            index === composeTimelineSceneIndex ? "active" : ""
                          }`}
                          key={item.sceneId}
                          style={{
                            flexGrow: Math.max(1, item.renderDurationSec),
                          }}
                        >
                          <strong>分镜{item.sceneIndex}</strong>
                          <span>
                            原 {item.sourceDurationSec.toFixed(1)}s → 调速后{" "}
                            {item.renderDurationSec.toFixed(1)}s
                          </span>
                          <div className="compose-speed-meter" aria-hidden="true">
                            <span style={{ width: `${item.meterPercent.toFixed(1)}%` }} />
                          </div>
                          <div className="compose-speed-meta">
                            <em
                              className={`compose-speed-badge ${item.speedState}`}
                            >
                              {item.speedLabel}
                            </em>
                            <em className="compose-speed-badge value">
                              {composePlaybackRateSafe.toFixed(2)}x
                            </em>
                            <em className="compose-speed-badge delta">
                              {item.deltaSec >= 0 ? "+" : ""}
                              {item.deltaSec.toFixed(1)}s
                            </em>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="muted">暂无分镜可进行调速可视化。</div>
                    )}
                  </div>
                </div>

                <div className="compose-track">
                  <span className="compose-track-label">音频轨</span>
                  <div className="compose-track-lane">
                    <div className="compose-audio-chip">
                      <strong>BGM</strong>
                      <span>
                        {composeBgmEnabled
                          ? composeBgmAssetId
                            ? `上传BGM · 音量 ${composeBgmVolume.toFixed(2)}`
                            : `${composeBgmPreset} · 音量 ${composeBgmVolume.toFixed(2)}`
                          : "已关闭"}
                      </span>
                    </div>
                    <div className="compose-audio-chip">
                      <strong>播放速率</strong>
                      <span>{composePlaybackRateSafe.toFixed(2)}x</span>
                    </div>
                    <div className="compose-audio-chip">
                      <strong>旁白</strong>
                      <span>
                        {composeNarrationMode === "tts"
                          ? `TTS · ${composeVoiceLabel}`
                          : composeNarrationAssetId
                            ? `上传音频 · ${composeNarrationName || "已选择"}`
                            : "未上传音频"}
                      </span>
                    </div>
                    <div className="compose-audio-chip">
                      <strong>字幕</strong>
                      <span>
                        {composeSubtitleEnabled
                          ? `${composeSubtitleStyle} · 底部${composeSubtitleBottomOffset}px`
                          : "已关闭"}
                      </span>
                    </div>
                  </div>
                </div>

                {activeComposeScene ? (
                  <div className="compose-scene-focus">
                    <div>
                      <p className="mono muted" style={{ margin: "0 0 6px" }}>
                        当前焦点分镜
                      </p>
                      <strong>
                        分镜 {activeComposeScene.sceneIndex} ·{" "}
                        {formatDuration(activeComposeSceneDuration)}
                      </strong>
                      <p className="muted" style={{ marginTop: 4 }}>
                        调速可视化：{composePlaybackRateSafe.toFixed(2)}x（原始约
                        {(
                          activeComposeScene?.durationSec && Number.isFinite(activeComposeScene.durationSec)
                            ? Math.max(2.5, activeComposeScene.durationSec)
                            : 4
                        ).toFixed(1)}
                        s → 调速后约 {activeComposeSceneDuration.toFixed(1)}s）
                      </p>
                      <p className="muted" style={{ marginTop: 6 }}>
                        {activeComposeScene.scriptText}
                      </p>
                    </div>
                    <div className="compose-scene-media-grid">
                      {activeComposeKeyframeUrl ? (
                        <div className="media-frame">
                          <img
                            src={activeComposeKeyframeUrl}
                            alt={`分镜${activeComposeScene.sceneIndex}关键帧`}
                          />
                        </div>
                      ) : null}
                      {activeComposeClipUrl ? (
                        <div className="media-frame">
                          <video
                            src={activeComposeClipUrl}
                            controls
                            playsInline
                            preload="metadata"
                          />
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </section>
            </div>
          </article>
        ) : null}
      </section>
    </section>
  );
}
