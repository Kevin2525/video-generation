'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiRequest, getToken } from '@/lib/api';

export default function NewSeriesPage() {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [style, setStyle] = useState('');
  const [characterProfile, setCharacterProfile] = useState('');
  const [referenceAssetIds, setReferenceAssetIds] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!getToken()) {
      router.replace('/login');
    }
  }, [router]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const token = getToken();
      if (!token) {
        setError('登录状态已失效，请重新登录');
        router.replace('/login');
        return;
      }
      const result = await apiRequest<{ id: string }>('/series', {
        method: 'POST',
        token,
        body: JSON.stringify({
          title,
          description,
          style,
          characterProfile,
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
    <main className="page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 className="title">新建视频系列</h1>
        <Link href="/series" className="btn btn-ghost">
          返回列表
        </Link>
      </div>
      <form className="card grid" onSubmit={onSubmit}>
        <input
          className="input"
          placeholder="系列标题"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />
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
        <textarea
          className="textarea"
          placeholder="角色形象（例：青年女主持，短发，穿搭偏通勤）"
          value={characterProfile}
          onChange={(e) => setCharacterProfile(e.target.value)}
          rows={3}
          required
        />
        <input
          className="input"
          placeholder="参考素材ID（可选，多个逗号分隔）"
          value={referenceAssetIds}
          onChange={(e) => setReferenceAssetIds(e.target.value)}
        />
        <button className="btn btn-primary" type="submit" disabled={loading}>
          {loading ? '创建中...' : '确认创建并进入系列'}
        </button>
        {error ? <p style={{ color: '#b42318', margin: 0 }}>{error}</p> : null}
      </form>
    </main>
  );
}
