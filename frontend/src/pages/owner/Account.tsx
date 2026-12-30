import { Check as Tick, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api } from '../../api/client';
import { Check, Empty, formValues, ImageUpload, Input, Load, Modal, Select, Textarea, useAction, useApi, useToast } from '../../components/ui';
import { Page } from '../../layouts/Shell';
import { day, inr, label, when } from '../../utils/format';

const PERMISSIONS: [string, string][] = [
  ['pos', 'Waiter / cashier: take orders and payment'], ['kitchen', 'Chef: kitchen display'], ['orders.view', 'View order history'], ['redeem', 'Verify reward redemptions'],
  ['discounts', 'Apply discounts'], ['orders.cancel', 'Cancel unpaid orders'], ['orders.refund', 'Refund paid orders'],
  ['tables.transfer', 'Move orders between tables'], ['products.manage', 'Edit menu and stock'], ['customers.view', 'View customers'], ['reports.view', 'View reports'],
];

interface Member { _id: string; userId: string; name: string; email: string; status: string; permissions: string[]; lastLoginAt?: string }
type Invite = { inviteLink: string; emailed: boolean };

export function Staff() {
  const staff = useApi<{ staff: Member[] }>(['staff'], '/cafe/staff');
  const [editing, setEditing] = useState<Member | 'new' | null>(null);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [activityFor, setActivityFor] = useState('');
  const activity = useApi<{ activity: { id: string; action: string; target: string; at: string; actor: string }[] }>(['activity'], `/cafe/activity${activityFor ? `?userId=${activityFor}` : ''}`);
  const member = editing && editing !== 'new' ? editing : undefined;
  const toast = useToast();
  const save = useAction(async (body: Record<string, unknown>) => api<Invite>(member ? `/cafe/staff/${member._id}` : '/cafe/staff', { method: member ? 'PATCH' : 'POST', body }), {
    refresh: ['staff', 'activity'], onSuccess: (d) => { setEditing(null); if (d.inviteLink) setInvite(d); else toast('Staff updated'); },
  });
  const resend = useAction((id: string) => api<Invite>(`/cafe/staff/${id}/invite`, { method: 'POST' }), { onSuccess: (d) => { setEditing(null); setInvite(d); } });
  const submit = (e: FormEvent<HTMLFormElement>) => {
    const permissions = new FormData(e.currentTarget).getAll('permissions');
    const v = formValues(e);
    save.mutate(member ? { permissions } : { name: v.name, email: v.email, permissions });
  };
  return (
    <Page title="Staff" description="Invite your team and choose what each person can do." actions={<button className="btn" onClick={() => setEditing('new')}><Plus size={16} aria-hidden /> Invite staff</button>}>
      <div className="panel" style={{ marginBottom: 16 }}>
        <Load query={staff}>
          {(d) => !d.staff.length ? <Empty title="No staff yet" /> : (
            <div className="table-wrap"><table className="data">
              <thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Last sign-in</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{d.staff.map((m) => (
                <tr key={m._id}><td><strong>{m.name}</strong></td><td>{m.email}</td>
                  <td><span className={`badge ${m.status === 'active' ? 'good' : m.status === 'inactive' ? 'bad' : ''}`}>{m.status}</span></td><td>{when(m.lastLoginAt)}</td>
                  <td className="num"><button className="btn ghost sm" onClick={() => setActivityFor(m.userId)}>Activity</button>{' '}<button className="btn ghost sm" onClick={() => setEditing(m)}>Manage</button></td></tr>
              ))}</tbody>
            </table></div>
          )}
        </Load>
      </div>
      <section className="panel">
        <div className="row between"><h2>Activity</h2>{activityFor && <button className="btn ghost sm" onClick={() => setActivityFor('')}>Show everyone</button>}</div>
        <Load query={activity}>
          {(d) => !d.activity.length ? <Empty title="No activity yet" /> : (
            <div className="table-wrap" style={{ maxHeight: 360 }}><table className="data"><tbody>
              {d.activity.map((a) => <tr key={a.id}><td>{when(a.at)}</td><td>{a.actor}</td><td>{label(a.action)}</td><td className="muted">{a.target.length === 24 ? '' : a.target}</td></tr>)}
            </tbody></table></div>
          )}
        </Load>
      </section>
      {editing && (
        <Modal title={member ? member.name : 'Invite staff'} onClose={() => setEditing(null)}>
          <form className="stack" onSubmit={submit}>
            {!member && <><Input label="Name" name="name" required maxLength={80} /><Input label="Email" name="email" type="email" required /></>}
            <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 8 }}>
              <legend className="legend">Permissions</legend>
              {PERMISSIONS.map(([key, text]) => <Check key={key} label={text} name="permissions" value={key} defaultChecked={member ? member.permissions.includes(key) : ['pos', 'orders.view', 'redeem'].includes(key)} />)}
            </fieldset>
            <div className="row between">
              <button className="btn" disabled={save.isPending}>{member ? 'Save permissions' : 'Send invitation'}</button>
              {member && <button type="button" className="btn ghost" onClick={() => save.mutate({ active: member.status === 'inactive' })}>{member.status === 'inactive' ? 'Reactivate' : 'Deactivate'}</button>}
              {member?.status === 'invited' && <button type="button" className="btn ghost" onClick={() => resend.mutate(member._id)}>New invite link</button>}
            </div>
          </form>
        </Modal>
      )}
      {invite && <InviteModal invite={invite} onClose={() => setInvite(null)} />}
    </Page>
  );
}

export function InviteModal({ invite, onClose }: { invite: Invite; onClose: () => void }) {
  const toast = useToast();
  return (
    <Modal title="Invitation ready" onClose={onClose}>
      <div className="stack">
        <p>{invite.emailed ? 'The invitation was sent to email delivery. You can also share this link directly.' : 'Email delivery is not configured, so share this link yourself. It works once, for 7 days.'}</p>
        <input className="input" readOnly value={invite.inviteLink} aria-label="Invitation link" onFocus={(e) => e.target.select()} />
        <button className="btn" onClick={() => navigator.clipboard.writeText(invite.inviteLink).then(() => toast('Link copied'), () => toast('Select and copy the link', true))}>Copy link</button>
      </div>
    </Modal>
  );
}

interface CafeProfile {
  name: string; phone: string; address: string; city: string; gstin: string; logoUrl: string; coverUrl: string; about: string; hours: string;
  settings: { pricesIncludeTax: boolean; receiptWidth: number; receiptFooter: string; defaultTaxBps: number };
}

export function Settings() {
  const query = useApi<{ cafe: CafeProfile }>(['profile'], '/cafe/profile');
  return (
    <Page title="Settings" description="Cafe details, tax and receipts.">
      <div className="panel" style={{ maxWidth: 820 }}><Load query={query}>{(d) => <SettingsForm cafe={d.cafe} />}</Load></div>
    </Page>
  );
}

function SettingsForm({ cafe }: { cafe: CafeProfile }) {
  const [logoUrl, setLogo] = useState(cafe.logoUrl);
  const [coverUrl, setCover] = useState(cafe.coverUrl);
  const save = useAction((body: object) => api('/cafe/profile', { method: 'PATCH', body }), { success: 'Settings saved', refresh: ['profile', 'me'] });
  return (
    <form className="form-grid" onSubmit={(e) => {
      const v = formValues(e);
      save.mutate({
        name: v.name, phone: v.phone, address: v.address, city: v.city, gstin: v.gstin, about: v.about, hours: v.hours, logoUrl, coverUrl,
        settings: { pricesIncludeTax: v.inclusive === 'on', receiptWidth: Number(v.width), receiptFooter: v.footer, defaultTaxBps: Math.round(Number(v.tax) * 100) },
      });
    }}>
      <Input label="Cafe name" name="name" required maxLength={80} defaultValue={cafe.name} />
      <Input label="Mobile" name="phone" type="tel" defaultValue={cafe.phone} />
      <Input label="Address" name="address" maxLength={250} defaultValue={cafe.address} className="full" />
      <Input label="City" name="city" required defaultValue={cafe.city} />
      <Input label="GSTIN" name="gstin" maxLength={15} defaultValue={cafe.gstin} />
      <Input label="Opening hours" name="hours" maxLength={120} defaultValue={cafe.hours} className="full" />
      <Textarea label="About your cafe" name="about" maxLength={600} defaultValue={cafe.about} className="full" />
      <ImageUpload label="Logo" value={logoUrl} onChange={setLogo} />
      <ImageUpload label="Cover photo (loyalty page)" value={coverUrl} onChange={setCover} />
      <Input label="Default GST % for new products" name="tax" type="number" min="0" max="40" step="0.01" defaultValue={cafe.settings.defaultTaxBps / 100} />
      <Select label="Receipt paper" name="width" defaultValue={cafe.settings.receiptWidth}><option value="58">58 mm</option><option value="80">80 mm</option></Select>
      <Input label="Receipt footer" name="footer" maxLength={160} defaultValue={cafe.settings.receiptFooter} className="full" />
      <div className="full"><Check label="Menu prices already include GST" name="inclusive" defaultChecked={cafe.settings.pricesIncludeTax} /></div>
      <div className="full"><button className="btn" disabled={save.isPending}>Save settings</button></div>
    </form>
  );
}

interface Plan { key: string; name: string; tagline: string; priceMonthly: number; limits: Record<'products' | 'staff' | 'tables', number>; features: string[] }
interface Sub {
  subscription: { periodEnd: string; cancelRequested: boolean } | null; plan: Plan | null; state: string; usage: Record<'products' | 'staff' | 'tables', number>; plans: Plan[];
  invoices: { _id: string; planKey: string; amount: number; status: string; createdAt: string; paidAt?: string }[]; onlinePayments: boolean;
}
interface Checkout { keyId: string; orderId: string; amount: number; name: string; description: string }

const loadRazorpay = () => new Promise<void>((resolve, reject) => {
  if ((window as any).Razorpay) return resolve();
  const script = Object.assign(document.createElement('script'), { src: 'https://checkout.razorpay.com/v1/checkout.js', onload: () => resolve(), onerror: () => reject(new Error('Could not load the payment window')) });
  document.body.appendChild(script);
});

export function Subscription() {
  const query = useApi<Sub>(['subscription'], '/cafe/subscription');
  const toast = useToast();
  const refresh = ['subscription', 'notifications'];
  const verify = useAction((body: object) => api('/cafe/subscription/verify', { method: 'POST', body }), { success: 'Payment verified', refresh });
  const checkout = useAction((planKey: string) => api<{ checkout: Checkout | null }>('/cafe/subscription/checkout', { method: 'POST', body: { planKey } }), {
    refresh,
    onSuccess: async ({ checkout: c }) => {
      if (!c) return toast('Invoice created. It stays pending until payment is received and recorded.');
      try {
        await loadRazorpay();
        new (window as any).Razorpay({ key: c.keyId, order_id: c.orderId, amount: c.amount, currency: 'INR', name: c.name, description: c.description, handler: (r: object) => verify.mutate(r) }).open();
      } catch (e) {
        toast((e as Error).message, true);
      }
    },
  });
  const cancel = useAction((body: { cancel: boolean; reason: string }) => api('/cafe/subscription/cancel', { method: 'POST', body }), { success: 'Request saved', refresh });
  return (
    <Page title="Subscription" description="Your plan, limits and billing history.">
      <Load query={query}>
        {(d) => (
          <div className="stack">
            <section className="panel">
              <div className="row between">
                <div><h2>{d.plan?.name ?? 'No'} plan</h2><p className="muted">Current period ends {day(d.subscription?.periodEnd)}</p></div>
                <span className={`badge ${['active', 'trial'].includes(d.state) ? 'good' : 'bad'}`}>{label(d.state)}</span>
              </div>
              <div className="row">{(['products', 'staff', 'tables'] as const).map((k) => <span key={k} className="badge">{d.usage[k]} of {d.plan?.limits[k] ?? 0} {k}</span>)}</div>
              <div style={{ marginTop: 16 }}>
                {d.subscription?.cancelRequested ? (
                  <p>Cancellation requested. Your plan runs until the period ends. <button className="btn ghost sm" onClick={() => cancel.mutate({ cancel: false, reason: '' })}>Keep my subscription</button></p>
                ) : (
                  <button className="btn ghost sm" onClick={() => { const reason = window.prompt('Why are you cancelling? (optional)'); if (reason !== null) cancel.mutate({ cancel: true, reason: reason.slice(0, 300) }); }}>Request cancellation</button>
                )}
              </div>
            </section>
            <div className="cards">
              {d.plans.map((p) => (
                <article key={p.key} className="card-item"><div>
                  <h3>{p.name}</h3><p className="muted small">{p.tagline}</p><strong>{inr(p.priceMonthly)} / month</strong>
                  <ul className="small" style={{ paddingLeft: 0, listStyle: 'none', flex: 1 }}>
                    {[`${p.limits.products} products`, `${p.limits.staff} staff`, `${p.limits.tables} tables`].map((f) => <li key={f}><Tick size={13} aria-hidden /> {f}</li>)}
                  </ul>
                  <button className="btn" disabled={checkout.isPending} onClick={() => checkout.mutate(p.key)}>{p.key === d.plan?.key ? 'Renew 30 days' : 'Choose plan'}</button>
                </div></article>
              ))}
            </div>
            <section className="panel">
              <h2>Billing history</h2>
              {!d.onlinePayments && <p className="small muted">Online payment is not enabled. Pay LoyalBrew directly and your administrator will record it against the pending invoice.</p>}
              {!d.invoices.length ? <Empty title="No invoices yet" /> : (
                <div className="table-wrap"><table className="data">
                  <thead><tr><th>Created</th><th>Plan</th><th>Status</th><th>Paid on</th><th className="num">Amount</th></tr></thead>
                  <tbody>{d.invoices.map((i) => <tr key={i._id}><td>{day(i.createdAt)}</td><td>{i.planKey}</td><td><span className={`badge ${i.status === 'paid' ? 'good' : ''}`}>{i.status}</span></td><td>{day(i.paidAt)}</td><td className="num">{inr(i.amount)}</td></tr>)}</tbody>
                </table></div>
              )}
            </section>
          </div>
        )}
      </Load>
    </Page>
  );
}
