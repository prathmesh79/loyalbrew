import { Gift, Plus } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../api/client';
import { Check, Empty, formValues, ImageUpload, Input, Load, Modal, Textarea, useAction, useApi } from '../../components/ui';
import { Page } from '../../layouts/Shell';
import { day, inr, label, toPaise, when } from '../../utils/format';

interface Program { active: boolean; cardSize: number; stampsPerBill: number; minBill: number; otpHours: number; welcome: string }
interface Reward { _id: string; title: string; description: string; requiredStamps: number; imageUrl: string; endsAt: string | null; maxPerCustomer: number; active: boolean }

export function Loyalty() {
  const query = useApi<{ program: Program }>(['program'], '/cafe/program');
  const save = useAction((body: object) => api('/cafe/program', { method: 'PATCH', body }), { success: 'Loyalty settings saved', refresh: ['program'] });
  return (
    <Page title="Loyalty" description="How customers earn stamps.">
      <div className="panel" style={{ maxWidth: 720 }}>
        <Load query={query}>
          {({ program: p }) => (
            <form className="form-grid" onSubmit={(e) => {
              const v = formValues(e);
              save.mutate({ active: v.active === 'on', cardSize: Number(v.cardSize), stampsPerBill: Number(v.stampsPerBill), minBill: toPaise(v.minBill!), otpHours: Number(v.otpHours), welcome: v.welcome });
            }}>
              <div className="full"><Check label="Stamp collection is on" name="active" defaultChecked={p.active} /></div>
              <Input label="Stamps on a card" name="cardSize" type="number" min="3" max="30" required defaultValue={p.cardSize} />
              <Input label="Stamps per eligible bill" name="stampsPerBill" type="number" min="1" max="5" required defaultValue={p.stampsPerBill} />
              <Input label="Minimum bill (₹)" name="minBill" type="number" min="0" step="0.01" required defaultValue={p.minBill / 100} hint={p.minBill ? `Bills under ${inr(p.minBill)} get no code` : 'Every paid bill qualifies'} />
              <Input label="Code valid for (hours)" name="otpHours" type="number" min="1" max="168" required defaultValue={p.otpHours} />
              <Input label="Welcome message" name="welcome" maxLength={140} defaultValue={p.welcome} className="full" />
              <div className="full"><button className="btn" disabled={save.isPending}>Save settings</button></div>
            </form>
          )}
        </Load>
      </div>
    </Page>
  );
}

export function Rewards() {
  const query = useApi<{ rewards: Reward[] }>(['rewards'], '/cafe/rewards');
  const [editing, setEditing] = useState<Reward | 'new' | null>(null);
  return (
    <Page title="Rewards" description="What a full card unlocks." actions={<button className="btn" onClick={() => setEditing('new')}><Plus size={16} aria-hidden /> Add reward</button>}>
      <Load query={query}>
        {(d) => !d.rewards.length ? <div className="panel"><Empty title="No rewards yet"><p>For example: a free cappuccino after 10 stamps.</p></Empty></div> : (
          <div className="cards">
            {d.rewards.map((r) => (
              <article key={r._id} className="card-item">
                {r.imageUrl && <img src={r.imageUrl} alt="" />}
                <div>
                  <h3>{r.title}</h3>
                  <p className="muted small">{r.description}</p>
                  <div className="row"><span className="badge">{r.requiredStamps} stamps</span><span className={`badge ${r.active ? 'good' : 'bad'}`}>{r.active ? 'Active' : 'Off'}</span>{r.endsAt && <span className="badge">Ends {day(r.endsAt)}</span>}</div>
                  <button className="btn ghost sm" onClick={() => setEditing(r)}>Edit</button>
                </div>
              </article>
            ))}
          </div>
        )}
      </Load>
      {editing && <RewardModal reward={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </Page>
  );
}

function RewardModal({ reward, onClose }: { reward?: Reward; onClose: () => void }) {
  const [imageUrl, setImage] = useState(reward?.imageUrl ?? '');
  const options = { refresh: ['rewards', 'notifications'], onSuccess: onClose };
  const save = useAction((body: object) => api(reward ? `/cafe/rewards/${reward._id}` : '/cafe/rewards', { method: reward ? 'PATCH' : 'POST', body }), { ...options, success: 'Reward saved' });
  const remove = useAction(() => api(`/cafe/rewards/${reward!._id}`, { method: 'DELETE' }), { ...options, success: 'Reward removed' });
  return (
    <Modal title={reward ? 'Edit reward' : 'New reward'} onClose={onClose}>
      <form className="form-grid" onSubmit={(e) => {
        const v = formValues(e);
        save.mutate({
          title: v.title, description: v.description, requiredStamps: Number(v.requiredStamps), imageUrl,
          endsAt: v.endsAt ? `${v.endsAt}T23:59:59+05:30` : null, maxPerCustomer: Number(v.maxPerCustomer), active: v.active === 'on',
        });
      }}>
        <Input label="Title" name="title" required maxLength={80} defaultValue={reward?.title} className="full" />
        <Textarea label="Description and conditions" name="description" maxLength={300} defaultValue={reward?.description} className="full" />
        <Input label="Stamps required" name="requiredStamps" type="number" min="1" max="100" required defaultValue={reward?.requiredStamps ?? 10} />
        <Input label="Uses per customer" name="maxPerCustomer" type="number" min="0" required defaultValue={reward?.maxPerCustomer ?? 0} hint="0 means unlimited" />
        <Input label="Offer ends (optional)" name="endsAt" type="date" defaultValue={reward?.endsAt ? new Date(new Date(reward.endsAt).getTime() + 19800000).toISOString().slice(0, 10) : ''} />
        <Check label="Active" name="active" defaultChecked={reward?.active ?? true} />
        <div className="full"><ImageUpload label="Reward image" value={imageUrl} onChange={setImage} /></div>
        <div className="full row between">
          <button className="btn" disabled={save.isPending}>Save reward</button>
          {reward && <button type="button" className="btn ghost" onClick={() => window.confirm(`Remove ${reward.title}?`) && remove.mutate()}><Gift size={14} aria-hidden /> Remove</button>}
        </div>
      </form>
    </Modal>
  );
}

interface Customer { id: string; name: string; phone: string; balance: number; lifetime: number; visits: number; redeemed: number; lastVisitAt: string }

export function Customers() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Customer | null>(null);
  const query = useApi<{ customers: Customer[]; total: number; pages: number }>(['customers'], `/cafe/customers?page=${page}&search=${encodeURIComponent(search)}`);
  return (
    <Page title="Customers" description="Members who have collected a stamp at your cafe." actions={<Input label="Search name or mobile" type="search" value={search} maxLength={60} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />}>
      <div className="panel">
        <Load query={query}>
          {(d) => !d.customers.length ? <Empty title="No customers yet"><p>They appear after collecting their first stamp.</p></Empty> : (
            <>
              <div className="table-wrap"><table className="data">
                <thead><tr><th>Customer</th><th>Mobile</th><th className="num">Visits</th><th className="num">Balance</th><th className="num">Redeemed</th><th>Last visit</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>{d.customers.map((c) => (
                  <tr key={c.id}><td><strong>{c.name}</strong> {c.visits >= 2 && <span className="badge good">Returning</span>}</td><td>{c.phone}</td>
                    <td className="num">{c.visits}</td><td className="num">{c.balance}</td><td className="num">{c.redeemed}</td><td>{when(c.lastVisitAt)}</td>
                    <td className="num"><button className="btn ghost sm" onClick={() => setSelected(c)}>History</button></td></tr>
                ))}</tbody>
              </table></div>
              <div className="pager"><span>{d.total} members · page {page} of {d.pages}</span>
                <button className="btn ghost sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                <button className="btn ghost sm" disabled={page >= d.pages} onClick={() => setPage(page + 1)}>Next</button>
              </div>
            </>
          )}
        </Load>
      </div>
      {selected && <History customer={selected} onClose={() => setSelected(null)} />}
    </Page>
  );
}

function History({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const query = useApi<{ history: { _id: string; type: string; delta: number; note: string; createdAt: string }[] }>(['history', customer.id], `/cafe/customers/${customer.id}/history`);
  return (
    <Modal title={customer.name} onClose={onClose}>
      <Load query={query}>
        {(d) => (
          <table className="data"><tbody>{d.history.map((h) => (
            <tr key={h._id}><td>{when(h.createdAt)}</td><td>{label(h.type)} · {h.note}</td><td className="num">{h.delta > 0 ? `+${h.delta}` : h.delta}</td></tr>
          ))}</tbody></table>
        )}
      </Load>
    </Modal>
  );
}
