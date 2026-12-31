import { Fragment, type CSSProperties } from 'react';

/** A heading whose words come up one after the other. Read aloud it is one sentence. */
export function Rise({
  as: Heading = 'h2',
  id,
  className,
  children,
}: {
  as?: 'h1' | 'h2';
  id?: string;
  className?: string;
  children: string;
}) {
  return (
    <Heading id={id} className={className ? `rise ${className}` : 'rise'} aria-label={children}>
      {children.split(' ').map((word, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          <span aria-hidden="true" style={{ '--i': i } as CSSProperties}>
            {word}
          </span>
        </Fragment>
      ))}
    </Heading>
  );
}
