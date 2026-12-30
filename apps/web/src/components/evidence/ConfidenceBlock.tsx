import { CONFIDENCE_TEXT } from '@/cases/confidence';
import type { Confidence, Signal } from '@/cases/types';
import { count } from '@/lib/money';
import './evidence.css';

/** How sure the finding is, and which kinds of evidence say so. A bar is the share of what could show it that does. */
export function ConfidenceBlock({ level, signals, caveat }: { level: Confidence; signals: Signal[]; caveat?: string }) {
  return (
    <section className="conf" aria-label="Confidence">
      <h3 className="conf-head">
        Confidence <b className={`conf-level conf-level--${level.toLowerCase()}`}>{level}</b>
      </h3>
      <p className="conf-rule">{CONFIDENCE_TEXT[level]}</p>
      <ul className="conf-list">
        {signals.map((s) => (
          <li key={s.name}>
            <span className="conf-name">{s.name}</span>
            <span className="conf-share">
              {count(s.hit)} of {count(s.of)}
            </span>
            <span className="conf-bar" aria-hidden="true">
              <i style={{ width: `${(100 * s.hit) / s.of}%` }} />
            </span>
            <span className="conf-text">{s.text}</span>
          </li>
        ))}
      </ul>
      {caveat && <p className="conf-caveat">{caveat}</p>}
    </section>
  );
}
