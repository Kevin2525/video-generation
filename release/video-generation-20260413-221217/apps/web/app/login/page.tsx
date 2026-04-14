'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiRequest, setToken } from '@/lib/api';
import { IconLogin } from '../components/ui-icons';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
    <main className="page login-page">
      <section className="login-shell card glass-card">
        <aside className="login-hero">
          <div className="login-brand">
            <span className="brand-mark" aria-hidden="true" />
            <strong>Video Generation Studio</strong>
          </div>
          <h1 className="title hero-title">让每个系列视频，都有稳定主角与电影质感</h1>
          <p className="muted" style={{ marginTop: 0 }}>
            从脚本改写、关键帧到分镜视频与成片剪辑，一站式完成 AI 视频生产。
          </p>
          <div className="meta-row">
            <span className="meta-pill mono">Creative Workspace</span>
            <span className="meta-pill mono">VIDEO-PIPELINE-v1</span>
          </div>
        </aside>

        <form className="login-form card" onSubmit={onSubmit}>
          <h2 className="title section-title" style={{ marginTop: 0 }}>
            账号登录
          </h2>
          <div className="grid">
            <label className="mono muted" htmlFor="login-email">
              账号
            </label>
            <input
              id="login-email"
              className="input"
              type="email"
              autoComplete="username"
              inputMode="email"
              name="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="请输入账号"
              aria-invalid={Boolean(error)}
            />
            <label className="mono muted" htmlFor="login-password">
              密码
            </label>
            <input
              id="login-password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              type="password"
              autoComplete="current-password"
              name="password"
              placeholder="请输入密码"
              aria-invalid={Boolean(error)}
            />
            <button className="btn btn-primary" disabled={loading} type="submit">
              <span className="btn-content">
                <IconLogin size={15} />
                {loading ? '登录中...' : '登录'}
              </span>
            </button>
            {error ? (
              <p id="login-error" role="alert" style={{ color: 'var(--danger)', margin: 0 }}>
                {error}
              </p>
            ) : null}
          </div>
        </form>
      </section>
    </main>
  );
}
