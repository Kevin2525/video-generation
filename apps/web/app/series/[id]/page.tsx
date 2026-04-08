'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { API_BASE_URL, apiRequest, getToken } from '@/lib/api';
import { IconBack, IconCompose, IconCopy, IconFrame, IconPlus } from '../../components/ui-icons';

interface SeriesDetail {
  id: string;
  title: string;
  style: string;
  characterProfile: string;
  coverPreviewUrl?: string | null;
  characters?: {
    id: string;
    name: string;
    profileText: string;
    imagePreviewUrl?: string | null;
  }[];
  episodes: { id: string; title: string; status: string; createdAt: string }[];
}

type CharacterDraft = {
  name: string;
  profileText: string;
  referenceImageUrl: string;
  referenceAssetId: string;
  imageAssetId: string;
  previewUrl: string;
  prompt: string;
  lastGeneratedPromptKey: string;
  generating: boolean;
  uploading: boolean;
  saving: boolean;
  error: string;
  success: string;
};

function buildCharacterPromptKey(style: string, profileText: string, referenceImageUrl: string) {
  return [style.trim(), profileText.trim(), referenceImageUrl.trim()].join('||');
}

function createCharacterDraft(): CharacterDraft {
  return {
    name: '',
    profileText: '',
    referenceImageUrl: '',
    referenceAssetId: '',
    imageAssetId: '',
    previewUrl: '',
    prompt: '',
    lastGeneratedPromptKey: '',
    generating: false,
    uploading: false,
    saving: false,
    error: '',
    success: '',
  };
}

export default function SeriesDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const token = useMemo(() => getToken(), []);
  const [series, setSeries] = useState<SeriesDetail | null>(null);
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [characterDraft, setCharacterDraft] = useState<CharacterDraft>(createCharacterDraft());

  function patchCharacterDraft(patch: Partial<CharacterDraft>) {
    setCharacterDraft((prev) => ({ ...prev, ...patch }));
  }

  function statusClass(status: string) {
    if (status === 'FAILED') return 'status-pill error';
    if (status === 'PENDING' || status === 'RUNNING') return 'status-pill warn';
    return 'status-pill';
  }

  async function load() {
    setLoading(true);
    try {
      const data = await apiRequest<SeriesDetail>(`/series/${id}`, { token });
      setSeries(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function createEpisode(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    const created = await apiRequest<{ id: string }>(`/series/${id}/episodes`, {
      method: 'POST',
      token,
      body: JSON.stringify({ title }),
    });
    router.push(`/episodes/${created.id}/studio/script`);
  }

  async function copySeries() {
    const copied = await apiRequest<{ id: string }>(`/series/${id}/copy`, {
      method: 'POST',
      token,
    });
    router.push(`/series/${copied.id}`);
  }

  async function uploadCharacterReferenceImage(file: File) {
    if (!token) {
      setError('登录状态已失效，请重新登录');
      router.replace('/login');
      return;
    }
    patchCharacterDraft({ uploading: true, error: '', success: '' });
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('mediaType', 'IMAGE');
      form.append('folder', 'series-reference');

      const response = await fetch(`${API_BASE_URL}/media/upload`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: form,
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`${response.status} ${response.statusText}: ${text}`);
      }
      const uploaded = (await response.json()) as {
        id: string;
        previewUrl?: string;
      };
      if (!uploaded.id || !uploaded.previewUrl) {
        throw new Error('上传成功但未返回可用预览地址');
      }
      patchCharacterDraft({
        uploading: false,
        referenceAssetId: uploaded.id,
        referenceImageUrl: uploaded.previewUrl,
        error: '',
      });
    } catch (err) {
      patchCharacterDraft({
        uploading: false,
        error: err instanceof Error ? err.message : '参考图上传失败',
      });
    }
  }

  async function generateCharacterImage(useReferenceAsFinal = false) {
    if (!series) {
      patchCharacterDraft({ error: '系列信息尚未加载完成' });
      return;
    }
    const promptKey = buildCharacterPromptKey(series.style, characterDraft.profileText, characterDraft.referenceImageUrl);
    if (!characterDraft.name.trim()) {
      patchCharacterDraft({ error: '请先填写角色名称' });
      return;
    }
    if (!characterDraft.profileText.trim() && !characterDraft.referenceImageUrl.trim()) {
      patchCharacterDraft({ error: '请填写角色描述或上传/输入参考图' });
      return;
    }
    patchCharacterDraft({ generating: true, error: '', success: '' });
    try {
      const result = await apiRequest<{
        assetId: string;
        imageUrl: string;
        prompt: string;
      }>('/series/characters/generate-image', {
        method: 'POST',
        token,
        body: JSON.stringify({
          style: series.style,
          name: characterDraft.name.trim(),
          profileText: characterDraft.profileText.trim(),
          referenceImageUrl: characterDraft.referenceImageUrl.trim() || undefined,
          referenceAssetId: characterDraft.referenceAssetId.trim() || undefined,
          useReferenceAsFinal,
        }),
      });

      patchCharacterDraft({
        generating: false,
        imageAssetId: result.assetId,
        referenceImageUrl: result.imageUrl,
        previewUrl: result.imageUrl,
        prompt: result.prompt,
        lastGeneratedPromptKey: useReferenceAsFinal ? '' : promptKey,
        error: '',
      });
    } catch (err) {
      patchCharacterDraft({
        generating: false,
        error: err instanceof Error ? err.message : '角色图生成失败',
      });
    }
  }

  async function addCharacterToSeries(event: FormEvent) {
    event.preventDefault();
    if (!characterDraft.name.trim()) {
      patchCharacterDraft({ error: '请先填写角色名称' });
      return;
    }
    if (!characterDraft.imageAssetId.trim()) {
      patchCharacterDraft({ error: '请先生成角色图或直接使用参考图' });
      return;
    }
    patchCharacterDraft({ saving: true, error: '', success: '' });
    try {
      await apiRequest(`/series/${id}/characters`, {
        method: 'POST',
        token,
        body: JSON.stringify({
          name: characterDraft.name.trim(),
          profileText: characterDraft.profileText.trim() || undefined,
          referenceImageUrl: characterDraft.referenceImageUrl.trim() || undefined,
          imageAssetId: characterDraft.imageAssetId.trim() || undefined,
          prompt: characterDraft.prompt.trim() || undefined,
          isConfirmed: true,
        }),
      });
      await load();
      setCharacterDraft({
        ...createCharacterDraft(),
        success: '新增角色成功，已更新到当前系列',
      });
    } catch (err) {
      patchCharacterDraft({
        saving: false,
        error: err instanceof Error ? err.message : '新增角色失败',
      });
      return;
    }
    patchCharacterDraft({ saving: false });
  }

  return (
    <section className="page page-fluid" aria-busy={loading}>
      <div className="page-actions-fixed">
        <button className="btn btn-ghost" onClick={copySeries}>
          <span className="btn-content">
            <IconCopy size={15} />
            复制为新系列
          </span>
        </button>
        <Link href="/series" className="btn btn-ghost">
          <span className="btn-content">
            <IconBack size={15} />
            返回列表
          </span>
        </Link>
      </div>

      <section className="card glass-card series-header-card">
        <div className="series-header-grid">
          <div className="series-header-main">
            <h1 className="title hero-title">{series?.title ?? '系列详情'}</h1>
            <div className="meta-row">
              <span className="meta-pill">Series Detail</span>
              <span className="meta-pill">Reusable Template</span>
            </div>
          </div>

          {series ? (
            <div className="series-header-preview">
              <div className="series-cover-frame series-cover-frame-compact series-cover-frame-topbar">
                {series.coverPreviewUrl ? (
                  <img
                    className="series-cover-image"
                    src={series.coverPreviewUrl}
                    alt={`${series.title} 封面`}
                    loading="lazy"
                    decoding="async"
                    width={1280}
                    height={720}
                  />
                ) : (
                  <div className="series-cover-fallback">
                    <p className="mono" style={{ margin: 0 }}>
                      SERIES PREVIEW
                    </p>
                  </div>
                )}
              </div>
              <div className="series-summary-panel series-summary-panel-topbar">
                <p className="series-summary-item">
                  <strong>视频风格：</strong>
                  {series.style}
                </p>
                <p className="series-summary-item">
                  <strong>角色形象：</strong>
                  {series.characterProfile}
                </p>
              </div>
            </div>
          ) : (
            <div className="series-header-preview-empty muted">加载系列预览中...</div>
          )}
        </div>
      </section>

      {error ? <p style={{ color: 'var(--danger)' }}>{error}</p> : null}
      {loading ? (
        <p className="muted" role="status" aria-live="polite">
          加载中...
        </p>
      ) : null}

      {series ? (
        <div className="series-detail-stack">
          <section className="card series-panel">
            <div className="series-section-head">
              <h3 className="title series-section-title">角色形象</h3>
              <span className="meta-pill mono">{(series.characters ?? []).length} ROLES</span>
            </div>
            <div className="series-character-strip">
              <form className="card glass-card series-character-card series-character-create-card" onSubmit={addCharacterToSeries}>
                <input
                  className="input"
                  placeholder="角色名称（例：晨光）"
                  value={characterDraft.name}
                  onChange={(e) => patchCharacterDraft({ name: e.target.value, error: '', success: '' })}
                />
                <textarea
                  className="textarea"
                  placeholder="角色描述（外观、服装、气质等）"
                  value={characterDraft.profileText}
                  onChange={(e) => patchCharacterDraft({ profileText: e.target.value, error: '', success: '' })}
                  rows={3}
                />
                <div className="series-reference-input-row">
                  <input
                    className="input"
                    placeholder="参考图片链接（可选）"
                    value={characterDraft.referenceImageUrl}
                    onChange={(e) => patchCharacterDraft({ referenceImageUrl: e.target.value, error: '', success: '' })}
                  />
                  <label className="btn btn-ghost series-image-upload-btn" title="上传参考图" aria-label="上传参考图">
                    <span className="btn-content">
                      <IconFrame size={15} />
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          uploadCharacterReferenceImage(file);
                        }
                        e.currentTarget.value = '';
                      }}
                    />
                  </label>
                </div>
                <div className="meta-row">
                  {characterDraft.uploading ? (
                    <span className="meta-pill" role="status" aria-live="polite">
                      上传中...
                    </span>
                  ) : null}
                  {!characterDraft.uploading && characterDraft.referenceAssetId ? (
                    <span className="meta-pill">已上传参考图</span>
                  ) : null}
                </div>

                <div className="series-generate-row">
                  <button
                    type="button"
                    className="btn btn-primary series-generate-btn"
                    disabled={characterDraft.generating || characterDraft.uploading}
                    onClick={() => generateCharacterImage(false)}
                  >
                    <span className="btn-content">
                      <IconFrame size={15} />
                      {characterDraft.generating
                        ? '生成中...'
                        : characterDraft.imageAssetId &&
                            characterDraft.lastGeneratedPromptKey ===
                              buildCharacterPromptKey(
                                series?.style ?? '',
                                characterDraft.profileText,
                                characterDraft.referenceImageUrl,
                              )
                          ? '重新生成'
                          : '生成角色图'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost series-generate-btn"
                    disabled={
                      characterDraft.generating ||
                      characterDraft.uploading ||
                      !characterDraft.referenceImageUrl.trim()
                    }
                    onClick={() => generateCharacterImage(true)}
                  >
                    <span className="btn-content">直接使用参考图</span>
                  </button>
                  {characterDraft.imageAssetId ? <span className="status-pill">已确认图像</span> : null}
                </div>

                {characterDraft.previewUrl ? (
                  <div className="series-character-preview series-character-preview-small">
                    <img
                      src={characterDraft.previewUrl}
                      alt={`${characterDraft.name || '新角色'} 形象`}
                      loading="lazy"
                      decoding="async"
                      width={1080}
                      height={1920}
                    />
                  </div>
                ) : null}

                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={characterDraft.saving || !characterDraft.imageAssetId.trim()}
                >
                  <span className="btn-content">
                    <IconPlus size={15} />
                    {characterDraft.saving ? '保存中...' : '添加到当前系列'}
                  </span>
                </button>

                {characterDraft.error ? (
                  <p style={{ color: 'var(--danger)', margin: 0, wordBreak: 'break-word' }}>{characterDraft.error}</p>
                ) : null}
                {characterDraft.success ? (
                  <p style={{ color: '#1f6a32', margin: 0 }}>{characterDraft.success}</p>
                ) : null}
              </form>

              {(series.characters ?? []).map((item) => (
                <article key={item.id} className="card series-character-card series-character-existing-card">
                  <strong>{item.name}</strong>
                  <p className="muted series-character-profile-text">{item.profileText}</p>
                  {item.imagePreviewUrl ? (
                    <div className="series-character-preview series-character-preview-small">
                      <img
                        src={item.imagePreviewUrl}
                        alt={`${item.name} 角色图`}
                        loading="lazy"
                        decoding="async"
                        width={1080}
                        height={1920}
                      />
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          </section>

          <section className="card glass-card series-panel">
            <div className="series-section-head">
              <h3 className="title series-section-title">系列视频</h3>
              <span className="meta-pill mono">{series.episodes.length} EPISODES</span>
            </div>
            <div className="series-episode-scroll">
              <div className="series-episode-grid">
                <form className="card glass-card series-episode-card series-episode-create-card" onSubmit={createEpisode}>
                  <h4 style={{ margin: 0 }}>新建系列视频</h4>
                  <input
                    className="input"
                    placeholder="输入视频标题"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary">
                    <span className="btn-content">
                      <IconPlus size={15} />
                      开始创作
                    </span>
                  </button>
                </form>

                {series.episodes.map((ep) => (
                  <Link
                    className="card glass-card series-episode-card"
                    href={`/episodes/${ep.id}/studio/script`}
                    key={ep.id}
                  >
                    <h3 style={{ marginTop: 0 }}>{ep.title}</h3>
                    <div className="meta-row">
                      <span className={statusClass(ep.status)}>状态：{ep.status}</span>
                      <span className="meta-pill mono">{new Date(ep.createdAt).toLocaleString('zh-CN')}</span>
                      <span className="meta-pill">
                        <span className="btn-content">
                          <IconCompose size={13} />
                          进入工作台
                        </span>
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        </div>
      ) : null}
    </section>
  );
}
