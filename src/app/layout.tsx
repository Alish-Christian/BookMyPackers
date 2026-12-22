import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = { title: 'Prowider | Lead distribution', description: 'Customer enquiries and provider lead dashboard.' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
