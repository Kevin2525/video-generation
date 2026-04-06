'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiRequest, setToken } from '@/lib/api';
import { IconLogin } from '../components/ui-icons';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('admin@video.local');
  const [password, setPassword] = useState('Admin@123456');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const result = await apiRequest<{ accessToken: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setToken(result.accessToken);
      router.push('/series');
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="page" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
      <form className="card glass-card" style={{ width: '100%', maxWidth: 460 }} onSubmit={onSubmit}>
        <h1 className="title hero-title">视频生成系统登录</h1>
        <p className="muted" style={{ marginTop: 0 }}>
          AI Studio Console · 默认管理员账户已在种子脚本中创建。
        </p>
        <div className="grid">
          <input className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
          <input
            className="input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type="password"
          />
          <button className="btn btn-primary" disabled={loading} type="submit">
            <span className="btn-content">
              <IconLogin size={15} />
              {loading ? '登录中...' : '登录'}
            </span>
          </button>
          {error ? <p style={{ color: 'var(--danger)', margin: 0 }}>{error}</p> : null}
        </div>
      </form>
    </main>
  );
}
