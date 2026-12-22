import { ReactNode } from 'react';

interface SectionHeadProps {
  /** A few plain words above the title. */
  tag?: string;
  title: ReactNode;
  lede?: ReactNode;
  align?: 'start' | 'center';
  /** `page` is the page's own heading (h1); `small` heads one part of a page. */
  level?: 'page' | 'section' | 'small';
}

export function SectionHead({ tag, title, lede, align = 'start', level = 'section' }: SectionHeadProps) {
  const Title = level === 'page' ? 'h1' : 'h2';
  return (
    <div className={`v2-sh-head ${align === 'center' ? 'v2-sh-head-center' : ''}`}>
      <div>
        {tag && <div className="v2-sh-tag">{tag}</div>}
        <Title className={`v2-sh-title display${level === 'small' ? ' v2-sh-title--small' : ''}`}>
          {title}
        </Title>
      </div>
      {lede && <p className="v2-sh-lede">{lede}</p>}
    </div>
  );
}
