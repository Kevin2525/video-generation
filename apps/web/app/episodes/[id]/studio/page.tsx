'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { apiRequest } from '@/lib/api';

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

  const latestOutputMediaId = episode?.compositions.find((item) => item.output?.id)?.output?.id;
  const getMediaUrl = (media?: MediaPreview | null) => {
    if (!media) return '';
    return mediaPreviewUrls[media.id] ?? (media.bucket === 'external' ? media.objectKey : '');
  };

  return (
    <main className="page">
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <div>
          <h1 className="title" style={{ margin: 0 }}>
            创作工作台 · {loadingEpisode ? '加载中' : episode?.title ?? '加载失败'}
          </h1>
          <p className="muted">状态：{episode?.status ?? '-'}</p>
        </div>
        <Link href={episode ? `/series/${episode.series.id}` : '/series'} className="btn btn-ghost">
          返回系列
        </Link>
      </div>

      {error ? <p style={{ color: '#b42318' }}>{error}</p> : null}
      {job ? (
        <p className="card">
          当前任务 {job.id}：<strong>{job.status}</strong> {job.errorMessage ? `，错误：${job.errorMessage}` : ''}
        </p>
      ) : null}

      <section className="card" style={{ marginTop: 12 }}>
        <h2 className="title" style={{ marginTop: 0 }}>
          第一步：生成视频脚本
        </h2>
        <textarea
          className="textarea"
          rows={4}
          placeholder="输入文案/音频转写参考（多段可换行）"
          value={scriptInput}
          onChange={(e) => setScriptInput(e.target.value)}
        />
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button
            className="btn btn-primary"
            onClick={() => trigger(`/episodes/${id}/script/generate`, { textInputs: [scriptInput] })}
          >
            生成脚本
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => trigger(`/episodes/${id}/script/generate`, { textInputs: [scriptInput] })}
          >
            重新生成
          </button>
        </div>
        <form onSubmit={confirmScript} style={{ marginTop: 10 }}>
          <textarea
            className="textarea"
            rows={5}
            value={confirmedScript}
            onChange={(e) => setConfirmedScript(e.target.value)}
          />
          <button className="btn btn-primary" type="submit" style={{ marginTop: 8 }}>
            确认脚本
          </button>
        </form>
      </section>

      <section className="card" style={{ marginTop: 12 }}>
        <h2 className="title" style={{ marginTop: 0 }}>
          第二步：分镜关键帧
        </h2>
        <button className="btn btn-primary" onClick={() => trigger(`/episodes/${id}/scenes/keyframes/generate`)}>
          批量生成关键帧
        </button>
        <div className="grid" style={{ marginTop: 10 }}>
          {episode?.scenes.map((scene) => (
            <div className="card" key={scene.id}>
              <p>
                <strong>分镜 {scene.sceneIndex}</strong>：{scene.scriptText}
              </p>
              {scene.keyframes[0]?.media ? (
                <>
                  {getMediaUrl(scene.keyframes[0].media) ? (
                    <img
                      src={getMediaUrl(scene.keyframes[0].media)}
                      alt={`分镜${scene.sceneIndex}关键帧`}
                      style={{
                        width: '100%',
                        maxHeight: 320,
                        objectFit: 'cover',
                        borderRadius: 8,
                        border: '1px solid #e4e7ec',
                        marginBottom: 6,
                      }}
                    />
                  ) : null}
                  <p className="muted">关键帧：{scene.keyframes[0].media.objectKey}</p>
                </>
              ) : (
                <p className="muted">暂无关键帧</p>
              )}
              <button className="btn btn-ghost" onClick={() => regenerateKeyframe(scene.id)}>
                优化此关键帧
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="card" style={{ marginTop: 12 }}>
        <h2 className="title" style={{ marginTop: 0 }}>
          第三步：分镜视频分片
        </h2>
        <button className="btn btn-primary" onClick={() => trigger(`/episodes/${id}/scenes/clips/generate`)}>
          批量生成分镜视频
        </button>
        <div className="grid" style={{ marginTop: 10 }}>
          {episode?.scenes.map((scene) => (
            <div className="card" key={scene.id}>
              <p>
                <strong>分镜 {scene.sceneIndex}</strong>
              </p>
              {scene.clips[0]?.media ? (
                <>
                  {getMediaUrl(scene.clips[0].media) ? (
                    <video
                      src={getMediaUrl(scene.clips[0].media)}
                      controls
                      playsInline
                      preload="metadata"
                      style={{
                        width: '100%',
                        maxHeight: 320,
                        borderRadius: 8,
                        border: '1px solid #e4e7ec',
                        marginBottom: 6,
                        background: '#0f172a',
                      }}
                    />
                  ) : null}
                  <p className="muted">视频分片：{scene.clips[0].media.objectKey}</p>
                </>
              ) : (
                <p className="muted">暂无视频分片</p>
              )}
              <button className="btn btn-ghost" onClick={() => regenerateClip(scene.id)}>
                优化此视频分片
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="card" style={{ marginTop: 12 }}>
        <h2 className="title" style={{ marginTop: 0 }}>
          第四步：剪辑合成
        </h2>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 220px auto', gap: 8 }}>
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
            合成视频
          </button>
          <button className="btn btn-ghost" onClick={confirmCompose}>
            确认成片
          </button>
        </div>
        {latestOutputMediaId ? (
          <p style={{ marginTop: 10 }}>
            成片输出：{latestOutputMediaId}（可用 `GET /api/media/{latestOutputMediaId}/presigned-url` 下载）
          </p>
        ) : null}
      </section>
    </main>
  );
}
