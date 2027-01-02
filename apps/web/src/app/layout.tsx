import type { Metadata } from 'next';
import { ColdStartBanner } from '@/features/layout/cold-start-banner';
import { SiteHeader } from '@/features/layout/site-header';
import './globals.css';

export const metadata: Metadata = {
  title: 'ThanhGaming Arena · Chơi cùng bạn bè',
  description: 'Mở phòng, gửi mã cho bạn bè và tranh tài trong 9 trò chơi ngay trên trình duyệt.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body className="min-h-screen bg-[#090d16] text-slate-100 selection:bg-indigo-500/30 selection:text-indigo-200">
        <ColdStartBanner />
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}
