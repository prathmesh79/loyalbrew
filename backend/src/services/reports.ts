import type { Id } from '../utils/core.js';
import mongoose from 'mongoose';
import { Membership, Order, Redemption, StampTransaction } from '../models/index.js';
import { DAY, istDate, istStart } from '../utils/core.js';

const TZ = 'Asia/Kolkata';
export type Bucket = 'day' | 'week' | 'month';

export async function report(cafeId: Id, start: Date, end: Date, bucket: Bucket = 'day') {
  const cid = new mongoose.Types.ObjectId(String(cafeId));
  const paid = { cafeId: cid, status: 'paid', paidAt: { $gte: start, $lt: end } };
  const format = bucket === 'month' ? '%Y-%m' : bucket === 'week' ? '%G-W%V' : '%Y-%m-%d';
  const sum = { revenue: { $sum: '$total' }, orders: { $sum: 1 } };

  const [facets, stamps, redemptions, totalCustomers, returningCustomers] = await Promise.all([
    Order.aggregate([
      { $match: paid },
      {
        $facet: {
          totals: [{ $group: { _id: null, ...sum, tax: { $sum: '$tax' }, discount: { $sum: '$discount' } } }],
          series: [
            { $group: { _id: { $dateToString: { date: '$paidAt', format, timezone: TZ } }, ...sum } },
            { $sort: { _id: 1 } },
          ],
          hours: [{ $group: { _id: { $hour: { date: '$paidAt', timezone: TZ } }, ...sum } }, { $sort: { _id: 1 } }],
          payments: [{ $group: { _id: '$paymentMethod', ...sum } }, { $sort: { revenue: -1 } }],
          types: [{ $group: { _id: '$type', ...sum } }],
          products: [
            { $unwind: '$items' },
            { $group: { _id: '$items.productId', name: { $last: '$items.name' }, qty: { $sum: '$items.qty' }, revenue: { $sum: '$items.total' } } },
            { $sort: { qty: -1, revenue: -1 } },
            { $limit: 10 },
          ],
        },
      },
    ]),
    StampTransaction.aggregate([
      { $match: { cafeId: cid, type: { $in: ['earn', 'reversal'] }, createdAt: { $gte: start, $lt: end } } },
      { $group: { _id: null, n: { $sum: '$delta' } } },
    ]),
    Redemption.countDocuments({ cafeId: cid, status: 'redeemed', redeemedAt: { $gte: start, $lt: end } }),
    Membership.countDocuments({ cafeId: cid, visits: { $gt: 0 } }),
    Membership.countDocuments({ cafeId: cid, visits: { $gte: 2 } }),
  ]);

  const f = facets[0]!;
  const t = f.totals[0] ?? { revenue: 0, orders: 0, tax: 0, discount: 0 };
  const shape = (rows: { _id: unknown; revenue: number; orders: number }[]) =>
    rows.map((r) => ({ key: String(r._id), revenue: r.revenue, orders: r.orders }));

  return {
    totals: {
      revenue: t.revenue as number,
      orders: t.orders as number,
      tax: t.tax as number,
      discount: t.discount as number,
      averageOrder: t.orders ? Math.round(t.revenue / t.orders) : 0,
      stampsIssued: (stamps[0]?.n ?? 0) as number,
      redemptions,
      totalCustomers,
      returningCustomers,
    },
    series: shape(f.series),
    hours: shape(f.hours),
    payments: shape(f.payments),
    types: shape(f.types),
    products: (f.products as { name: string; qty: number; revenue: number }[]).map((p) => ({ name: p.name, qty: p.qty, revenue: p.revenue })),
  };
}

export async function dashboard(cafeId: Id, start: Date, end: Date) {
  const todayStart = istStart(istDate());
  const [range, today, recent] = await Promise.all([
    report(cafeId, start, end),
    report(cafeId, todayStart, new Date(todayStart.getTime() + DAY)),
    Order.find({ cafeId, status: { $in: ['paid', 'refunded'] } })
      .sort({ paidAt: -1 })
      .limit(8)
      .select('orderNo type tableName total paymentMethod status paidAt'),
  ]);
  return { ...range, today: today.totals, recent };
}

/** Quote every cell and neutralise spreadsheet formulas. */
export function toCsv(rows: (string | number)[][]) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          let s = String(cell);
          if (typeof cell === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
          return `"${s.replace(/"/g, '""')}"`;
        })
        .join(','),
    )
    .join('\r\n');
}
