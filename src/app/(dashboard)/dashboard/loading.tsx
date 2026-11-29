const cards = [
  "Full Sales",
  "Recorded Expenses",
  "Sales Cash Expenses",
  "Cash Collection",
  "UPI Collection",
  "Petty Cash Balance",
];

export default function DashboardLoading() {
  return (
    <main className="dashboard" role="status" aria-label="Loading dashboard" aria-busy="true">
      <div className="dashboard-title">
        <div>
          <div className="dashboard-skeleton skeleton-kicker" aria-hidden="true" />
          <div className="dashboard-skeleton skeleton-heading" aria-hidden="true" />
        </div>
      </div>
      <div className="dash-section-label"><h2>Daily snapshot</h2></div>
      <div className="stats-grid">
        {cards.map((label, index) => (
          <article className={"metric" + (index === 0 ? " primary-metric" : "")} key={label}>
            <div className="metric-label">
              <span className="metric-icon orange" aria-hidden="true" />
              <h3>{label}</h3>
            </div>
            <div className="dashboard-skeleton skeleton-value" aria-hidden="true" />
            <div className="dashboard-skeleton skeleton-caption" aria-hidden="true" />
          </article>
        ))}
      </div>
    </main>
  );
}
