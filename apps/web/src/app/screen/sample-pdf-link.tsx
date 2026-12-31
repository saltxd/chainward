'use client';

import { track } from '@/lib/track';

/** Built by scripts/story/build-sample-pdf.py from the sheet on this page. */
export const SAMPLE_PDF = '/story/chainward-sample-bankr.pdf';

/** The sheet as a file, for the person who has to show it to someone else. */
export function SamplePdfLink() {
  return (
    <a href={SAMPLE_PDF} target="_blank" rel="noopener" onClick={() => track('sample_pdf')}>
      Send them this sample as a PDF
    </a>
  );
}
