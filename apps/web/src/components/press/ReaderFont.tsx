'use client';

import { usePathname } from 'next/navigation';

/** The only file of the reading face most pages need (styles/fonts.css). */
const READER_FONT = '/fonts/newsreader-1/basic.woff2';

/** Fetches the reading face early. Not on the home page: it has its own typefaces and asks for those. */
export function ReaderFont() {
  if (usePathname() === '/') return null;
  return <link rel="preload" as="font" type="font/woff2" href={READER_FONT} crossOrigin="anonymous" />;
}
