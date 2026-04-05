import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '视频生成系统',
  description: '系列化视频创作与生成工作台',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
