import { ReactNode } from 'react';

interface StatTileProps {
  label: string;
  value: ReactNode;
  unit?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'default' | 'good' | 'danger' | 'amber';
}

export function StatTile({ label, value, unit, size = 'lg', tone = 'default' }: StatTileProps) {
  const fontSize =
    size === 'lg'
      ? 'clamp(30px, 6vw, 56px)'
      : size === 'md'
        ? 'clamp(27px, 3.2vw, 40px)'
        : '20px';

  const valueColor =
    tone === 'good'
      ? 'var(--good)'
      : tone === 'danger'
        ? 'var(--danger)'
        : tone === 'amber'
          ? 'var(--amber)'
          : 'var(--fg)';

  return (
    <div className="v2-tile">
      <div className="v2-tile-label">{label}</div>
      <div className="v2-tile-value" style={{ fontSize, color: valueColor }}>
        {value}
      </div>
      {unit && <div className="v2-tile-unit">{unit}</div>}
    </div>
  );
}
