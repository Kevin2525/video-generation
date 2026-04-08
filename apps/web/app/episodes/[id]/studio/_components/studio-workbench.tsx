'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import {
  IconBack,
  IconClip,
  IconCompose,
  IconFrame,
  IconScript,
  IconSearch,
  IconStudio,
} from '../../../../components/ui-icons';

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
      imageAsset?: { id: string; objectKey: string; bucket: string; provider?: string } | null;
    }>;
  };
  scripts: { id: string; rewrittenText: string | null; confirmedText: string | null; version: number }[];
  scenes: Array<{
    id: string;
    sceneIndex: number;
    scriptText: string;
    keyframes: Array<{
      id: string;
      prompt?: string | null;
      media?: { id: string; objectKey: string; bucket: string; provider?: string } | null;
    }>;
    clips: Array<{
      id: string;
      prompt?: string | null;
      media?: { id: string; objectKey: string; bucket: string; provider?: string } | null;
    }>;
  }>;
  compositions: Array<{ id: string; status: string; output?: { id: string } | null }>;
};

type JobTask = {
  id: string;
  status: string;
  type?: string;
  retryCount?: number;
  maxRetries?: number;
  errorMessage?: string | null;
};

type MediaPreview = { id: string; objectKey: string; bucket: string; provider?: string };
type SeriesCharacter = NonNullable<EpisodeDetail['series']['characters']>[number];

export type StudioStep = 'script' | 'keyframes' | 'clips' | 'compose';
const SCENE_WINDOW_SIZE = 3;

type EpisodeStudioWorkbenchProps = {
  step: StudioStep;
};

function stageIdFromStep(step: StudioStep) {
  if (step === 'script') return 'stage-script';
  if (step === 'keyframes') return 'stage-keyframe';
  if (step === 'clips') return 'stage-clip';
  return 'stage-compose';
}

function stepRoute(episodeId: string, step: StudioStep) {
  return `/episodes/${episodeId}/studio/${step}`;
}

function clampWindowStart(value: number, total: number, windowSize = SCENE_WINDOW_SIZE) {
  const maxStart = Math.max(total - windowSize, 0);
  return Math.max(0, Math.min(value, maxStart));
}

function buildSceneHintLines(sceneText: string) {
  const lines: string[] = [];
  if (/(清晨|早晨|晨光|日出)/.test(sceneText)) {
    lines.push('时间氛围：清晨暖光、空气感、自然肤色。');
  } else if (/(夜|夜晚|深夜|黄昏|傍晚|霓虹)/.test(sceneText)) {
    lines.push('时间氛围：夜景低照度，保留高光层次和人物轮廓。');
  }

  if (/(卧室|客厅|室内|房间|教室|办公室|厨房|书房)/.test(sceneText)) {
    lines.push('空间氛围：室内构图，环境元素与人物关系自然。');
  } else if (/(街道|公园|海边|山|操场|天台|户外|公路)/.test(sceneText)) {
    lines.push('空间氛围：户外景深与层次更明显，增强现场感。');
  }

  if (/(奔跑|跑|走|推门|开门|转身|抬头|回头|拥抱|挥手)/.test(sceneText)) {
    lines.push('动作重点：突出动作瞬间，避免站桩式摆拍。');
  } else if (/(坐|写|阅读|思考|发呆|凝视|对话|倾听)/.test(sceneText)) {
    lines.push('动作重点：细节表情与手部动作自然克制。');
  }

  if (/(坚定|勇气|希望|治愈|温柔|放松|平静|自信)/.test(sceneText)) {
    lines.push('情绪重点：神态自然，不夸张。');
  }
  return lines;
}

function removeLegacyStylePhrase(style?: string) {
  if (!style) return '';
  return style
    .replaceAll('温暖低饱和色调，快剪日常碎片+慢镜头感悟时刻，bgm轻柔转励志，节奏张弛有度', '')
    .replace(
      /温暖低饱和色调\s*[，,、;；]?\s*快剪日常碎片\+?慢镜头感悟时刻\s*[，,、;；]?\s*bgm轻柔转励志\s*[，,、;；]?\s*节奏张弛有度/g,
      '',
    )
    .replace(/\s{2,}/g, ' ')
    .replace(/^[，,、;；\s]+|[，,、;；\s]+$/g, '')
    .trim();
}

function normalizeKeyframePromptText(prompt?: string | null) {
  if (!prompt) return '';
  return removeLegacyStylePhrase(prompt)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildSceneStyle(style: string | undefined, sceneText: string) {
  const sanitizedStyle = removeLegacyStylePhrase(style);
  let sceneStyle = '电影感写实风格';

  if (/(清晨|早晨|晨光|日出)/.test(sceneText)) {
    sceneStyle = '清晨写实电影风，暖光通透，层次柔和';
  } else if (/(夜|夜晚|深夜|黄昏|傍晚|霓虹)/.test(sceneText)) {
    sceneStyle = '夜景电影风，低照度高层次，冷暖对比明确';
  } else if (/(室内|卧室|客厅|书房|办公室|教室)/.test(sceneText)) {
    sceneStyle = '室内叙事写实风，空间关系清晰，人物与环境平衡';
  } else if (/(户外|街道|公园|海边|山|公路|操场)/.test(sceneText)) {
    sceneStyle = '户外电影纪实风，景深自然，环境氛围突出';
  }

  return sanitizedStyle ? `${sceneStyle}；融合系列调性：${sanitizedStyle}` : sceneStyle;
}

function buildDefaultKeyframePrompt(sceneText: string, style?: string) {
  const sceneHintLines = buildSceneHintLines(sceneText);
  return [
    `风格：${buildSceneStyle(style, sceneText)}`,
    `分镜内容：${sceneText}`,
    '生成要求：角色主体保持与参考图同一人物身份（脸型、五官、发型、年龄感一致）。',
    `场景协调：动作、服装、妆造、道具、机位和光线以当前分镜内容为准，不照搬参考图。${
      sceneHintLines.length > 0 ? `\n${sceneHintLines.join('\n')}` : ''
    }`,
    '背景要求：背景必须根据当前分镜重建，不沿用参考图背景布局与机位。',
    '分镜差异：避免与其他分镜重复同一动作和同款穿搭（除非脚本明确要求）。',
    '画面约束：1080x1920竖屏，禁止字幕、文字、logo、水印与任何可读字符。',
  ].join('\n');
}

export function EpisodeStudioWorkbench({ step }: EpisodeStudioWorkbenchProps) {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [episode, setEpisode] = useState<EpisodeDetail | null>(null);
  const [scriptInput, setScriptInput] = useState('');
  const [confirmedScript, setConfirmedScript] = useState('');
  const [composeVoice, setComposeVoice] = useState('female_zh');
  const [job, setJob] = useState<JobTask | null>(null);
  const [jobProgress, setJobProgress] = useState(0);
  const [jobPollCount, setJobPollCount] = useState(0);
  const [jobActionHint, setJobActionHint] = useState('');
  const [requestedStageId, setRequestedStageId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loadingEpisode, setLoadingEpisode] = useState(true);
  const [mediaPreviewUrls, setMediaPreviewUrls] = useState<Record<string, string>>({});
  const [outputPreviewUrl, setOutputPreviewUrl] = useState('');
  const [keyframeSceneCursor, setKeyframeSceneCursor] = useState(0);
  const [clipSceneCursor, setClipSceneCursor] = useState(0);
  const [keyframePromptMap, setKeyframePromptMap] = useState<Record<string, string>>({});
  const [clipPromptMap, setClipPromptMap] = useState<Record<string, string>>({});
  const [confirmingScript, setConfirmingScript] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [seriesCharactersFallback, setSeriesCharactersFallback] = useState<SeriesCharacter[]>([]);
  const [selectedCharacterIds, setSelectedCharacterIds] = useState<string[]>([]);

  const currentStageId = useMemo(() => stageIdFromStep(step), [step]);
  const scriptConfirmToastKey = `studio:script-confirmed:${id}`;

  function isRunningStatus(status?: string) {
    return status === 'PENDING' || status === 'RUNNING';
  }

  const isJobRunning = isRunningStatus(job?.status);

  function inferStageFromPath(path: string) {
    if (path.includes('/script/generate')) return 'stage-script';
    if (path.includes('/scenes/keyframes/generate')) return 'stage-keyframe';
    if (path.includes('/scenes/clips/generate')) return 'stage-clip';
    if (path.includes('/compose')) return 'stage-compose';
    return null;
  }

  function inferActionHintFromStage(stageId: string | null) {
    if (stageId === 'stage-script') return '正在生成并改写视频脚本';
    if (stageId === 'stage-keyframe') return '正在批量生成分镜关键帧';
    if (stageId === 'stage-clip') return '正在批量生成分镜视频分片';
    if (stageId === 'stage-compose') return '正在执行剪辑合成';
    return '任务执行中';
  }

  function stageFromJobType(type?: string) {
    if (type === 'SCRIPT_GENERATION') return 'stage-script';
    if (type === 'KEYFRAME_GENERATION') return 'stage-keyframe';
    if (type === 'CLIP_GENERATION') return 'stage-clip';
    if (type === 'COMPOSITION') return 'stage-compose';
    return requestedStageId;
  }

  function statusText(status: string) {
    if (status === 'PENDING') return '排队中';
    if (status === 'RUNNING') return '运行中';
    if (status === 'SUCCEEDED') return '已完成';
    if (status === 'FAILED') return '失败';
    if (status === 'CANCELED') return '已取消';
    return status;
  }

  function statusClass(status: string) {
    if (status === 'FAILED') return 'status-pill error';
    if (status === 'PENDING' || status === 'RUNNING') return 'status-pill warn';
    return 'status-pill';
  }

  function resolveErrorMessage(err: unknown, fallback: string) {
    if (err instanceof Error) {
      if (err.message.startsWith('401')) {
        router.replace('/login');
        return '登录状态已失效，请重新登录';
      }
      return err.message;
    }
    return fallback;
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
      setError('');
    } catch (err) {
      setError(resolveErrorMessage(err, '加载失败'));
    } finally {
      setLoadingEpisode(false);
    }
  }

  async function checkJob(jobId: string) {
    const detail = await apiRequest<JobTask>(`/jobs/${jobId}`);
    setJob(detail);
    setJobPollCount((count) => count + 1);
    if (detail.status === 'SUCCEEDED' || detail.status === 'FAILED') {
      setJobProgress(100);
      setRequestedStageId(stageFromJobType(detail.type));
      await loadEpisode();
    }
  }

  async function trigger(path: string, body?: Record<string, unknown>) {
    if (isJobRunning) return;
    setError('');
    try {
      const stageId = inferStageFromPath(path);
      const result = await apiRequest<JobTask>(path, {
        method: 'POST',
        body: JSON.stringify(body ?? {}),
      });
      setRequestedStageId(stageId);
      setJobActionHint(inferActionHintFromStage(stageId));
      setJobPollCount(0);
      setJobProgress(8);
      setJob({
        id: result.id,
        status: result.status ?? 'PENDING',
        type: result.type,
        retryCount: result.retryCount,
        maxRetries: result.maxRetries,
      });
    } catch (err) {
      setError(resolveErrorMessage(err, '触发任务失败'));
    }
  }

  useEffect(() => {
    loadEpisode();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    setSeriesCharactersFallback([]);
    setSelectedCharacterIds([]);
  }, [id]);

  useEffect(() => {
    if (!episode?.series?.id) return;
    const episodeCharacters = episode.series.characters ?? [];
    if (episodeCharacters.length > 0) {
      setSeriesCharactersFallback(episodeCharacters);
      return;
    }

    let canceled = false;
    apiRequest<{ characters?: SeriesCharacter[] }>(`/series/${episode.series.id}`)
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
      (episode?.series?.characters?.length ? episode.series.characters : seriesCharactersFallback) ?? [];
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
  }, [episode?.series?.characters, seriesCharactersFallback, selectedCharacterIds]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const message = window.sessionStorage.getItem(scriptConfirmToastKey);
    if (!message) return;
    setToastMessage(message);
    window.sessionStorage.removeItem(scriptConfirmToastKey);
  }, [scriptConfirmToastKey]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(''), 2800);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
    if (!job?.id) return;
    const timer = setInterval(() => {
      checkJob(job.id).catch((err) => {
        setError(resolveErrorMessage(err, '任务状态查询失败'));
      });
    }, 2000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id]);

  useEffect(() => {
    if (!job || !isRunningStatus(job.status)) return;
    const timer = setInterval(() => {
      setJobProgress((prev) => {
        const cap = job.status === 'PENDING' ? 35 : 92;
        if (prev >= cap) return prev;
        const delta = job.status === 'PENDING' ? 1.6 : 2.4;
        return Math.min(cap, prev + delta);
      });
    }, 900);
    return () => clearInterval(timer);
  }, [job?.id, job?.status]);

  useEffect(() => {
    if (!episode) return;
    const episodeCharacters = episode.series?.characters ?? [];
    const effectiveCharacters = episodeCharacters.length > 0 ? episodeCharacters : seriesCharactersFallback;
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
        if (media.bucket === 'external') {
          return [media.id, media.objectKey] as const;
        }
        const signed = await apiRequest<{ url: string }>(`/media/${media.id}/presigned-url`);
        return [media.id, signed.url] as const;
      }),
    )
      .then((entries) => {
        if (canceled) return;
        setMediaPreviewUrls((prev) => ({ ...prev, ...Object.fromEntries(entries) }));
      })
      .catch((err) => {
        if (canceled) return;
        setError(resolveErrorMessage(err, '媒体预览地址获取失败'));
      });

    return () => {
      canceled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episode, seriesCharactersFallback]);

  const latestOutputMediaId = episode?.compositions.find((item) => item.output?.id)?.output?.id;

  useEffect(() => {
    if (!latestOutputMediaId) {
      setOutputPreviewUrl('');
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
        setOutputPreviewUrl('');
      });
    return () => {
      canceled = true;
    };
  }, [latestOutputMediaId]);

  async function confirmScript(event: FormEvent) {
    event.preventDefault();
    if (confirmingScript) return;
    setError('');
    setConfirmingScript(true);
    try {
      await apiRequest(`/episodes/${id}/script/confirm`, {
        method: 'PUT',
        body: JSON.stringify({ confirmedText: confirmedScript }),
      });
      await loadEpisode();
      const message = '脚本确认成功，已自动进入下一步：关键帧生成';
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(scriptConfirmToastKey, message);
      }
      router.push(stepRoute(id, 'keyframes'));
    } catch (err) {
      setError(resolveErrorMessage(err, '脚本确认失败'));
    } finally {
      setConfirmingScript(false);
    }
  }

  async function regenerateKeyframe(sceneId: string, prompt?: string) {
    try {
      const normalizedPrompt = normalizeKeyframePromptText(prompt);
      await apiRequest(`/scenes/${sceneId}/keyframe`, {
        method: 'PUT',
        body: JSON.stringify({
          prompt: normalizedPrompt || undefined,
          referenceImageUrl: primaryCharacterReferenceUrl || undefined,
        }),
      });
      await loadEpisode();
    } catch (err) {
      setError(resolveErrorMessage(err, '关键帧优化失败'));
    }
  }

  async function regenerateClip(sceneId: string, prompt?: string) {
    try {
      await apiRequest(`/scenes/${sceneId}/clip`, {
        method: 'PUT',
        body: JSON.stringify({ prompt: prompt?.trim() || undefined }),
      });
      await loadEpisode();
    } catch (err) {
      setError(resolveErrorMessage(err, '视频分片优化失败'));
    }
  }

  async function confirmCompose() {
    try {
      await apiRequest(`/episodes/${id}/compose/confirm`, {
        method: 'PUT',
        body: JSON.stringify({}),
      });
      await loadEpisode();
    } catch (err) {
      setError(resolveErrorMessage(err, '成片确认失败'));
    }
  }

  const getMediaUrl = (media?: MediaPreview | null) => {
    if (!media) return '';
    return mediaPreviewUrls[media.id] ?? (media.bucket === 'external' ? media.objectKey : '');
  };

  const getCharacterReferenceUrl = (character: SeriesCharacter) => {
    const media = character.imageAsset;
    if (media?.id && mediaPreviewUrls[media.id]) {
      return mediaPreviewUrls[media.id];
    }
    if (media?.bucket === 'external') {
      return media.objectKey;
    }
    return character.referenceImageUrl ?? '';
  };

  const isPlaceholderClipMedia = (media?: MediaPreview | null, resolvedUrl?: string) => {
    if (!media) return false;
    const raw = `${media.objectKey || ''} ${resolvedUrl || ''}`.toLowerCase();
    const provider = (media.provider ?? '').toLowerCase();
    return provider === 'fallback' || raw.includes('samplelib.com/lib/preview/mp4/sample-5s.mp4');
  };

  useEffect(() => {
    if (!episode) return;
    setKeyframeSceneCursor((prev) => clampWindowStart(prev, episode.scenes.length));
    setClipSceneCursor((prev) => clampWindowStart(prev, episode.scenes.length));
    setKeyframePromptMap((prev) => {
      const next = { ...prev };
      for (const scene of episode.scenes) {
        const defaultPrompt = buildDefaultKeyframePrompt(scene.scriptText, episode.series?.style);
        const latestPrompt = normalizeKeyframePromptText(scene.keyframes[0]?.prompt);
        if (typeof next[scene.id] !== 'string') {
          next[scene.id] = latestPrompt || defaultPrompt;
          continue;
        }
        if (!next[scene.id]) {
          next[scene.id] = latestPrompt || defaultPrompt;
        }
      }
      return next;
    });
    setClipPromptMap((prev) => {
      const next = { ...prev };
      for (const scene of episode.scenes) {
        if (typeof next[scene.id] !== 'string') {
          next[scene.id] = scene.clips[0]?.prompt ?? '';
          continue;
        }
        if (!next[scene.id] && scene.clips[0]?.prompt) {
          next[scene.id] = scene.clips[0].prompt ?? '';
        }
      }
      return next;
    });
  }, [episode]);

  const keyframeScenes = episode?.scenes ?? [];
  const clipScenes = episode?.scenes ?? [];
  const episodeCharacters = episode?.series?.characters ?? [];
  const seriesCharacters = episodeCharacters.length > 0 ? episodeCharacters : seriesCharactersFallback;
  const selectedCharacterReferenceUrls = seriesCharacters
    .filter((character) => selectedCharacterIds.includes(character.id))
    .map((character) => getCharacterReferenceUrl(character))
    .filter((value): value is string => Boolean(value));
  const primaryCharacterReferenceUrl = selectedCharacterReferenceUrls[0] ?? '';
  const requiresCharacterSelection = seriesCharacters.length > 0;
  const canBatchGenerateKeyframes = !isJobRunning && (!requiresCharacterSelection || selectedCharacterReferenceUrls.length > 0);
  const keyframeMaxStart = Math.max(keyframeScenes.length - SCENE_WINDOW_SIZE, 0);
  const clipMaxStart = Math.max(clipScenes.length - SCENE_WINDOW_SIZE, 0);
  const visibleKeyframeScenes = keyframeScenes.slice(keyframeSceneCursor, keyframeSceneCursor + SCENE_WINDOW_SIZE);
  const visibleClipScenes = clipScenes.slice(clipSceneCursor, clipSceneCursor + SCENE_WINDOW_SIZE);

  const runningStageId = isJobRunning ? stageFromJobType(job?.type) : null;
  const stageItems = [
    {
      id: 'stage-script',
      step: 'script' as const,
      title: '脚本改写',
      icon: <IconScript size={14} />,
      ready: Boolean(episode?.scripts?.[0]?.confirmedText || episode?.scripts?.[0]?.rewrittenText),
      running: runningStageId === 'stage-script',
    },
    {
      id: 'stage-keyframe',
      step: 'keyframes' as const,
      title: '关键帧生成',
      icon: <IconFrame size={14} />,
      ready: Boolean(episode?.scenes?.some((scene) => Boolean(scene.keyframes?.[0]?.media))),
      running: runningStageId === 'stage-keyframe',
    },
    {
      id: 'stage-clip',
      step: 'clips' as const,
      title: '分镜视频',
      icon: <IconClip size={14} />,
      ready: Boolean(
        episode?.scenes?.some((scene) => {
          const media = scene.clips?.[0]?.media;
          if (!media) return false;
          return !isPlaceholderClipMedia(media, getMediaUrl(media));
        }),
      ),
      running: runningStageId === 'stage-clip',
    },
    {
      id: 'stage-compose',
      step: 'compose' as const,
      title: '视频剪辑',
      icon: <IconCompose size={14} />,
      ready: Boolean(latestOutputMediaId),
      running: runningStageId === 'stage-compose',
    },
  ];

  return (
    <section className="page page-fluid" aria-busy={loadingEpisode || isJobRunning}>
      <div className="page-actions-fixed">
        <Link href={episode ? `/series/${episode.series.id}` : '/series'} className="btn btn-ghost">
          <span className="btn-content">
            <IconBack size={15} />
            返回系列
          </span>
        </Link>
      </div>

      <section className="card glass-card header-row">
        <div>
          <h1 className="title hero-title">
            创作工作台 · {loadingEpisode ? '加载中' : episode?.title ?? '加载失败'}
          </h1>
          <div className="meta-row">
            <span className={statusClass(episode?.status ?? 'PENDING')}>状态：{episode?.status ?? '-'}</span>
            <span className="meta-pill">Studio Pipeline</span>
            <span className="meta-pill">{stageItems.find((item) => item.id === currentStageId)?.title}</span>
          </div>
        </div>
      </section>

      {toastMessage ? (
        <div className="studio-toast success" role="status" aria-live="polite">
          {toastMessage}
        </div>
      ) : null}

      {error ? <p style={{ color: 'var(--danger)' }}>{error}</p> : null}
      {isJobRunning ? (
        <section className="card studio-running-banner" style={{ marginTop: 12 }}>
          <div className="meta-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="studio-running-title">
              <span className="studio-running-dot" />
              {jobActionHint || '任务执行中'}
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
            <div className="studio-progress-fill" style={{ width: `${jobProgress}%` }} />
          </div>
        </section>
      ) : null}
      {job ? (
        <div className="card" style={{ marginTop: 12 }}>
          <div className="meta-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <span className={statusClass(job.status)}>当前任务：{statusText(job.status)}</span>
            <span className="meta-pill mono">{job.id}</span>
          </div>
          <div className="meta-row" style={{ marginTop: 8 }}>
            <span className="meta-pill">
              {jobActionHint || inferActionHintFromStage(stageFromJobType(job.type) ?? null)}
            </span>
            <span className="meta-pill mono">轮询次数：{jobPollCount}</span>
            {typeof job.retryCount === 'number' && typeof job.maxRetries === 'number' ? (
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
              <div className="studio-progress-fill" style={{ width: `${jobProgress}%` }} />
            </div>
          ) : null}
          {job.errorMessage ? (
            <p style={{ color: 'var(--danger)', marginBottom: 0, marginTop: 8 }}>错误：{job.errorMessage}</p>
          ) : null}
        </div>
      ) : null}

      <section className="card glass-card studio-step-topbar" style={{ marginTop: 12 }}>
        <div className="studio-step-tabs">
          {stageItems.map((stageItem, index) => (
            <Link
              key={stageItem.id}
              href={stepRoute(id, stageItem.step)}
              className={`studio-step-link ${stageItem.ready ? 'ready' : ''} ${stageItem.running ? 'running' : ''} ${
                stageItem.id === currentStageId ? 'active' : ''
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
                <span className={`meta-pill ${stageItem.running ? 'studio-running-pill' : ''}`}>
                  {stageItem.running ? '运行中' : stageItem.ready ? '已完成' : '待处理'}
                </span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="studio-main" style={{ marginTop: 12 }}>
        {step === 'script' ? (
          <article className={`card glass-card studio-stage ${runningStageId === 'stage-script' ? 'studio-stage-running' : ''}`}>
            <h2 className="title section-title">第一步：脚本改写</h2>
            <div className="studio-stage-grid">
              <div className="studio-edit-pane">
                <textarea
                  className="textarea"
                  rows={5}
                  placeholder="输入文案/音频转写参考（多段可换行）"
                  value={scriptInput}
                  onChange={(e) => setScriptInput(e.target.value)}
                />
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button
                    className="btn btn-primary"
                    disabled={isJobRunning}
                    onClick={() => trigger(`/episodes/${id}/script/generate`, { textInputs: [scriptInput] })}
                  >
                    <span className="btn-content">
                      <IconScript size={15} />
                      {runningStageId === 'stage-script' && isJobRunning ? '脚本生成中...' : '生成脚本'}
                    </span>
                  </button>
                  <button
                    className="btn btn-ghost"
                    disabled={isJobRunning}
                    onClick={() => trigger(`/episodes/${id}/script/generate`, { textInputs: [scriptInput] })}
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
                    disabled={isJobRunning || confirmingScript}
                  >
                    <span className="btn-content">
                      <IconStudio size={15} />
                      {confirmingScript ? '确认中...' : '确认脚本'}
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
                    <p style={{ whiteSpace: 'pre-wrap', marginBottom: 0 }}>{confirmedScript}</p>
                  ) : (
                    <p className="muted">暂无确认脚本，先生成并确认第一步内容。</p>
                  )}
                </div>
              </div>
            </div>
          </article>
        ) : null}

        {step === 'keyframes' ? (
          <article className={`card glass-card studio-stage ${runningStageId === 'stage-keyframe' ? 'studio-stage-running' : ''}`}>
            <h2 className="title section-title">第二步：关键帧生成</h2>
            <div className="studio-edit-pane">
              <button
                className="btn btn-primary"
                disabled={!canBatchGenerateKeyframes}
                onClick={() =>
                  trigger(`/episodes/${id}/scenes/keyframes/generate`, {
                    selectedCharacterIds: requiresCharacterSelection ? selectedCharacterIds : undefined,
                  })
                }
              >
                <span className="btn-content">
                  <IconFrame size={15} />
                  {runningStageId === 'stage-keyframe' && isJobRunning ? '关键帧生成中...' : '批量生成关键帧'}
                </span>
              </button>
              <p className="muted" style={{ marginBottom: 0 }}>
                先选择角色参考图，再批量生成关键帧。参考图仅用于锁定角色身份，动作与服装会按分镜场景自动匹配。
              </p>
              {requiresCharacterSelection && selectedCharacterReferenceUrls.length === 0 ? (
                <p style={{ color: 'var(--danger)', marginBottom: 0 }}>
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
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10 }}>
                    {seriesCharacters.map((character) => {
                      const previewUrl = getCharacterReferenceUrl(character);
                      const selected = selectedCharacterIds.includes(character.id);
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
                                return prev.filter((idItem) => idItem !== character.id);
                              }
                              return [...prev, character.id];
                            });
                          }}
                          style={{
                            padding: 8,
                            textAlign: 'left',
                            borderColor: selected ? 'rgba(79, 140, 231, 0.65)' : undefined,
                            boxShadow: selected ? '0 0 0 2px rgba(79, 140, 231, 0.18)' : undefined,
                            cursor: disabledSelect ? 'not-allowed' : 'pointer',
                            opacity: disabledSelect ? 0.7 : 1,
                          }}
                        >
                          <p className="mono muted" style={{ marginTop: 0, marginBottom: 6 }}>
                            <input
                              type="checkbox"
                              checked={selected}
                              readOnly
                              style={{ marginRight: 6, verticalAlign: 'middle' }}
                            />
                            {character.name || '角色'}
                          </p>
                          {previewUrl ? (
                            <div className="media-frame">
                              <img src={previewUrl} alt={`${character.name || '角色'}参考图`} />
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
                    <span className="meta-pill">总分镜：{keyframeScenes.length}</span>
                    <span className="meta-pill mono">
                      当前展示：{keyframeSceneCursor + 1}-{Math.min(keyframeSceneCursor + SCENE_WINDOW_SIZE, keyframeScenes.length)}
                    </span>
                  </div>
                  <div className="scene-carousel-actions">
                    <button
                      className="btn btn-ghost"
                      type="button"
                      disabled={keyframeSceneCursor <= 0}
                      onClick={() => setKeyframeSceneCursor((prev) => clampWindowStart(prev - 1, keyframeScenes.length))}
                    >
                      向左
                    </button>
                    <button
                      className="btn btn-ghost"
                      type="button"
                      disabled={keyframeSceneCursor >= keyframeMaxStart}
                      onClick={() => setKeyframeSceneCursor((prev) => clampWindowStart(prev + 1, keyframeScenes.length))}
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
                        index >= keyframeSceneCursor && index < keyframeSceneCursor + SCENE_WINDOW_SIZE ? 'active' : ''
                      }`}
                      onClick={() => setKeyframeSceneCursor(clampWindowStart(index, keyframeScenes.length))}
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
                      {scene.keyframes[0]?.media && getMediaUrl(scene.keyframes[0].media) ? (
                        <div className="media-frame">
                          <img src={getMediaUrl(scene.keyframes[0].media)} alt={`分镜${scene.sceneIndex}关键帧`} />
                        </div>
                      ) : (
                        <div className="preview-empty">
                          <p className="muted">暂无关键帧</p>
                        </div>
                      )}
                      <label className="mono muted" htmlFor={`kf-prompt-${scene.id}`}>
                        关键帧提示语
                      </label>
                      <textarea
                        id={`kf-prompt-${scene.id}`}
                        className="textarea"
                        rows={4}
                        value={keyframePromptMap[scene.id] ?? ''}
                        onChange={(event) => setKeyframePromptMap((prev) => ({ ...prev, [scene.id]: event.target.value }))}
                        placeholder="已预填场景一致性模板，可继续微调后重生成该分镜关键帧"
                      />
                      <button
                        className="btn btn-primary"
                        type="button"
                        disabled={isJobRunning || (seriesCharacters.length > 0 && !primaryCharacterReferenceUrl)}
                        onClick={() => regenerateKeyframe(scene.id, keyframePromptMap[scene.id])}
                      >
                        <span className="btn-content">
                          <IconSearch size={15} />
                          优化并重生成关键帧
                        </span>
                      </button>
                    </article>
                  ))}
                </div>

                {keyframeMaxStart > 0 ? (
                  <div className="scene-scrollbar-wrap">
                    <label className="mono muted" htmlFor="scene-keyframe-scroll">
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
                      onChange={(event) => setKeyframeSceneCursor(Number(event.target.value))}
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

        {step === 'clips' ? (
          <article className={`card glass-card studio-stage ${runningStageId === 'stage-clip' ? 'studio-stage-running' : ''}`}>
            <h2 className="title section-title">第三步：分镜视频</h2>
            <div className="studio-edit-pane">
              <button
                className="btn btn-primary"
                disabled={isJobRunning}
                onClick={() => trigger(`/episodes/${id}/scenes/clips/generate`)}
              >
                <span className="btn-content">
                  <IconClip size={15} />
                  {runningStageId === 'stage-clip' && isJobRunning ? '分镜视频生成中...' : '批量生成分镜视频'}
                </span>
              </button>
              <p className="muted" style={{ marginBottom: 0 }}>
                自动使用专业视频提示语生成器，统一生成 1080x1920 竖屏视频；左右切换分镜查看文本、视频与提示语。
              </p>
            </div>

            {clipScenes.length > 0 ? (
              <div className="card scene-carousel" style={{ marginTop: 10 }}>
                <div className="scene-index-toolbar">
                  <div className="scene-index-info">
                    <span className="meta-pill">总分镜：{clipScenes.length}</span>
                    <span className="meta-pill mono">
                      当前展示：{clipSceneCursor + 1}-{Math.min(clipSceneCursor + SCENE_WINDOW_SIZE, clipScenes.length)}
                    </span>
                  </div>
                  <div className="scene-carousel-actions">
                    <button
                      className="btn btn-ghost"
                      type="button"
                      disabled={clipSceneCursor <= 0}
                      onClick={() => setClipSceneCursor((prev) => clampWindowStart(prev - 1, clipScenes.length))}
                    >
                      向左
                    </button>
                    <button
                      className="btn btn-ghost"
                      type="button"
                      disabled={clipSceneCursor >= clipMaxStart}
                      onClick={() => setClipSceneCursor((prev) => clampWindowStart(prev + 1, clipScenes.length))}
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
                        index >= clipSceneCursor && index < clipSceneCursor + SCENE_WINDOW_SIZE ? 'active' : ''
                      }`}
                      onClick={() => setClipSceneCursor(clampWindowStart(index, clipScenes.length))}
                    >
                      分镜 {scene.sceneIndex}
                    </button>
                  ))}
                </div>

                <div className="scene-card-grid">
                  {visibleClipScenes.map((scene) => {
                    const clipMedia = scene.clips[0]?.media;
                    const clipUrl = getMediaUrl(clipMedia);
                    const isPlaceholderClip = isPlaceholderClipMedia(clipMedia, clipUrl);
                    return (
                      <article className="card scene-card" key={scene.id}>
                        <p style={{ marginTop: 0 }}>
                          <strong>分镜 {scene.sceneIndex}：</strong>
                          {scene.scriptText}
                        </p>
                        {clipMedia && clipUrl && !isPlaceholderClip ? (
                          <div className="media-frame">
                            <video src={clipUrl} controls playsInline preload="metadata" />
                          </div>
                        ) : (
                          <div className="preview-empty">
                            <p className="muted">{isPlaceholderClip ? '该分镜生成失败，请优化提示语后重生成' : '暂无视频分片'}</p>
                          </div>
                        )}
                        <label className="mono muted" htmlFor={`clip-prompt-${scene.id}`}>
                          视频提示语
                        </label>
                        <textarea
                          id={`clip-prompt-${scene.id}`}
                          className="textarea"
                          rows={4}
                          value={clipPromptMap[scene.id] ?? ''}
                          onChange={(event) => setClipPromptMap((prev) => ({ ...prev, [scene.id]: event.target.value }))}
                          placeholder="可编辑提示语后重新生成该分镜视频"
                        />
                        <button
                          className="btn btn-primary"
                          type="button"
                          disabled={isJobRunning}
                          onClick={() => regenerateClip(scene.id, clipPromptMap[scene.id])}
                        >
                          <span className="btn-content">
                            <IconSearch size={15} />
                            优化并重生成视频
                          </span>
                        </button>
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
                      onChange={(event) => setClipSceneCursor(Number(event.target.value))}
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

        {step === 'compose' ? (
          <article className={`card glass-card studio-stage ${runningStageId === 'stage-compose' ? 'studio-stage-running' : ''}`}>
            <h2 className="title section-title">第四步：视频剪辑</h2>
            <div className="studio-stage-grid">
              <div className="studio-edit-pane">
                <div className="compose-grid">
                  <input
                    className="input"
                    value={composeVoice}
                    onChange={(e) => setComposeVoice(e.target.value)}
                    placeholder="TTS音色（female_zh）"
                  />
                  <button
                    className="btn btn-primary"
                    disabled={isJobRunning}
                    onClick={() => trigger(`/episodes/${id}/compose`, { narrationMode: 'tts', voice: composeVoice })}
                  >
                    <span className="btn-content">
                      <IconCompose size={15} />
                      {runningStageId === 'stage-compose' && isJobRunning ? '合成中...' : '合成视频'}
                    </span>
                  </button>
                  <button className="btn btn-ghost" onClick={confirmCompose} disabled={isJobRunning}>
                    <span className="btn-content">
                      <IconStudio size={15} />
                      确认成片
                    </span>
                  </button>
                </div>
                {latestOutputMediaId ? (
                  <p className="mono" style={{ marginTop: 10 }}>
                    成片输出：{latestOutputMediaId}
                  </p>
                ) : (
                  <p className="muted" style={{ marginTop: 10 }}>
                    尚未生成成片，请先执行合成。
                  </p>
                )}
              </div>
              <div className="studio-preview-pane">
                <div className="card">
                  <p className="mono muted" style={{ marginTop: 0 }}>
                    FINAL PREVIEW
                  </p>
                  {outputPreviewUrl ? (
                    <div className="media-frame">
                      <video src={outputPreviewUrl} controls playsInline preload="metadata" />
                    </div>
                  ) : (
                    <div className="preview-empty">
                      <p className="muted">成片预览将在合成成功后显示</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </article>
        ) : null}
      </section>
    </section>
  );
}
