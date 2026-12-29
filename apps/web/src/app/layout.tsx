import type { Metadata } from 'next';
import { ColdStartBanner } from '@/features/layout/cold-start-banner';
import { SiteHeader } from '@/features/layout/site-header';
import './globals.css';

export const metadata: Metadata = {
  title: 'ThanhGaming Arena — Mini-game Tournament Platform',
  description:
    'Nền tảng tổ chức giải đấu mini-game đa vòng theo kiến trúc Mode-first (Đối kháng, Loại dần, Thi đấu tính điểm).',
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
