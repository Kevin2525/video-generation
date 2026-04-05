'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { apiRequest, getToken } from '@/lib/api';

interface SeriesItem {
  id: string;
  title: string;
  style: string;
  characterProfile: string;
  createdAt: string;
  videoCount: number;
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
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 className="title" style={{ margin: 0 }}>
            视频系列列表
          </h1>
          <p className="muted">管理系列框架，进入系列后可预览和创作视频。</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Link href="/login" className="btn btn-ghost">
            重新登录
          </Link>
          <Link href="/series/new" className="btn btn-primary">
            新建系列
          </Link>
        </div>
      </div>

      <section className="card" style={{ marginTop: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 180px 120px', gap: 10 }}>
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
            {loading ? '加载中' : '搜索'}
          </button>
        </div>
      </section>

      {error ? (
        <p style={{ color: '#b42318' }}>{error}</p>
      ) : (
        <section className="series-grid" style={{ marginTop: 14 }}>
          {rows.map((item) => (
            <Link key={item.id} href={`/series/${item.id}`} className="card">
              <h3 className="title" style={{ marginTop: 0, marginBottom: 8 }}>
                {item.title}
              </h3>
              <p className="muted" style={{ margin: '6px 0' }}>
                风格：{item.style.slice(0, 36)}
              </p>
              <p className="muted" style={{ margin: '6px 0' }}>
                角色：{item.characterProfile.slice(0, 36)}
              </p>
              <p style={{ margin: '6px 0' }}>已生产视频：{item.videoCount}</p>
            </Link>
          ))}
          {rows.length === 0 ? <div className="card muted">暂无数据</div> : null}
        </section>
      )}
    </main>
  );
}
