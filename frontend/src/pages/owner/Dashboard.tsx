import { animate, motion } from 'framer-motion';
import { reducedMotion } from '../../utils/motion';
import { Gift, IndianRupee, QrCode, Receipt, Repeat, ShoppingBag, Stamp, TrendingUp, Users, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Orders, Payments, Products, Trend, useRange, type Report } from '../../components/analytics';
import { Load, useApi } from '../../components/ui';
import { useMe } from '../../context/session';
import { inr, when } from '../../utils/format';

type Dash = Report & {
  today: Report['totals'];
  recent: { _id: string; orderNo: number; type: string; tableName: string; total: number; paymentMethod: string; status: string; paidAt: string }[];
};

function CountUp({ value, format = (n: number) => String(n) }: { value: number; format?: (n: number) => string }) {
  const reduced = reducedMotion;
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (reduced) return setShown(value);
    const controls = animate(0, value, { duration: 1.2, ease: [0.16, 1, 0.3, 1], onUpdate: (v) => setShown(v >= value ? value : Math.min(value, Math.round(v / 100) * 100 || Math.round(v))) });
    return () => controls.stop();
  }, [value, reduced]);
  return <>{format(shown)}</>;
}

const Cup = () => (
  <svg className="cup" viewBox="0 0 160 160" aria-hidden>
    <circle cx="80" cy="84" r="72" fill="#e8d7bd" opacity="0.55" />
    {[62, 80, 98].map((x, i) => <path key={x} className="steam" style={{ animationDelay: `${i * -0.7}s` }} d={`M${x} 62c-10-10 10-16 0-28s8-16 2-24`} stroke="#b9854b" strokeWidth="3.5" fill="none" strokeLinecap="round" />)}
    <path d="M42 74h76v24a38 34 0 0 1-76 0z" fill="#30251f" />
    <path d="M118 82h6a15 15 0 0 1 0 30h-10" stroke="#30251f" strokeWidth="8" fill="none" />
    <ellipse cx="80" cy="74" rx="38" ry="7" fill="#b9854b" />
    <ellipse cx="80" cy="140" rx="52" ry="7" fill="#493326" opacity="0.35" />
  </svg>
);

function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-IN', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(new Date()));
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

export function Dashboard() {
  const me = useMe('business');
  const range = useRange(30);
  const query = useApi<Dash>(['dashboard'], `/cafe/dashboard?${range.query}`, { refetchInterval: 60_000 });
  const today = query.data?.today;
  return (
    <div className="content">
      <motion.header className="dash-hero" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.5 }}>
        <img src="/images/barista.jpg" alt="" />
        <div>
          <span className="eyebrow">Today at the counter</span>
          <h1>{greeting()}{me.data?.name ? `, ${me.data.name.split(' ')[0]}` : ''}</h1>
          <span className="big">{today ? <CountUp value={today.revenue} format={(n) => inr(Math.round(n / 100) * 100)} /> : '—'}</span>
          <span>{today ? `${today.orders} paid bill${today.orders === 1 ? '' : 's'} · ${today.stampsIssued} stamp${today.stampsIssued === 1 ? '' : 's'} collected` : 'Loading today’s figures'}</span>
        </div>
        <div className="row">
          <Link to="/owner/pos" className="btn gold lg"><ShoppingBag size={18} aria-hidden /> New bill</Link>
          <Link to="/owner/qr" className="btn ghost lg"><QrCode size={18} aria-hidden /> QR stand</Link>
        </div>
      </motion.header>

      <div className="dash-bar"><h2>Performance</h2>{range.controls}</div>
      <Load query={query} rows={6}>
        {(d) => {
          const stats: [string, number, LucideIcon, string, ((n: number) => string)?][] = [
            ['Revenue in range', d.totals.revenue, IndianRupee, '#b9854b', inr],
            ['Total orders', d.totals.orders, Receipt, '#493326'],
            ['Average order', d.totals.averageOrder, TrendingUp, '#71836a', inr],
            ['Total customers', d.totals.totalCustomers, Users, '#a8663f'],
            ['Returning customers', d.totals.returningCustomers, Repeat, '#71836a'],
            ['Stamps issued', d.totals.stampsIssued, Stamp, '#b9854b'],
            ['Rewards redeemed', d.totals.redemptions, Gift, '#a8663f'],
          ];
          const repeatRate = d.totals.totalCustomers ? Math.round((d.totals.returningCustomers / d.totals.totalCustomers) * 100) : 0;
          return (
            <>
              <div className="stats">
                {[...stats, ['Repeat rate', repeatRate, Repeat, '#493326', (n: number) => `${n}%`] as (typeof stats)[number]].map(([name, value, Icon, tone, format], i) => (
                  <motion.div key={name} className="stat" style={{ ['--tone' as string]: tone }} initial={{ opacity: 0, y: 22 }} animate={{ opacity: 1, y: 0 }} whileHover={{ y: -5 }} transition={{ delay: i * 0.05, type: 'spring', stiffness: 220, damping: 22 }}>
                    <i><Icon size={19} aria-hidden /></i>
                    <strong><CountUp value={value} format={format} /></strong>
                    <span>{name}</span>
                  </motion.div>
                ))}
              </div>

              {!d.totals.orders ? (
                <motion.section className="panel brew" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>
                  <Cup />
                  <div>
                    <h2>Your first cup is waiting</h2>
                    <p className="muted">No paid bills in this range yet. Charts appear here as soon as you record one.</p>
                    <div className="brew-steps">
                      <Link to="/owner/products"><strong>1. Build the menu</strong><span>Add products and prices</span></Link>
                      <Link to="/owner/pos"><strong>2. Ring up a bill</strong><span>Take payment in the POS</span></Link>
                      <Link to="/owner/qr"><strong>3. Print your QR</strong><span>Let guests collect stamps</span></Link>
                    </div>
                  </div>
                </motion.section>
              ) : (
                <>
                  <div className="cols-2"><Trend data={d.series} /><Products data={d.products} /></div>
                  <div className="cols-2"><Orders data={d.hours} /><Payments data={d.payments} /></div>
                </>
              )}

              {d.recent.length > 0 && (
                <section className="panel">
                  <div className="row between"><h2>Recent transactions</h2><Link to="/owner/orders" className="small">All orders</Link></div>
                  <div className="table-wrap">
                    <table className="data">
                      <thead><tr><th>Bill</th><th>When</th><th>Type</th><th>Method</th><th>Status</th><th className="num">Total</th></tr></thead>
                      <tbody>
                        {d.recent.map((o) => (
                          <tr key={o._id}>
                            <td>#{o.orderNo}</td><td>{when(o.paidAt)}</td><td>{o.type === 'dine_in' ? `Table ${o.tableName}` : 'Counter'}</td>
                            <td>{o.paymentMethod.toUpperCase()}</td><td><span className={`badge ${o.status === 'paid' ? 'good' : 'bad'}`}>{o.status}</span></td>
                            <td className="num">{inr(o.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          );
        }}
      </Load>
    </div>
  );
}
