import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

// REDESIGN: Inter is now loaded with next/font (self-hosted, display:swap,
// no render-blocking request). The original used a CSS @import to Google
// Fonts in globals.css, which blocked first paint on every page.
const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Project CMS',
  description: 'Multi-tenant website builder — pick a template, fill in sections, publish.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body suppressHydrationWarning className={`${inter.variable} bg-[#f6f7f9] font-sans text-slate-800 antialiased`}>
        {children}
      </body>
    </html>
  );
}
