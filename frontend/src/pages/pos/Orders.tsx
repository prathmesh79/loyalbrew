import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import { Empty, formValues, Input, Load, Modal, Select, Textarea, useAction, useApi } from '../../components/ui';
import type { CafeRef } from '../../context/session';
import { allows, Page } from '../../layouts/Shell';
import { inr, when } from '../../utils/format';
import type { Order, TableInfo } from './Pos';
import { Receipt } from './Receipt';

export function OrdersPage({ cafe, base }: { cafe: CafeRef; base: string }) {
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Order | null>(null);
  const query = useApi<{ orders: Order[]; total: number; pages: number }>(['orders'], `/cafe/orders?page=${page}${status ? `&status=${status}` : ''}${search ? `&search=${search}` : ''}`, { refetchInterval: 30_000 });
  return (
    <Page title="Orders" description="Open tabs and completed bills." actions={
      <div className="filters">
        <Input label="Bill number" inputMode="numeric" value={search} onChange={(e) => { setSearch(e.target.value.replace(/\D/g, '').slice(0, 9)); setPage(1); }} />
        <Select label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All</option><option value="open">Open</option><option value="paid">Paid</option><option value="cancelled">Cancelled</option><option value="refunded">Refunded</option>
        </Select>
      </div>
    }>
      <div className="panel">
        <Load query={query}>
          {(d) => !d.orders.length ? <Empty title="No orders found" /> : (
            <>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Bill</th><th>Created</th><th>Type</th><th>Items</th><th>Status</th><th className="num">Total</th><th><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {d.orders.map((o) => (
                      <tr key={o._id}>
                        <td><strong>#{o.orderNo}</strong></td><td>{when(o.createdAt)}</td><td>{o.type === 'dine_in' ? `Table ${o.tableName}` : 'Counter'}</td>
                        <td>{o.items.reduce((a, i) => a + i.qty, 0)}</td>
                        <td><span className={`badge ${o.status === 'paid' ? 'good' : o.status === 'open' ? '' : 'bad'}`}>{o.status}</span></td>
                        <td className="num">{inr(o.total)}</td>
                        <td className="num"><button className="btn ghost sm" onClick={() => setSelected(o)}>View</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="pager">
                <span>{d.total} orders · page {page} of {d.pages}</span>
                <button className="btn ghost sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                <button className="btn ghost sm" disabled={page >= d.pages} onClick={() => setPage(page + 1)}>Next</button>
              </div>
            </>
          )}
        </Load>
      </div>
      {selected && <OrderModal order={selected} cafe={cafe} base={base} onClose={() => setSelected(null)} />}
    </Page>
  );
}

function OrderModal({ order, cafe, base, onClose }: { order: Order; cafe: CafeRef; base: string; onClose: () => void }) {
  const navigate = useNavigate();
  const [ask, setAsk] = useState<'cancel' | 'refund' | null>(null);
  const tables = useApi<{ tables: TableInfo[] }>(['tables'], '/cafe/tables', { enabled: order.status === 'open' && order.type === 'dine_in' });
  const done = { refresh: ['orders', 'tables', 'dashboard', 'receipt', 'products'], onSuccess: onClose };
  const close = useAction((body: Record<string, string>) => api(`/cafe/orders/${order._id}/${ask}`, { method: 'POST', body }), { ...done, success: 'Order updated' });
  const transfer = useAction((tableId: string) => api(`/cafe/orders/${order._id}/transfer`, { method: 'POST', body: { tableId } }), { ...done, success: 'Order moved' });
  return (
    <Modal title={`Order #${order.orderNo}`} onClose={onClose}>
      {ask ? (
        <form className="stack" onSubmit={(e) => close.mutate(formValues(e))}>
          <p>{ask === 'refund' ? `Refund ${inr(order.total)}? Return the money to the customer yourself. Any stamp from this bill is reversed.` : 'Cancel this unpaid order?'}</p>
          <Textarea label="Reason" name="reason" required maxLength={200} />
          <div className="row">
            <button className="btn danger" disabled={close.isPending}>Confirm {ask}</button>
            <button type="button" className="btn ghost" onClick={() => setAsk(null)}>Back</button>
          </div>
        </form>
      ) : (
        <div className="stack">
          <Receipt orderId={order._id} />
          {order.closedReason && <p className="small muted">Reason: {order.closedReason}</p>}
          {order.status === 'open' && order.type === 'dine_in' && allows(cafe, ['tables.transfer']) && (
            <Select label="Move to another table" value="" onChange={(e) => e.target.value && transfer.mutate(e.target.value)}>
              <option value="">Choose a free table</option>
              {tables.data?.tables.filter((t) => t.status === 'available').map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
            </Select>
          )}
          <div className="row">
            {order.status === 'open' && allows(cafe, ['pos']) && <button className="btn" onClick={() => navigate(`${base}/pos?order=${order._id}`)}>Open in POS</button>}
            {order.status === 'open' && allows(cafe, ['orders.cancel']) && <button className="btn ghost" onClick={() => setAsk('cancel')}>Cancel order</button>}
            {order.status === 'paid' && allows(cafe, ['orders.refund']) && <button className="btn ghost" onClick={() => setAsk('refund')}>Refund</button>}
          </div>
        </div>
      )}
    </Modal>
  );
}
