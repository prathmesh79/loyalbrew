import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import { Empty, formValues, Input, Load, Modal, Select, useAction, useApi } from '../../components/ui';
import { Page } from '../../layouts/Shell';
import { inr, when } from '../../utils/format';
import type { TableInfo } from '../pos/Pos';

export function Tables() {
  const navigate = useNavigate();
  const query = useApi<{ tables: TableInfo[] }>(['tables'], '/cafe/tables', { refetchInterval: 15_000 });
  const [selected, setSelected] = useState<TableInfo | 'new' | null>(null);
  const table = selected && selected !== 'new' ? selected : undefined;
  const options = { refresh: ['tables'], onSuccess: () => setSelected(null) };
  const save = useAction((body: object) => api(table ? `/cafe/tables/${table._id}` : '/cafe/tables', { method: table ? 'PATCH' : 'POST', body }), { ...options, success: 'Table saved' });
  const remove = useAction(() => api(`/cafe/tables/${table!._id}`, { method: 'DELETE' }), { ...options, success: 'Table archived' });
  const transfer = useAction((to: string) => api(`/cafe/orders/${table!.order!._id}/transfer`, { method: 'POST', body: { tableId: to } }), { ...options, success: 'Order moved' });
  return (
    <Page title="Tables" description="Floor view. Select a table to bill, move or edit it." actions={<button className="btn" onClick={() => setSelected('new')}><Plus size={16} aria-hidden /> Add table</button>}>
      <Load query={query}>
        {(d) => !d.tables.length ? <div className="panel"><Empty title="No tables yet"><p>Add tables to take dine-in orders.</p></Empty></div> : (
          <div className="floor">
            {d.tables.map((t) => (
              <button key={t._id} className={`seat ${t.status} ${t.capacity <= 2 ? 'round' : ''}`} onClick={() => setSelected(t)}>
                <strong>{t.name}</strong>
                <span className="small">{t.capacity} seats · {t.status}</span>
                {t.order && <span className="small">#{t.order.orderNo} · {t.order.items} items · {inr(t.order.total)}</span>}
              </button>
            ))}
          </div>
        )}
      </Load>
      {selected && (
        <Modal title={table ? `Table ${table.name}` : 'New table'} onClose={() => setSelected(null)}>
          {table && (
            <div className="stack" style={{ marginBottom: 24 }}>
              {table.order ? (
                <>
                  <p>Order #{table.order.orderNo} · {inr(table.order.total)} · open since {when(table.order.since)}</p>
                  <button className="btn" onClick={() => navigate(`/owner/pos?order=${table.order!._id}`)}>Open order and check out</button>
                  <Select label="Transfer order to" value="" onChange={(e) => e.target.value && transfer.mutate(e.target.value)}>
                    <option value="">Choose a free table</option>
                    {query.data?.tables.filter((t) => t.status === 'available').map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
                  </Select>
                </>
              ) : <button className="btn" onClick={() => navigate(`/owner/pos?table=${table._id}`)}>Start an order</button>}
            </div>
          )}
          <form className="form-grid" key={table?._id ?? 'new'} onSubmit={(e) => { const v = formValues(e); save.mutate({ name: v.name, capacity: Number(v.capacity) }); }}>
            <Input label="Table name" name="name" required maxLength={30} defaultValue={table?.name} placeholder="T1" />
            <Input label="Capacity" name="capacity" type="number" min="1" max="50" required defaultValue={table?.capacity ?? 4} />
            <div className="full row between">
              <button className="btn" disabled={save.isPending}>Save table</button>
              {table && !table.order && <button type="button" className="btn ghost" onClick={() => window.confirm(`Archive table ${table.name}?`) && remove.mutate()}>Archive</button>}
            </div>
          </form>
        </Modal>
      )}
    </Page>
  );
}
