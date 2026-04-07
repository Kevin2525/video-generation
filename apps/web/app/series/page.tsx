'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { apiRequest, getToken } from '@/lib/api';
import { IconLogin, IconPlus, IconSearch } from '../components/ui-icons';

interface SeriesItem {
  id: string;
  title: string;
  style: string;
  characterProfile: string;
  createdAt: string;
  videoCount: number;
  coverPreviewUrl?: string | null;
  characterCount?: number;
  characters?: {
    id: string;
    name: string;
    imagePreviewUrl?: string | null;
  }[];
}

export default function SeriesPage() {
  const [keyword, setKeyword] = useState('');
  const [sort, setSort] = useState('createdAt_desc');
  const [rows, setRows] = useState<SeriesItem[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const token = useMemo(() => getToken(), []);

  async function load() {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest<SeriesItem[]>(
        `/series?keyword=${encodeURIComponent(keyword)}&sort=${encodeURIComponent(sort)}`,
        { token },
      );
      setRows(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort]);

  return (
    <main className="page">
      <section className="card glass-card header-row">
        <div>
          <h1 className="title hero-title">视频系列列表</h1>
          <p className="muted">管理系列框架，进入系列后可预览和创作视频。</p>
          <div className="meta-row">
            <span className="meta-pill">Series Console</span>
            <span className="meta-pill">Pipeline Ready</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Link href="/login" className="btn btn-ghost">
            <span className="btn-content">
              <IconLogin size={15} />
              重新登录
            </span>
          </Link>
          <Link href="/series/new" className="btn btn-primary">
            <span className="btn-content">
              <IconPlus size={15} />
              新建系列
            </span>
          </Link>
        </div>
      </section>

      <section className="card" style={{ marginTop: 14 }}>
        <div className="toolbar-grid">
          <input
            className="input"
            placeholder="搜索风格/角色/标题"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <select className="select" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="createdAt_desc">创建时间 ↓</option>
            <option value="createdAt_asc">创建时间 ↑</option>
            <option value="videoCount_desc">视频数 ↓</option>
            <option value="videoCount_asc">视频数 ↑</option>
          </select>
          <button className="btn btn-primary" onClick={load} disabled={loading}>
            <span className="btn-content">
              <IconSearch size={15} />
              {loading ? '加载中' : '搜索'}
            </span>
          </button>
        </div>
      </section>

      {error ? (
        <p style={{ color: 'var(--danger)' }}>{error}</p>
      ) : (
        <section className="card glass-card series-board" style={{ marginTop: 14 }}>
          <div className="meta-row" style={{ marginBottom: 12 }}>
            <span className="meta-pill">Series Cards</span>
            <span className="meta-pill">{rows.length} 个系列</span>
          </div>
          <div className="series-grid">
            {rows.map((item, idx) => (
              <Link key={item.id} href={`/series/${item.id}`} className="card glass-card series-card">
                <div className="series-cover-frame">
                  {item.coverPreviewUrl ? (
                    <img className="series-cover-image" src={item.coverPreviewUrl} alt={`${item.title} 封面`} />
                  ) : (
                    <div className="series-cover-fallback">
                      <p className="mono" style={{ margin: 0 }}>
                        STYLE · ROLE PREVIEW
                      </p>
                      <p style={{ margin: '6px 0 0' }}>{item.style.slice(0, 24)}</p>
                    </div>
                  )}
                </div>
                {item.characters?.length ? (
                  <div className="series-role-mosaic">
                    {item.characters.map((role, roleIdx) => (
                      <div key={role.id} className="series-role-tile" title={role.name}>
                        {role.imagePreviewUrl ? (
                          <img src={role.imagePreviewUrl} alt={`${role.name} 角色缩略图`} />
                        ) : (
                          <span className="mono">{role.name.slice(0, 2)}</span>
                        )}
                        {roleIdx === 3 && (item.characterCount ?? item.characters?.length ?? 0) > 4 ? (
                          <span className="series-role-more">+{(item.characterCount ?? 0) - 4}</span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
                <div className="meta-row" style={{ marginBottom: 8 }}>
                  <span className="meta-pill mono">SERIES {String(idx + 1).padStart(2, '0')}</span>
                </div>
                <h3 className="title" style={{ marginTop: 0, marginBottom: 8 }}>
                  {item.title}
                </h3>
                <p className="muted" style={{ margin: '6px 0' }}>
                  风格：{item.style.slice(0, 36)}
                </p>
                <p className="muted" style={{ margin: '6px 0' }}>
                  角色：{item.characterProfile.slice(0, 36)}
                </p>
                <div className="meta-row" style={{ marginTop: 8 }}>
                  <span className="status-pill">已生产视频：{item.videoCount}</span>
                  <span className="meta-pill mono">{new Date(item.createdAt).toLocaleDateString('zh-CN')}</span>
                </div>
              </Link>
            ))}
            {rows.length === 0 ? (
              <div className="card muted series-empty">暂无数据，先创建第一个视频系列。</div>
            ) : null}
          </div>
          {rows.length > 0 ? (
            <div className="meta-row" style={{ marginTop: 12 }}>
              <span className="meta-pill mono">点击卡片进入该系列视频列表与创作工作台</span>
            </div>
          ) : null}
        </section>
      )}
    </main>
  );
}
