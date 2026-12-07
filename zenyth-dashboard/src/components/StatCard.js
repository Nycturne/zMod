'use client';

import AnimatedNumber from './AnimatedNumber';

export default function StatCard({ label, value, numericValue = null, prefix = '', suffix = '', subtext = null, delayMs = 0 }) {
  return (
    <div
      className="card card-interactive stagger-card"
      style={{ animationDelay: `${delayMs}ms` }}
    >
      <div className="muted" style={{ fontSize: 11.5, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
        {label}
      </div>
      <div className="stat-value">
        {numericValue !== null && numericValue !== undefined ? (
          <AnimatedNumber value={numericValue} prefix={prefix} suffix={suffix} />
        ) : (
          value
        )}
      </div>
      {subtext ? (
        <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
          {subtext}
        </div>
      ) : null}
    </div>
  );
}
