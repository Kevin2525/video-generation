'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { apiRequest, getToken } from '@/lib/api';

interface SeriesDetail {
  id: string;
  title: string;
  style: string;
  characterProfile: string;
  episodes: { id: string; title: string; status: string; createdAt: string }[];
}

export default function SeriesDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const token = useMemo(() => getToken(), []);
  const [series, setSeries] = useState<SeriesDetail | null>(null);
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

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
    router.push(`/episodes/${created.id}/studio`);
  }

  async function copySeries() {
    const copied = await apiRequest<{ id: string }>(`/series/${id}/copy`, {
      method: 'POST',
      token,
    });
    router.push(`/series/${copied.id}`);
  }

  return (
    <main className="page">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <div>
          <h1 className="title" style={{ margin: 0 }}>
            {series?.title ?? '系列详情'}
          </h1>
          <p className="muted">风格与角色框架已锁定，可继续创作系列视频。</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-ghost" onClick={copySeries}>
            复制为新系列
          </button>
          <Link href="/series" className="btn btn-ghost">
            返回列表
          </Link>
        </div>
      </div>

      {error ? <p style={{ color: '#b42318' }}>{error}</p> : null}
      {loading ? <p className="muted">加载中...</p> : null}

      {series ? (
        <>
          <section className="card" style={{ marginTop: 12 }}>
            <p>
              <strong>视频风格：</strong>
              {series.style}
            </p>
            <p>
              <strong>角色形象：</strong>
              {series.characterProfile}
            </p>
          </section>

          <form className="card" style={{ marginTop: 12 }} onSubmit={createEpisode}>
            <h3 className="title" style={{ marginTop: 0 }}>
              新建系列视频
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 160px', gap: 10 }}>
              <input
                className="input"
                placeholder="输入视频标题"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <button type="submit" className="btn btn-primary">
                开始创作
              </button>
            </div>
          </form>

          <section className="grid" style={{ marginTop: 12 }}>
            {series.episodes.map((ep) => (
              <Link className="card" href={`/episodes/${ep.id}/studio`} key={ep.id}>
                <h3 style={{ marginTop: 0 }}>{ep.title}</h3>
                <p className="muted">状态：{ep.status}</p>
              </Link>
            ))}
            {series.episodes.length === 0 ? <div className="card muted">暂无系列视频</div> : null}
          </section>
        </>
      ) : null}
    </main>
  );
}
