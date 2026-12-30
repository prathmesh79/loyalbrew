import { useState } from 'react';

import { Kpis, Payments, Products, Trend, useRange, type Report } from '../../components/analytics';
import { Empty, Load, useAction, useApi } from '../../components/ui';
import { Page } from '../../layouts/Shell';
import { api, getCafeId } from '../../api/client';
import { inr } from '../../utils/format';

export function Reports() {
  const range = useRange(30);
  const [bucket, setBucket] = useState('day');
  const query = useApi<Report>(['reports'], `/cafe/reports?${range.query}&bucket=${bucket}`);
  const exportCsv = useAction(async () => {
    await api('/auth/me'); // refreshes the session cookie if it has expired
    const response = await fetch(`/api/cafe/reports/export.csv?${range.query}&bucket=${bucket}`, { headers: getCafeId() ? { 'x-cafe-id': getCafeId() } : {} });
    if (!response.ok) throw new Error('The export failed');
    const url = URL.createObjectURL(await response.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: `loyalbrew-report-${bucket}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  });
  return (
    <Page title="Reports" description="Revenue, products, payments and loyalty." actions={
      <>
        {range.controls}
        <div className="field"><label htmlFor="bucket">Group by</label>
          <select id="bucket" className="input" value={bucket} onChange={(e) => setBucket(e.target.value)}>
            <option value="day">Day</option><option value="week">Week</option><option value="month">Month</option>
          </select>
        </div>
        <button className="btn" onClick={() => exportCsv.mutate()} disabled={exportCsv.isPending}>Export CSV</button>
      </>
    }>
      <Load query={query}>
        {(r) => (
          <>
            <Kpis items={[
              ['Revenue', inr(r.totals.revenue), true], ['Orders', r.totals.orders], ['Average order', inr(r.totals.averageOrder)], ['Tax', inr(r.totals.tax)],
              ['Discounts', inr(r.totals.discount)], ['Stamps', r.totals.stampsIssued], ['Redemptions', r.totals.redemptions], ['Returning customers', r.totals.returningCustomers],
            ]} />
            <div className="cols-2"><Trend data={r.series} title={`Revenue by ${bucket}`} /><Products data={r.products} /></div>
            <div className="cols-2">
              <Payments data={r.payments} />
              <section className="panel">
                <h2>By {bucket}</h2>
                {!r.series.length ? <Empty title="No sales in this range" /> : (
                  <div className="table-wrap" style={{ maxHeight: 320 }}>
                    <table className="data">
                      <thead><tr><th>Period</th><th className="num">Orders</th><th className="num">Revenue</th></tr></thead>
                      <tbody>{r.series.map((s) => <tr key={s.key}><td>{s.key}</td><td className="num">{s.orders}</td><td className="num">{inr(s.revenue)}</td></tr>)}</tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </Load>
    </Page>
  );
}
