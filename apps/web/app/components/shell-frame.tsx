'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ReactNode } from 'react';
import { IconPlus, IconSeries } from './ui-icons';

function navClass(pathname: string, target: string) {
  if (pathname === target || pathname.startsWith(`${target}/`)) {
    return 'nav-link active';
  }
  return 'nav-link';
}

export function ShellFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isLogin = pathname === '/login';

  if (isLogin) {
    return <>{children}</>;
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/series" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>
              <strong>Video Gen Console</strong>
            </span>
          </Link>

          <nav className="topnav" aria-label="主导航">
            <Link href="/series" className={navClass(pathname, '/series')}>
              <IconSeries size={15} />
              系列列表
            </Link>
            <Link href="/series/new" className={navClass(pathname, '/series/new')}>
              <IconPlus size={15} />
              新建系列
            </Link>
          </nav>

          <div className="hud-chip" aria-label="系统状态在线">
            <span className="dot" />
            ONLINE
          </div>
        </div>
      </header>
      {children}
    </div>
  );
}
