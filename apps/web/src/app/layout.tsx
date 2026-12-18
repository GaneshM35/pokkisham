import type { Metadata, Viewport } from 'next';
import { brand, colors } from '@pokkisham/ui-tokens';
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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
