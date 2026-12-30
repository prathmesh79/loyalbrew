import { motion } from 'framer-motion';
import { useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { inr, istToday } from '../utils/format';
import { Empty, Input } from './ui';

const COLORS = ['#b9854b', '#493326', '#71836a', '#d6ac70'];

export interface Report {
  from: string; to: string;
  totals: { revenue: number; orders: number; tax: number; discount: number; averageOrder: number; stampsIssued: number; redemptions: number; totalCustomers: number; returningCustomers: number };
  series: { key: string; revenue: number; orders: number }[];
  hours: { key: string; revenue: number; orders: number }[];
  payments: { key: string; revenue: number; orders: number }[];
  products: { name: string; qty: number; revenue: number }[];
}

export function useRange(days = 30) {
  const [range, setRange] = useState({ from: istToday(days - 1), to: istToday() });
  const controls = (
    <div className="filters">
      {([['Today', 1], ['7 days', 7], ['30 days', 30], ['90 days', 90]] as const).map(([text, n]) => (
        <button key={text} className={`btn sm ${range.from === istToday(n - 1) && range.to === istToday() ? '' : 'ghost'}`} onClick={() => setRange({ from: istToday(n - 1), to: istToday() })}>{text}</button>
      ))}
      <Input label="From" type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} />
      <Input label="To" type="date" value={range.to} min={range.from} max={istToday()} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} />
    </div>
  );
  return { query: `from=${range.from}&to=${range.to}`, controls };
}

export const Kpis = ({ items }: { items: [string, string | number, boolean?][] }) => (
  <div className="kpis">
    {items.map(([name, value, accent], i) => (
      <motion.div key={name} className={`kpi ${accent ? 'accent' : ''}`} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
        <span>{name}</span><strong>{value}</strong>
      </motion.div>
    ))}
  </div>
);

const axis = { tick: { fontSize: 11, fill: '#6f6056' }, tickLine: false, axisLine: false } as const;
const Chart = ({ title, empty, children }: { title: string; empty: boolean; children: React.ReactElement }) => (
  <section className="panel">
    <h2>{title}</h2>
    {empty ? <Empty title="No sales in this range"><p>Figures appear once bills are paid.</p></Empty> : <ResponsiveContainer width="100%" height={260}>{children}</ResponsiveContainer>}
  </section>
);

export const Trend = ({ data, title = 'Sales trend' }: { data: { key: string; revenue: number }[]; title?: string }) => (
  <Chart title={title} empty={!data.length}>
    <AreaChart data={data.map((d) => ({ key: d.key.slice(5) || d.key, Revenue: d.revenue / 100 }))}>
      <defs><linearGradient id="brewFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#b9854b" stopOpacity={0.55} /><stop offset="100%" stopColor="#b9854b" stopOpacity={0.02} /></linearGradient></defs>
      <CartesianGrid stroke="#eee4d5" vertical={false} />
      <XAxis dataKey="key" {...axis} />
      <YAxis {...axis} width={52} />
      <Tooltip formatter={(v) => inr(Number(v) * 100)} />
      <Area type="monotone" dataKey="Revenue" stroke="#b9854b" strokeWidth={3} fill="url(#brewFill)" dot={data.length < 15} />
    </AreaChart>
  </Chart>
);

export const Products = ({ data }: { data: Report['products'] }) => (
  <Chart title="Popular products" empty={!data.length}>
    <BarChart data={data.slice(0, 7)} layout="vertical" margin={{ left: 12 }}>
      <XAxis type="number" hide />
      <YAxis type="category" dataKey="name" {...axis} width={120} />
      <Tooltip formatter={(v, _n, item) => [`${v} sold · ${inr((item.payload as { revenue: number }).revenue)}`, 'Sales']} />
      <Bar dataKey="qty" fill="#493326" radius={[0, 3, 3, 0]} barSize={18} />
    </BarChart>
  </Chart>
);

export const Orders = ({ data }: { data: Report['hours'] }) => (
  <Chart title="Order activity by hour" empty={!data.length}>
    <BarChart data={data.map((d) => ({ hour: `${d.key}:00`, Orders: d.orders }))}>
      <CartesianGrid stroke="#eee4d5" vertical={false} />
      <XAxis dataKey="hour" {...axis} />
      <YAxis {...axis} width={32} allowDecimals={false} />
      <Tooltip />
      <Bar dataKey="Orders" fill="#b9854b" radius={[3, 3, 0, 0]} />
    </BarChart>
  </Chart>
);

export const Payments = ({ data }: { data: Report['payments'] }) => (
  <section className="panel">
    <h2>Payment breakdown</h2>
    {!data.length ? <Empty title="No payments yet" /> : (
      <div className="row">
        <ResponsiveContainer width={180} height={180}>
          <PieChart>
            <Pie data={data} dataKey="revenue" nameKey="key" innerRadius={50} outerRadius={80}>{data.map((d, i) => <Cell key={d.key} fill={COLORS[i % 4]} />)}</Pie>
            <Tooltip formatter={(v) => inr(Number(v))} />
          </PieChart>
        </ResponsiveContainer>
        <div className="grow stack">
          {data.map((d, i) => (
            <div key={d.key} className="row between small">
              <span><span aria-hidden style={{ display: 'inline-block', width: 10, height: 10, background: COLORS[i % 4], marginRight: 8 }} />{d.key.toUpperCase()} · {d.orders} orders</span>
              <strong>{inr(d.revenue)}</strong>
            </div>
          ))}
        </div>
      </div>
    )}
  </section>
);
