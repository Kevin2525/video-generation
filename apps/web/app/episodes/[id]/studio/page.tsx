'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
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
} from '../../../components/ui-icons';

type EpisodeDetail = {
  id: string;
  title: string;
  status: string;
  series: { id: string; title: string };
  scripts: { id: string; rewrittenText: string | null; confirmedText: string | null; version: number }[];
  scenes: Array<{
    id: string;
    sceneIndex: number;
    scriptText: string;
    keyframes: Array<{ id: string; media?: { id: string; objectKey: string; bucket: string } | null }>;
    clips: Array<{ id: string; media?: { id: string; objectKey: string; bucket: string } | null }>;
  }>;
  compositions: Array<{ id: string; status: string; output?: { id: string } | null }>;
};

type JobTask = { id: string; status: string; errorMessage?: string | null };
type MediaPreview = { id: string; objectKey: string; bucket: string };

export default function EpisodeStudioPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [episode, setEpisode] = useState<EpisodeDetail | null>(null);
  const [scriptInput, setScriptInput] = useState('');
  const [confirmedScript, setConfirmedScript] = useState('');
  const [composeVoice, setComposeVoice] = useState('female_zh');
  const [job, setJob] = useState<JobTask | null>(null);
  const [error, setError] = useState('');
  const [loadingEpisode, setLoadingEpisode] = useState(true);
  const [mediaPreviewUrls, setMediaPreviewUrls] = useState<Record<string, string>>({});
  const [outputPreviewUrl, setOutputPreviewUrl] = useState('');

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
    if (detail.status === 'SUCCEEDED' || detail.status === 'FAILED') {
      await loadEpisode();
    }
  }

  async function trigger(path: string, body?: Record<string, unknown>) {
    setError('');
    try {
      const result = await apiRequest<{ id: string }>(path, {
        method: 'POST',
        body: JSON.stringify(body ?? {}),
      });
      setJob({ id: result.id, status: 'PENDING' });
    } catch (err) {
      setError(resolveErrorMessage(err, '触发任务失败'));
    }
  }

  useEffect(() => {
    loadEpisode();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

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
    if (!episode) return;
    const medias = episode.scenes
      .flatMap((scene) => [scene.keyframes[0]?.media, scene.clips[0]?.media])
      .filter((media): media is MediaPreview => Boolean(media));
    const unresolved = medias.filter((media) => !mediaPreviewUrls[media.id]);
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
  }, [episode]);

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
    try {
      await apiRequest(`/episodes/${id}/script/confirm`, {
        method: 'PUT',
        body: JSON.stringify({ confirmedText: confirmedScript }),
      });
      await loadEpisode();
    } catch (err) {
      setError(resolveErrorMessage(err, '脚本确认失败'));
    }
  }

  async function regenerateKeyframe(sceneId: string) {
    try {
      await apiRequest(`/scenes/${sceneId}/keyframe`, {
        method: 'PUT',
        body: JSON.stringify({}),
      });
      await loadEpisode();
    } catch (err) {
      setError(resolveErrorMessage(err, '关键帧优化失败'));
    }
  }

  async function regenerateClip(sceneId: string) {
    try {
      await apiRequest(`/scenes/${sceneId}/clip`, {
        method: 'PUT',
        body: JSON.stringify({}),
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

  const stageItems = [
    {
      id: 'stage-script',
      title: '脚本改写',
      icon: <IconScript size={14} />,
      ready: Boolean(episode?.scripts?.[0]?.confirmedText || episode?.scripts?.[0]?.rewrittenText),
    },
    {
      id: 'stage-keyframe',
      title: '关键帧生成',
      icon: <IconFrame size={14} />,
      ready: Boolean(episode?.scenes?.some((scene) => Boolean(scene.keyframes?.[0]?.media))),
    },
    {
      id: 'stage-clip',
      title: '分镜视频',
      icon: <IconClip size={14} />,
      ready: Boolean(episode?.scenes?.some((scene) => Boolean(scene.clips?.[0]?.media))),
    },
    {
      id: 'stage-compose',
      title: '剪辑合成',
      icon: <IconCompose size={14} />,
      ready: Boolean(latestOutputMediaId),
    },
  ];

  return (
    <main className="page">
      <section className="card glass-card header-row">
        <div>
          <h1 className="title hero-title">
            创作工作台 · {loadingEpisode ? '加载中' : episode?.title ?? '加载失败'}
          </h1>
          <div className="meta-row">
            <span className={statusClass(episode?.status ?? 'PENDING')}>状态：{episode?.status ?? '-'}</span>
            <span className="meta-pill">Studio Pipeline</span>
          </div>
        </div>
        <Link href={episode ? `/series/${episode.series.id}` : '/series'} className="btn btn-ghost">
          <span className="btn-content">
            <IconBack size={15} />
            返回系列
          </span>
        </Link>
      </section>

      {error ? <p style={{ color: 'var(--danger)' }}>{error}</p> : null}
      {job ? (
        <div className="card" style={{ marginTop: 12 }}>
          <div className="meta-row">
            <span className={statusClass(job.status)}>当前任务：{job.status}</span>
            <span className="meta-pill mono">{job.id}</span>
          </div>
          {job.errorMessage ? (
            <p style={{ color: 'var(--danger)', marginBottom: 0, marginTop: 8 }}>错误：{job.errorMessage}</p>
          ) : null}
        </div>
      ) : null}
      <div className="studio-layout" style={{ marginTop: 12 }}>
        <aside className="card studio-sidebar">
          <h2 className="title section-title" style={{ marginBottom: 6 }}>
            创作流程
          </h2>
          <p className="muted" style={{ marginTop: 0, marginBottom: 10 }}>
            左侧步骤导航，右侧实时编辑与预览。
          </p>
          <div className="studio-step-tree">
            {stageItems.map((step, index) => (
              <a key={step.id} href={`#${step.id}`} className={`studio-step-link ${step.ready ? 'ready' : ''}`}>
                <span className="studio-step-num">{index + 1}</span>
                <span className="studio-step-meta">
                  <span className="studio-step-title">
                    <span className="btn-content">
                      {step.icon}
                      {step.title}
                    </span>
                  </span>
                  <span className="meta-pill">{step.ready ? '已完成' : '待处理'}</span>
                </span>
              </a>
            ))}
          </div>
        </aside>

        <section className="studio-main">
          <article id="stage-script" className="card glass-card studio-stage">
            <h2 className="title section-title">第一步：生成视频脚本</h2>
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
                    onClick={() => trigger(`/episodes/${id}/script/generate`, { textInputs: [scriptInput] })}
                  >
                    <span className="btn-content">
                      <IconScript size={15} />
                      生成脚本
                    </span>
                  </button>
                  <button
                    className="btn btn-ghost"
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
                  <button className="btn btn-primary" type="submit" style={{ marginTop: 8 }}>
                    <span className="btn-content">
                      <IconStudio size={15} />
                      确认脚本
                    </span>
                  </button>
                </form>
              </div>
              <div className="studio-preview-pane">
                <div className="card">
                  <p className="mono muted" style={{ marginTop: 0 }}>
                    SCRIPT PREVIEW
                  </p>
                  {confirmedScript ? <p style={{ whiteSpace: 'pre-wrap', marginBottom: 0 }}>{confirmedScript}</p> : null}
                  {!confirmedScript ? <p className="muted">暂无确认脚本，先生成并确认第一步内容。</p> : null}
                </div>
              </div>
            </div>
          </article>

          <article id="stage-keyframe" className="card glass-card studio-stage">
            <h2 className="title section-title">第二步：分镜关键帧</h2>
            <div className="studio-stage-grid">
              <div className="studio-edit-pane">
                <button className="btn btn-primary" onClick={() => trigger(`/episodes/${id}/scenes/keyframes/generate`)}>
                  <span className="btn-content">
                    <IconFrame size={15} />
                    批量生成关键帧
                  </span>
                </button>
                <p className="muted" style={{ marginBottom: 0 }}>
                  关键帧用于约束镜头构图和角色一致性，可对单个分镜二次优化。
                </p>
              </div>
              <div className="studio-preview-pane">
                <div className="grid">
                  {episode?.scenes.map((scene) => (
                    <div className="card" key={scene.id}>
                      <p>
                        <strong>分镜 {scene.sceneIndex}</strong>：{scene.scriptText}
                      </p>
                      {scene.keyframes[0]?.media ? (
                        <>
                          {getMediaUrl(scene.keyframes[0].media) ? (
                            <div className="media-frame" style={{ marginBottom: 8 }}>
                              <img src={getMediaUrl(scene.keyframes[0].media)} alt={`分镜${scene.sceneIndex}关键帧`} />
                            </div>
                          ) : null}
                          <p className="muted mono">关键帧：{scene.keyframes[0].media.objectKey}</p>
                        </>
                      ) : (
                        <p className="muted">暂无关键帧</p>
                      )}
                      <button className="btn btn-ghost" onClick={() => regenerateKeyframe(scene.id)}>
                        <span className="btn-content">
                          <IconSearch size={15} />
                          优化此关键帧
                        </span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </article>

          <article id="stage-clip" className="card glass-card studio-stage">
            <h2 className="title section-title">第三步：分镜视频分片</h2>
            <div className="studio-stage-grid">
              <div className="studio-edit-pane">
                <button className="btn btn-primary" onClick={() => trigger(`/episodes/${id}/scenes/clips/generate`)}>
                  <span className="btn-content">
                    <IconClip size={15} />
                    批量生成分镜视频
                  </span>
                </button>
                <p className="muted" style={{ marginBottom: 0 }}>
                  每个分镜生成 3-5 秒动态片段，支持单镜头重生成，不影响其他镜头。
                </p>
              </div>
              <div className="studio-preview-pane">
                <div className="grid">
                  {episode?.scenes.map((scene) => (
                    <div className="card" key={scene.id}>
                      <p>
                        <strong>分镜 {scene.sceneIndex}</strong>
                      </p>
                      {scene.clips[0]?.media ? (
                        <>
                          {getMediaUrl(scene.clips[0].media) ? (
                            <div className="media-frame" style={{ marginBottom: 8 }}>
                              <video src={getMediaUrl(scene.clips[0].media)} controls playsInline preload="metadata" />
                            </div>
                          ) : null}
                          <p className="muted mono">视频分片：{scene.clips[0].media.objectKey}</p>
                        </>
                      ) : (
                        <p className="muted">暂无视频分片</p>
                      )}
                      <button className="btn btn-ghost" onClick={() => regenerateClip(scene.id)}>
                        <span className="btn-content">
                          <IconSearch size={15} />
                          优化此视频分片
                        </span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </article>

          <article id="stage-compose" className="card glass-card studio-stage">
            <h2 className="title section-title">第四步：剪辑合成</h2>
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
                    onClick={() => trigger(`/episodes/${id}/compose`, { narrationMode: 'tts', voice: composeVoice })}
                  >
                    <span className="btn-content">
                      <IconCompose size={15} />
                      合成视频
                    </span>
                  </button>
                  <button className="btn btn-ghost" onClick={confirmCompose}>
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
        </section>
      </div>
    </main>
  );
}
