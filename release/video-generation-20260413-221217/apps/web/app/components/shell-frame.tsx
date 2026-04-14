'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ReactNode } from 'react';
import { IconPlus, IconSeries, IconStudio } from './ui-icons';

function navClass(pathname: string, target: string) {
  if (pathname === target || pathname.startsWith(`${target}/`)) {
    return 'nav-link active';
  }
  return 'nav-link';
}

export function ShellFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isLogin = pathname === '/login';
  const useHomeLayout = pathname.startsWith('/series') || pathname.startsWith('/episodes');

  if (isLogin) {
    return <>{children}</>;
  }

  return (
    <div className={`app-shell ${useHomeLayout ? 'app-shell-home' : ''}`}>
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>
      {useHomeLayout ? (
        <Link href="/series" className="brand home-logo-fixed">
          <span className="brand-mark" aria-hidden="true" />
          <span>
            <strong>Video Gen Studio</strong>
            <span className="muted" style={{ display: 'block', fontSize: 11, lineHeight: 1.2 }}>
              AI Video Workspace
            </span>
          </span>
        </Link>
      ) : (
        <aside className="side-rail">
          <Link href="/series" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>
              <strong>Video Gen Studio</strong>
              <span className="muted" style={{ display: 'block', fontSize: 11, lineHeight: 1.2 }}>
                AI Video Workspace
              </span>
            </span>
          </Link>

          <nav className="topnav side-nav" aria-label="主导航">
            <Link href="/series" className={navClass(pathname, '/series')}>
              <IconSeries size={15} />
              系列列表
            </Link>
            <Link href="/series/new" className={navClass(pathname, '/series/new')}>
              <IconPlus size={15} />
              新建系列
            </Link>
          </nav>

          <div className="rail-tip card">
            <p className="mono muted" style={{ margin: 0 }}>
              AI STUDIO MODE
            </p>
            <p style={{ margin: '6px 0 0' }}>以系列为中心，统一脚本与分镜资产复用。</p>
          </div>
        </aside>
      )}

      <div className="workspace-shell">
        <main id="main-content" className="workspace-body" tabIndex={-1}>
          {children}
        </main>
        <footer className="topbar" aria-label="系统状态栏">
          <div className="topbar-inner">
            <div className="meta-row">
              <span className="meta-pill">
                <span className="btn-content">
                  <IconStudio size={13} />
                  Creative Workspace
                </span>
              </span>
              <span className="meta-pill mono">MODEL: VIDEO-PIPELINE-v1</span>
              <span className="meta-pill">实时保存 · 任务可追踪</span>
            </div>

            <div className="hud-chip" aria-label="系统状态在线">
              <span className="dot" />
              SYSTEM ONLINE
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
