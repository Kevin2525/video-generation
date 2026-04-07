'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { apiRequest, getToken } from '@/lib/api';
import { IconBack, IconCompose, IconCopy, IconPlus } from '../../components/ui-icons';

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

export default function SeriesDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const token = useMemo(() => getToken(), []);
  const [series, setSeries] = useState<SeriesDetail | null>(null);
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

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

  return (
    <main className="page">
      <section className="card glass-card header-row">
        <div>
          <h1 className="title hero-title">{series?.title ?? '系列详情'}</h1>
          <p className="muted">风格与角色框架已锁定，可继续创作系列视频。</p>
          <div className="meta-row">
            <span className="meta-pill">Series Detail</span>
            <span className="meta-pill">Reusable Template</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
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
      </section>

      {error ? <p style={{ color: 'var(--danger)' }}>{error}</p> : null}
      {loading ? <p className="muted">加载中...</p> : null}

      {series ? (
        <>
          <section className="card" style={{ marginTop: 12 }}>
            {series.coverPreviewUrl ? (
              <div className="series-cover-frame" style={{ maxWidth: 520 }}>
                <img className="series-cover-image" src={series.coverPreviewUrl} alt={`${series.title} 封面`} />
              </div>
            ) : null}
            <p>
              <strong>视频风格：</strong>
              {series.style}
            </p>
            <p>
              <strong>角色形象：</strong>
              {series.characterProfile}
            </p>
            {series.characters?.length ? (
              <div className="series-character-grid" style={{ marginTop: 12 }}>
                {series.characters.map((item) => (
                  <article key={item.id} className="card series-character-card">
                    <strong>{item.name}</strong>
                    <p className="muted" style={{ margin: 0 }}>
                      {item.profileText}
                    </p>
                    {item.imagePreviewUrl ? (
                      <div className="series-character-preview">
                        <img src={item.imagePreviewUrl} alt={`${item.name} 角色图`} />
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            ) : null}
          </section>

          <form className="card glass-card" style={{ marginTop: 12 }} onSubmit={createEpisode}>
            <h3 className="title" style={{ marginTop: 0 }}>
              新建系列视频
            </h3>
            <div className="inline-form-grid">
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
            </div>
          </form>

          <section className="grid" style={{ marginTop: 12 }}>
            {series.episodes.map((ep) => (
              <Link className="card glass-card" href={`/episodes/${ep.id}/studio/script`} key={ep.id}>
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
            {series.episodes.length === 0 ? <div className="card muted">暂无系列视频</div> : null}
          </section>
        </>
      ) : null}
    </main>
  );
}
