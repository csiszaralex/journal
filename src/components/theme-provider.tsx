'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';

// Follows the OS light or dark setting until the Settings card picks one
// (ThemeCard); next-themes keeps that choice in localStorage.
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider attribute='class' defaultTheme='system' enableSystem>
      {children}
    </NextThemesProvider>
  );
}

