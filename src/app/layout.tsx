import { ThemeProvider } from '@/components/theme-provider';
import { Toaster } from '@/components/ui/sonner';
import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import { APP_NAME } from '@/lib/brand';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

const appTitle = process.env.NODE_ENV === 'development' ? `◆ ${APP_NAME}` : APP_NAME;

export const metadata: Metadata = {
  title: appTitle,
  description: 'Your private journal',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: appTitle,
  },
};

// Lets the page draw under the notch and the home indicator, so that the
// env(safe-area-inset-*) paddings on the header and the bottom nav get real
// values instead of 0. Width and initial scale keep their defaults.
export const viewport: Viewport = { viewportFit: 'cover' };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang='en'
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className='min-h-full flex flex-col'>
        <ThemeProvider>
          {children}
          <Toaster
            offset={{ bottom: 'var(--toast-bottom)' }}
            mobileOffset={{ bottom: 'var(--toast-bottom)' }}
          />
        </ThemeProvider>
      </body>
    </html>
  );
}

