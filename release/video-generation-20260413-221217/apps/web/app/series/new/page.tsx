'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { API_BASE_URL, apiRequest, getToken } from '@/lib/api';
import { IconBack, IconPlus } from '../../components/ui-icons';

type CharacterDraft = {
  key: string;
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
  error: string;
};

function buildCharacterPromptKey(style: string, profileText: string, referenceImageUrl: string) {
  return [style.trim(), profileText.trim(), referenceImageUrl.trim()].join('||');
}

function createCharacterDraft(seed = Date.now()) {
  return {
    key: `${seed}-${Math.random().toString(36).slice(2, 8)}`,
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
    error: '',
  } satisfies CharacterDraft;
}

export default function NewSeriesPage() {
  const router = useRouter();
  const token = useMemo(() => getToken(), []);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [style, setStyle] = useState('');
  const [frameworkKeywords, setFrameworkKeywords] = useState('');
  const [referenceAssetIds, setReferenceAssetIds] = useState('');
  const [characters, setCharacters] = useState<CharacterDraft[]>([createCharacterDraft()]);
  const [generatingFramework, setGeneratingFramework] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) {
      router.replace('/login');
    }
  }, [router, token]);

  function updateCharacter(index: number, patch: Partial<CharacterDraft>) {
    setCharacters((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function addCharacter() {
    setCharacters((prev) => [...prev, createCharacterDraft()]);
  }

  function removeCharacter(index: number) {
    setCharacters((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((_, i) => i !== index);
    });
  }

  async function generateFrameworkByKeywords() {
    if (!frameworkKeywords.trim()) {
      setError('请先输入关键词，再一键生成');
      return;
    }
    setGeneratingFramework(true);
    setError('');
    try {
      const characterHints = characters
        .map((item) => `${item.name.trim()} ${item.profileText.trim()}`.trim())
        .filter(Boolean)
        .slice(0, 4)
        .join('；');
      const generated = await apiRequest<{
        style: string;
        description: string;
        provider: string;
      }>('/series/framework/generate', {
        method: 'POST',
        token,
        body: JSON.stringify({
          keywords: frameworkKeywords,
          title: title.trim() || undefined,
          characterHints: characterHints || undefined,
        }),
      });
      setStyle(generated.style || style);
      setDescription(generated.description || description);
    } catch (err) {
      setError(err instanceof Error ? err.message : '风格与描述生成失败');
    } finally {
      setGeneratingFramework(false);
    }
  }

  async function uploadCharacterReferenceImage(index: number, file: File) {
    if (!token) {
      setError('登录状态已失效，请重新登录');
      router.replace('/login');
      return;
    }
    updateCharacter(index, { uploading: true, error: '' });
    setError('');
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
      updateCharacter(index, {
        uploading: false,
        referenceAssetId: uploaded.id,
        referenceImageUrl: uploaded.previewUrl,
      });
    } catch (err) {
      updateCharacter(index, {
        uploading: false,
        error: err instanceof Error ? err.message : '参考图上传失败',
      });
    }
  }

  async function generateCharacterImage(index: number, useReferenceAsFinal = false) {
    const role = characters[index];
    const promptKey = buildCharacterPromptKey(style, role.profileText, role.referenceImageUrl);
    if (!style.trim()) {
      setError('请先填写视频风格，再生成角色形象图');
      return;
    }
    if (!role.name.trim()) {
      updateCharacter(index, { error: '请先填写角色名称' });
      return;
    }
    if (!role.profileText.trim() && !role.referenceImageUrl.trim()) {
      updateCharacter(index, { error: '请填写角色描述或参考图片链接' });
      return;
    }

    updateCharacter(index, { generating: true, error: '' });
    setError('');
    try {
      const result = await apiRequest<{
        assetId: string;
        imageUrl: string;
        prompt: string;
        provider: string;
      }>('/series/characters/generate-image', {
        method: 'POST',
        token,
        body: JSON.stringify({
          style,
          name: role.name.trim(),
          profileText: role.profileText.trim(),
          referenceImageUrl: role.referenceImageUrl.trim() || undefined,
          referenceAssetId: role.referenceAssetId.trim() || undefined,
          useReferenceAsFinal,
        }),
      });
      updateCharacter(index, {
        generating: false,
        imageAssetId: result.assetId,
        referenceImageUrl: result.imageUrl,
        previewUrl: result.imageUrl,
        prompt: result.prompt,
        lastGeneratedPromptKey: useReferenceAsFinal ? '' : promptKey,
        error: '',
      });
    } catch (err) {
      updateCharacter(index, {
        generating: false,
        error: err instanceof Error ? err.message : '角色图生成失败',
      });
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError('');

    try {
      if (!token) {
        setError('登录状态已失效，请重新登录');
        router.replace('/login');
        return;
      }

      const preparedCharacters = characters
        .map((item, index) => {
          const name = item.name.trim();
          const profileText = item.profileText.trim();
          const referenceImageUrl = item.referenceImageUrl.trim() || undefined;
          const imageAssetId = item.imageAssetId.trim() || undefined;
          const hasProfileOrReference = Boolean(profileText) || Boolean(referenceImageUrl) || Boolean(imageAssetId);
          return {
            name,
            profileText: profileText || `${name}（基于参考图确认）`,
            referenceImageUrl,
            imageAssetId,
            prompt: item.prompt.trim() || undefined,
            isConfirmed: true,
            sortOrder: index,
            hasProfileOrReference,
          };
        })
        .filter((item) => item.name && item.hasProfileOrReference)
        .map(({ hasProfileOrReference, ...item }) => item);

      if (!preparedCharacters.length) {
        setError('请至少配置一个角色（名称 + 描述/参考图）');
        return;
      }

      const roleWithoutImage = preparedCharacters.find((item) => !item.imageAssetId);
      if (roleWithoutImage) {
        setError(`角色「${roleWithoutImage.name}」还没有确认图像，请先生成或使用参考图`);
        return;
      }

      const characterProfile = preparedCharacters
        .map((item) => `${item.name}：${item.profileText}`)
        .join('\n');

      const result = await apiRequest<{ id: string }>('/series', {
        method: 'POST',
        token,
        body: JSON.stringify({
          title,
          description,
          style,
          characterProfile,
          characters: preparedCharacters,
          referenceAssetIds: referenceAssetIds
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean),
        }),
      });
      router.push(`/series/${result.id}`);
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('401')) {
        setError('登录状态已失效，请重新登录');
        router.replace('/login');
        return;
      }
      setError(err instanceof Error ? err.message : '创建失败');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="page" aria-busy={loading}>
      <div className="card glass-card header-row" style={{ marginBottom: 12 }}>
        <div>
          <h1 className="title hero-title">新建视频系列</h1>
          <p className="muted">支持多角色设定：文字描述或参考图生成角色形象，并确认为系列角色图。</p>
        </div>
        <Link href="/series" className="btn btn-ghost">
          <span className="btn-content">
            <IconBack size={15} />
            返回列表
          </span>
        </Link>
      </div>

      <form className="grid" onSubmit={onSubmit}>
        <section className="card grid">
          <input
            className="input"
            placeholder="系列标题"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <div className="inline-form-grid" style={{ gridTemplateColumns: 'minmax(0, 1fr) 220px' }}>
            <input
              className="input"
              placeholder="关键词（多个词用逗号/空格分隔）"
              value={frameworkKeywords}
              onChange={(e) => setFrameworkKeywords(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary"
              disabled={generatingFramework}
              onClick={generateFrameworkByKeywords}
            >
              {generatingFramework ? '生成中...' : '一键生成风格/描述'}
            </button>
          </div>
          <textarea
            className="textarea"
            placeholder="系列描述"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
          />
          <textarea
            className="textarea"
            placeholder="视频风格（例：轻快叙事、街采镜头、暖色调）"
            value={style}
            onChange={(e) => setStyle(e.target.value)}
            rows={3}
            required
          />
        </section>

        <section className="card grid">
          <div className="header-row" style={{ alignItems: 'center' }}>
            <h3 className="title section-title" style={{ margin: 0 }}>
              视频角色
            </h3>
            <button type="button" className="btn btn-ghost" onClick={addCharacter}>
              <span className="btn-content">
                <IconPlus size={15} />
                添加角色
              </span>
            </button>
          </div>

          <div className="series-character-grid">
            {characters.map((role, index) => (
              <article key={role.key} className="card series-character-card">
                <div className="header-row" style={{ alignItems: 'center' }}>
                  <strong>角色 {index + 1}</strong>
                  {characters.length > 1 ? (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ minHeight: 34, padding: '6px 10px' }}
                      onClick={() => removeCharacter(index)}
                    >
                      删除
                    </button>
                  ) : null}
                </div>

                <input
                  className="input"
                  placeholder="角色名称（例：晨光）"
                  value={role.name}
                  onChange={(e) => updateCharacter(index, { name: e.target.value })}
                />
                <textarea
                  className="textarea"
                  placeholder="角色描述（外观、服装、气质等）"
                  value={role.profileText}
                  onChange={(e) => updateCharacter(index, { profileText: e.target.value })}
                  rows={3}
                />
                <input
                  className="input"
                  placeholder="参考图片链接（可选）"
                  value={role.referenceImageUrl}
                  onChange={(e) => updateCharacter(index, { referenceImageUrl: e.target.value })}
                />
                <div className="meta-row">
                  <label className="btn btn-ghost" style={{ minHeight: 36, padding: '8px 12px' }}>
                    上传参考图片
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          uploadCharacterReferenceImage(index, file);
                        }
                        e.currentTarget.value = '';
                      }}
                    />
                  </label>
                  {role.uploading ? (
                    <span className="meta-pill" role="status" aria-live="polite">
                      上传中...
                    </span>
                  ) : null}
                  {!role.uploading && role.referenceAssetId ? <span className="meta-pill">已上传参考图</span> : null}
                </div>

                <div className="meta-row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={role.generating || role.uploading}
                    onClick={() => generateCharacterImage(index, false)}
                  >
                    {role.generating
                      ? '生成中...'
                      : role.imageAssetId &&
                          role.lastGeneratedPromptKey ===
                            buildCharacterPromptKey(style, role.profileText, role.referenceImageUrl)
                        ? '重新生成'
                        : '生成角色图'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={role.generating || role.uploading || !role.referenceImageUrl.trim()}
                    onClick={() => generateCharacterImage(index, true)}
                  >
                    直接使用参考图
                  </button>
                  {role.imageAssetId ? <span className="status-pill">已确认图像</span> : null}
                </div>

                {role.previewUrl ? (
                  <div className="series-character-preview">
                    <img
                      src={role.previewUrl}
                      alt={`${role.name || `角色${index + 1}`} 形象`}
                      loading="lazy"
                      decoding="async"
                      width={1080}
                      height={1920}
                    />
                  </div>
                ) : null}
                {role.error ? (
                  <p style={{ color: 'var(--danger)', margin: 0, wordBreak: 'break-word' }}>{role.error}</p>
                ) : null}
              </article>
            ))}
          </div>
        </section>

        <section className="card grid">
          <input
            className="input"
            placeholder="参考素材ID（可选，多个逗号分隔）"
            value={referenceAssetIds}
            onChange={(e) => setReferenceAssetIds(e.target.value)}
          />
          <button className="btn btn-primary" type="submit" disabled={loading}>
            <span className="btn-content">
              <IconPlus size={15} />
              {loading ? '创建中...' : '确认角色并创建系列'}
            </span>
          </button>
          {error ? (
            <p role="alert" style={{ color: 'var(--danger)', margin: 0, wordBreak: 'break-word' }}>
              {error}
            </p>
          ) : null}
        </section>
      </form>
    </section>
  );
}
