import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import { brand, colors } from '@pokkisham/ui-tokens';
import { EnvironmentBanner } from '@/components/ui/environment-banner';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Pokkisham',
    template: '%s · Pokkisham',
  },
  description: brand.tagline,
  applicationName: 'Pokkisham',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: colors.light.background },
    { media: '(prefers-color-scheme: dark)', color: colors.dark.background },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Every page needs its per-request CSP nonce, which static pages cannot carry.
  await connection();
  return (
    <html lang="en">
      <body>
        <EnvironmentBanner />
        {children}
      </body>
    </html>
  );
}
