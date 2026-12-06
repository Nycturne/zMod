export default function StatCard({ label, value, subtext = null }) {
  return (
    <div className="card">
      <div className="muted" style={{ fontSize: 12, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
        {label}
      </div>
      <div className="stat-value">{value}</div>
      {subtext ? (
        <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
          {subtext}
        </div>
      ) : null}
    </div>
  );
}
