import { Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api } from '../../api/client';
import { Kpis, Trend, useRange } from '../../components/analytics';
import { Check, Empty, formValues, Input, Load, Modal, Select, Textarea, useAction, useApi } from '../../components/ui';
import { Page } from '../../layouts/Shell';
import { day, inr, label, toPaise, when } from '../../utils/format';
import { InviteModal } from '../owner/Account';

interface Stats {
  cafes: number; activeCafes: number; customers: number; pendingInvoices: number; unreadMessages: number; platformRevenue: number;
  subscriptions: { key: string; count: number }[]; revenueSeries: { key: string; value: number }[];
  usageSeries: { key: string; orders: number; value: number }[]; topCafes: { name: string; orders: number; value: number }[];
}

export function AdminOverview({ analytics = false }: { analytics?: boolean }) {
  const range = useRange(30);
  const query = useApi<Stats>(['admin-stats'], `/admin/stats?${range.query}`);
  return (
    <Page title={analytics ? 'Usage analytics' : 'Platform dashboard'} actions={range.controls}>
      <Load query={query}>
        {(d) => {
          const orders = d.usageSeries.reduce((a, s) => a + s.orders, 0);
          const value = d.usageSeries.reduce((a, s) => a + s.value, 0);
          return (
            <>
              <Kpis items={analytics
                ? [['Bills in range', orders, true], ['Value billed by cafes', inr(value)], ['Customers', d.customers], ['Active cafes', d.activeCafes]]
                : [['Platform revenue (all time)', inr(d.platformRevenue), true], ['Cafes', d.cafes], ['Active cafes', d.activeCafes], ['Customers', d.customers], ['Pending invoices', d.pendingInvoices], ['Unread messages', d.unreadMessages]]} />
              <div className="cols-2">
                {analytics
                  ? <Trend title="Value billed through LoyalBrew" data={d.usageSeries.map((s) => ({ key: s.key, revenue: s.value }))} />
                  : <Trend title="Subscription revenue" data={d.revenueSeries.map((s) => ({ key: s.key, revenue: s.value }))} />}
                <section className="panel">
                  <h2>{analytics ? 'Most active cafes' : 'Subscriptions by status'}</h2>
                  {analytics ? (!d.topCafes.length ? <Empty title="No bills in range" /> : (
                    <table className="data"><thead><tr><th>Cafe</th><th className="num">Bills</th><th className="num">Value</th></tr></thead>
                      <tbody>{d.topCafes.map((c) => <tr key={c.name}><td>{c.name}</td><td className="num">{c.orders}</td><td className="num">{inr(c.value)}</td></tr>)}</tbody></table>
                  )) : (
                    <table className="data"><tbody>{d.subscriptions.map((s) => <tr key={s.key}><td>{label(s.key)}</td><td className="num">{s.count}</td></tr>)}</tbody></table>
                  )}
                </section>
              </div>
            </>
          );
        }}
      </Load>
    </Page>
  );
}

interface AdminCafe {
  _id: string; name: string; slug: string; city: string; phone: string; address: string; status: string; createdAt: string; planKey: string; subscriptionState: string; periodEnd: string;
  owner: { name: string; email: string } | null; orders: number; customers: number; usage: { products: number; staff: number; tables: number };
}

export function AdminCafes() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<AdminCafe | 'new' | null>(null);
  const [invite, setInvite] = useState<{ inviteLink: string; emailed: boolean } | null>(null);
  const query = useApi<{ cafes: AdminCafe[]; total: number; pages: number }>(['admin-cafes'], `/admin/cafes?page=${page}&search=${encodeURIComponent(search)}`);
  const cafe = editing && editing !== 'new' ? editing : undefined;
  const save = useAction((body: object) => api<{ inviteLink?: string }>(cafe ? `/admin/cafes/${cafe._id}` : '/admin/cafes', { method: cafe ? 'PATCH' : 'POST', body }), {
    success: 'Cafe saved', refresh: ['admin-cafes'],
    onSuccess: (d) => { setEditing(null); if (d.inviteLink) setInvite({ inviteLink: d.inviteLink, emailed: false }); },
  });
  return (
    <Page title="Cafes" actions={<><Input label="Search" type="search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /><button className="btn" onClick={() => setEditing('new')}><Plus size={16} aria-hidden /> Add cafe</button></>}>
      <div className="panel">
        <Load query={query}>
          {(d) => !d.cafes.length ? <Empty title="No cafes" /> : (
            <>
              <div className="table-wrap"><table className="data">
                <thead><tr><th>Cafe</th><th>Owner</th><th>Plan</th><th>Status</th><th className="num">Bills</th><th className="num">Members</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>{d.cafes.map((c) => (
                  <tr key={c._id}><td><strong>{c.name}</strong><br /><span className="muted small">{c.city} · joined {day(c.createdAt)}</span></td>
                    <td>{c.owner?.name}<br /><span className="muted small">{c.owner?.email}</span></td>
                    <td>{c.planKey}<br /><span className="muted small">{label(c.subscriptionState)}</span></td>
                    <td><span className={`badge ${c.status === 'active' ? 'good' : 'bad'}`}>{c.status}</span></td>
                    <td className="num">{c.orders}</td><td className="num">{c.customers}</td>
                    <td className="num"><button className="btn ghost sm" onClick={() => setEditing(c)}>Edit</button></td></tr>
                ))}</tbody>
              </table></div>
              <div className="pager"><span>{d.total} cafes · page {page} of {d.pages}</span>
                <button className="btn ghost sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                <button className="btn ghost sm" disabled={page >= d.pages} onClick={() => setPage(page + 1)}>Next</button></div>
            </>
          )}
        </Load>
      </div>
      {editing && (
        <Modal title={cafe ? cafe.name : 'Add cafe'} onClose={() => setEditing(null)}>
          <form className="form-grid" onSubmit={(e) => save.mutate(formValues(e))}>
            <Input label="Cafe name" name="name" required defaultValue={cafe?.name} />
            <Input label="City" name="city" required defaultValue={cafe?.city ?? 'Nagpur'} />
            <Input label="Mobile" name="phone" type="tel" defaultValue={cafe?.phone} />
            <Input label="Address" name="address" defaultValue={cafe?.address} />
            {!cafe && <><Input label="Owner name" name="ownerName" required /><Input label="Owner email" name="ownerEmail" type="email" required /></>}
            <div className="full row between">
              <button className="btn" disabled={save.isPending}>Save</button>
              {cafe && <button type="button" className={`btn ${cafe.status === 'active' ? 'danger' : 'ghost'}`}
                onClick={() => window.confirm(`${cafe.status === 'active' ? 'Suspend' : 'Activate'} ${cafe.name}?`) && save.mutate({ status: cafe.status === 'active' ? 'suspended' : 'active' })}>
                {cafe.status === 'active' ? 'Suspend cafe' : 'Activate cafe'}</button>}
            </div>
          </form>
        </Modal>
      )}
      {invite && <InviteModal invite={invite} onClose={() => setInvite(null)} />}
    </Page>
  );
}

interface Subs {
  subscriptions: { cafeId: string; cafe: string; planKey: string; status: string; state: string; periodEnd: string; cancelRequested: boolean; cancelReason: string }[];
  invoices: { _id: string; cafe: string; planKey: string; amount: number; status: string; provider: string; reference: string; createdAt: string }[];
}

export function AdminSubscriptions() {
  const query = useApi<Subs>(['admin-subs'], '/admin/subscriptions');
  const plans = useApi<{ plans: { key: string; name: string }[] }>(['admin-plans'], '/admin/plans');
  const [editing, setEditing] = useState<Subs['subscriptions'][number] | null>(null);
  const refresh = ['admin-subs', 'admin-stats', 'admin-cafes'];
  const save = useAction((body: object) => api(`/admin/subscriptions/${editing!.cafeId}`, { method: 'PATCH', body }), { success: 'Subscription updated', refresh, onSuccess: () => setEditing(null) });
  const invoice = useAction(({ id, action, reference }: { id: string; action: 'mark-paid' | 'void'; reference?: string }) =>
    api(`/admin/invoices/${id}/${action}`, { method: 'POST', body: reference ? { reference } : {} }), { success: 'Invoice updated', refresh });
  return (
    <Page title="Subscriptions" description="Record offline payments only after the money has arrived.">
      <Load query={query}>
        {(d) => (
          <div className="stack">
            <section className="panel"><h2>Cafe subscriptions</h2>
              <div className="table-wrap"><table className="data">
                <thead><tr><th>Cafe</th><th>Plan</th><th>State</th><th>Period ends</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>{d.subscriptions.map((s) => (
                  <tr key={s.cafeId}><td>{s.cafe}{s.cancelRequested && <><br /><span className="badge bad">Cancellation requested</span> <span className="muted small">{s.cancelReason}</span></>}</td>
                    <td>{s.planKey}</td><td>{label(s.state)}</td><td>{day(s.periodEnd)}</td>
                    <td className="num"><button className="btn ghost sm" onClick={() => setEditing(s)}>Edit</button></td></tr>
                ))}</tbody>
              </table></div>
            </section>
            <section className="panel"><h2>Invoices</h2>
              {!d.invoices.length ? <Empty title="No invoices yet" /> : (
                <div className="table-wrap"><table className="data">
                  <thead><tr><th>Created</th><th>Cafe</th><th>Plan</th><th className="num">Amount</th><th>Status</th><th>Reference</th><th><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>{d.invoices.map((i) => (
                    <tr key={i._id}><td>{day(i.createdAt)}</td><td>{i.cafe}</td><td>{i.planKey}</td><td className="num">{inr(i.amount)}</td>
                      <td><span className={`badge ${i.status === 'paid' ? 'good' : ''}`}>{i.status}</span></td><td>{i.reference}</td>
                      <td className="num">{i.status === 'pending' && <>
                        <button className="btn sm" onClick={() => { const reference = window.prompt(`Payment reference for ${inr(i.amount)} received from ${i.cafe}`); if (reference?.trim()) invoice.mutate({ id: i._id, action: 'mark-paid', reference }); }}>Record payment</button>{' '}
                        <button className="btn ghost sm" onClick={() => window.confirm('Void this invoice?') && invoice.mutate({ id: i._id, action: 'void' })}>Void</button></>}</td></tr>
                  ))}</tbody>
                </table></div>
              )}
            </section>
          </div>
        )}
      </Load>
      {editing && (
        <Modal title={editing.cafe} onClose={() => setEditing(null)}>
          <form className="stack" onSubmit={(e) => { const v = formValues(e); save.mutate({ planKey: v.planKey, status: v.status, periodEnd: `${v.periodEnd}T23:59:59+05:30` }); }}>
            <Select label="Plan" name="planKey" defaultValue={editing.planKey}>{plans.data?.plans.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</Select>
            <Select label="Status" name="status" defaultValue={editing.status}><option value="trial">Trial</option><option value="active">Active</option><option value="cancelled">Cancelled</option></Select>
            <Input label="Period ends" name="periodEnd" type="date" required defaultValue={editing.periodEnd.slice(0, 10)} />
            <button className="btn" disabled={save.isPending}>Save</button>
          </form>
        </Modal>
      )}
    </Page>
  );
}

interface Plan { _id: string; key: string; name: string; tagline: string; priceMonthly: number; limits: { products: number; staff: number; tables: number }; features: string[]; active: boolean }

export function AdminPlans() {
  const query = useApi<{ plans: Plan[] }>(['admin-plans'], '/admin/plans');
  const [editing, setEditing] = useState<Plan | 'new' | null>(null);
  const plan = editing && editing !== 'new' ? editing : undefined;
  const save = useAction((body: object) => api(plan ? `/admin/plans/${plan._id}` : '/admin/plans', { method: plan ? 'PATCH' : 'POST', body }), { success: 'Plan saved', refresh: ['admin-plans', 'plans'], onSuccess: () => setEditing(null) });
  const submit = (e: FormEvent<HTMLFormElement>) => {
    const v = formValues(e);
    save.mutate({
      ...(plan ? {} : { key: v.key }), name: v.name, tagline: v.tagline, priceMonthly: toPaise(v.price!), active: v.active === 'on',
      limits: { products: Number(v.products), staff: Number(v.staff), tables: Number(v.tables) },
      features: v.features!.split('\n').map((s) => s.trim()).filter(Boolean),
    });
  };
  return (
    <Page title="Pricing plans" description="Shown on the public pricing page." actions={<button className="btn" onClick={() => setEditing('new')}><Plus size={16} aria-hidden /> Add plan</button>}>
      <Load query={query}>
        {(d) => (
          <div className="cards">{d.plans.map((p) => (
            <article key={p._id} className="card-item"><div>
              <h3>{p.name}</h3><strong>{inr(p.priceMonthly)} / month</strong>
              <span className="small muted">{p.limits.products} products · {p.limits.staff} staff · {p.limits.tables} tables</span>
              <span className={`badge ${p.active ? 'good' : 'bad'}`}>{p.active ? 'Listed' : 'Hidden'}</span>
              <button className="btn ghost sm" onClick={() => setEditing(p)}>Edit</button>
            </div></article>
          ))}</div>
        )}
      </Load>
      {editing && (
        <Modal title={plan ? plan.name : 'New plan'} onClose={() => setEditing(null)}>
          <form className="form-grid" onSubmit={submit}>
            {!plan && <Input label="Key" name="key" required pattern="[A-Za-z0-9_]{2,20}" className="full" />}
            <Input label="Name" name="name" required defaultValue={plan?.name} />
            <Input label="Price per month (₹)" name="price" type="number" min="0" step="0.01" required defaultValue={plan ? plan.priceMonthly / 100 : ''} />
            <Input label="Tagline" name="tagline" defaultValue={plan?.tagline} className="full" />
            <Input label="Product limit" name="products" type="number" min="1" required defaultValue={plan?.limits.products ?? 100} />
            <Input label="Staff limit" name="staff" type="number" min="0" required defaultValue={plan?.limits.staff ?? 2} />
            <Input label="Table limit" name="tables" type="number" min="0" required defaultValue={plan?.limits.tables ?? 10} />
            <Check label="Listed for sale" name="active" defaultChecked={plan?.active ?? true} />
            <Textarea label="Features (one per line)" name="features" defaultValue={plan?.features.join('\n')} className="full" />
            <div className="full"><button className="btn" disabled={save.isPending}>Save plan</button></div>
          </form>
        </Modal>
      )}
    </Page>
  );
}

export function AdminAudit() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const query = useApi<{ logs: { id: string; action: string; target: string; at: string; ip: string; actor: string; cafe: string }[]; total: number; pages: number }>(['admin-audit'], `/admin/audit-logs?page=${page}&action=${encodeURIComponent(action)}`);
  return (
    <Page title="Audit logs" actions={<Input label="Filter by action" type="search" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} />}>
      <div className="panel">
        <Load query={query}>
          {(d) => !d.logs.length ? <Empty title="No entries" /> : (
            <>
              <div className="table-wrap"><table className="data">
                <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Cafe</th><th>Target</th><th>IP</th></tr></thead>
                <tbody>{d.logs.map((l) => <tr key={l.id}><td>{when(l.at)}</td><td>{l.actor}</td><td>{l.action}</td><td>{l.cafe}</td><td>{l.target}</td><td className="muted">{l.ip}</td></tr>)}</tbody>
              </table></div>
              <div className="pager"><span>Page {page} of {d.pages}</span>
                <button className="btn ghost sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                <button className="btn ghost sm" disabled={page >= d.pages} onClick={() => setPage(page + 1)}>Next</button></div>
            </>
          )}
        </Load>
      </div>
    </Page>
  );
}

interface PlatformSettings { supportEmail: string; supportPhone: string; trialDays: number; graceDays: number; registrationOpen: boolean }

export function AdminSettings() {
  const query = useApi<{ settings: PlatformSettings }>(['admin-settings'], '/admin/settings');
  const messages = useApi<{ messages: { _id: string; name: string; email: string; phone: string; cafeName: string; message: string; handled: boolean; createdAt: string }[] }>(['admin-messages'], '/admin/messages');
  const save = useAction((body: object) => api('/admin/settings', { method: 'PATCH', body }), { success: 'Settings saved', refresh: ['admin-settings', 'plans'] });
  const handle = useAction(({ id, handled }: { id: string; handled: boolean }) => api(`/admin/messages/${id}`, { method: 'PATCH', body: { handled } }), { refresh: ['admin-messages', 'admin-stats'] });
  return (
    <Page title="Settings">
      <div className="cols-2">
        <section className="panel">
          <h2>Platform</h2>
          <Load query={query}>
            {({ settings: s }) => (
              <form className="form-grid" onSubmit={(e) => { const v = formValues(e); save.mutate({ supportEmail: v.supportEmail, supportPhone: v.supportPhone, trialDays: Number(v.trialDays), graceDays: Number(v.graceDays), registrationOpen: v.open === 'on' }); }}>
                <Input label="Support email" name="supportEmail" type="email" defaultValue={s.supportEmail} />
                <Input label="Support phone" name="supportPhone" defaultValue={s.supportPhone} />
                <Input label="Trial length (days)" name="trialDays" type="number" min="0" max="90" required defaultValue={s.trialDays} />
                <Input label="Grace period (days)" name="graceDays" type="number" min="0" max="30" required defaultValue={s.graceDays} />
                <div className="full"><Check label="Accept new cafe registrations" name="open" defaultChecked={s.registrationOpen} /></div>
                <div className="full"><button className="btn" disabled={save.isPending}>Save settings</button></div>
              </form>
            )}
          </Load>
        </section>
        <section className="panel">
          <h2>Contact messages</h2>
          <Load query={messages}>
            {(d) => !d.messages.length ? <Empty title="No messages" /> : (
              <div className="stack" style={{ maxHeight: 460, overflow: 'auto' }}>
                {d.messages.map((m) => (
                  <article key={m._id} style={{ opacity: m.handled ? 0.55 : 1, borderBottom: '1px solid var(--line)' }}>
                    <strong>{m.name}</strong> <span className="muted small">{m.cafeName} · {m.email} {m.phone} · {when(m.createdAt)}</span>
                    <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{m.message}</p>
                    <button className="btn ghost sm" style={{ marginBottom: 12 }} onClick={() => handle.mutate({ id: m._id, handled: !m.handled })}>{m.handled ? 'Reopen' : 'Mark handled'}</button>
                  </article>
                ))}
              </div>
            )}
          </Load>
        </section>
      </div>
    </Page>
  );
}
