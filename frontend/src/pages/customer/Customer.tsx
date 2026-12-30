import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { Gift, History as HistoryIcon, Home, Receipt, User as UserIcon } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import { Check, Empty, Failed, formValues, Input, Load, Skeleton, useAction, useApi } from '../../components/ui';
import { useMe, useSession, type User } from '../../context/session';
import '../../styles/customer.css';
import { day, label, when } from '../../utils/format';
import { Celebrate, StampCard } from './parts';

interface CafeInfo { name: string; slug: string; logoUrl: string; coverUrl: string; about: string; address: string; city: string; phone: string; hours: string }
interface Reward { id: string; title: string; description: string; imageUrl: string; requiredStamps: number; endsAt: string | null; codeExpiresAt: string | null; available: boolean; exhausted: boolean; remaining: number }
interface Txn { _id: string; type: string; delta: number; note: string; createdAt: string }
interface HomeData {
  cafe: CafeInfo; balance: number; visits: number; rewards: Reward[]; nextReward: Reward | null; activity: Txn[];
  program: { active: boolean; cardSize: number; welcome: string; stampsPerBill: number; minBill: number; otpHours: number };
}
type Ctx = { user: User; slug: string };
const useCtx = () => useOutletContext<Ctx>();
const useHome = (slug: string) => useApi<HomeData>(['loyalty', slug], `/loyalty/${slug}`);
const isBad = (e: Error | null) => e?.message === 'Cafe not found' || e?.message.includes('not available');

function Banner({ cafe, subtitle }: { cafe: CafeInfo; subtitle?: string }) {
  return (
    <>
      <div className="cx-cover"><img src={cafe.coverUrl || '/images/hero.jpg'} alt="" /></div>
      <header className="cx-wrap cx-head">
        {cafe.logoUrl ? <img className="cx-logo" src={cafe.logoUrl} alt="" /> : <div className="cx-logo" aria-hidden>{cafe.name[0]}</div>}
        <div><h1>{cafe.name}</h1>{subtitle && <span className="muted small">{subtitle}</span>}</div>
      </header>
    </>
  );
}

/** Records the stand visit once; it never grants anything. */
function useScan(slug: string) {
  const [params] = useSearchParams();
  const code = params.get('s');
  useEffect(() => {
    if (!code || sessionStorage.getItem(`scan.${slug}.${code}`)) return;
    sessionStorage.setItem(`scan.${slug}.${code}`, '1');
    void api(`/public/cafes/${slug}/scan`, { method: 'POST', body: { code } }).catch(() => {});
  }, [slug, code]);
}

export function CustomerLayout() {
  const { cafeSlug = '' } = useParams();
  const me = useMe('customer');
  const location = useLocation();
  useScan(cafeSlug);
  const base = `/loyalty/${cafeSlug}`;
  if (me.isPending) return <div className="cx"><div className="cx-wrap" style={{ paddingTop: 48 }}><Skeleton /></div></div>;
  if (me.error) return <div className="cx"><Failed error={me.error} retry={() => void me.refetch()} /></div>;
  if (!me.data) return <Navigate to={`${base}/login`} state={{ from: location.pathname + location.search }} replace />;
  return (
    <div className="cx">
      <motion.main key={location.pathname} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
        <Outlet context={{ user: me.data, slug: cafeSlug } satisfies Ctx} />
      </motion.main>
      <nav className="tabs" aria-label="Loyalty">
        <NavLink to={base} end><Home size={20} aria-hidden />Card</NavLink>
        <NavLink to={`${base}/verify-bill`}><Receipt size={20} aria-hidden />Add stamp</NavLink>
        <NavLink to={`${base}/rewards`}><Gift size={20} aria-hidden />Rewards</NavLink>
        <NavLink to={`${base}/history`}><HistoryIcon size={20} aria-hidden />History</NavLink>
        <NavLink to={`${base}/profile`}><UserIcon size={20} aria-hidden />Profile</NavLink>
      </nav>
    </div>
  );
}

export function CustomerLogin() {
  const { cafeSlug } = useParams();
  const me = useMe('customer');
  const session = useSession();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  useScan(cafeSlug ?? '');
  const cafe = useApi<{ cafe: CafeInfo; welcome: string }>(['public', cafeSlug], `/public/cafes/${cafeSlug}`, { enabled: Boolean(cafeSlug) });
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState(false);
  const [wait, setWait] = useState(0);
  useEffect(() => { if (wait > 0) { const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); } }, [wait]);
  const home = cafeSlug ? `/loyalty/${cafeSlug}` : '/my-cafes';
  const request = useAction(() => api('/auth/otp/request', { method: 'POST', body: { phone } }), { success: 'Code sent by SMS', onSuccess: () => { setSent(true); setWait(30); } });
  const verify = useAction((v: Record<string, string>) => api<{ user: User }>('/auth/otp/verify', { method: 'POST', body: { phone, code: v.code, name: v.name || undefined } }), {
    onSuccess: ({ user }) => { session.signedIn(user); navigate(from ?? home, { replace: true }); },
  });
  if (me.data && !verify.isSuccess) return <Navigate to={from ?? home} replace />;
  if (cafe.error) return <div className="cx"><Failed error={cafe.error} /></div>;
  return (
    <div className="cx">
      {cafe.data ? <Banner cafe={cafe.data.cafe} subtitle={cafe.data.welcome} /> : <div className="cx-wrap" style={{ paddingTop: 48 }}><h1>Your coffee memberships</h1></div>}
      <div className="cx-wrap">
        <section className="cx-card">
          <span className="eyebrow">Join or sign in</span>
          {!sent ? (
            <form className="stack" onSubmit={(e) => { e.preventDefault(); request.mutate(); }}>
              <h2>Enter your mobile number</h2>
              <Input label="Mobile number" type="tel" inputMode="numeric" autoComplete="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10 digits" />
              <button className="btn gold lg block" disabled={request.isPending}>{request.isPending ? 'Sending…' : 'Send code'}</button>
              <p className="muted small">We use your number to keep your stamps. Your cafe can see your name and number.</p>
            </form>
          ) : (
            <form className="stack" onSubmit={(e) => verify.mutate(formValues(e))}>
              <h2>Enter the 6-digit code</h2>
              <p className="muted small">Sent to {phone}</p>
              <Input label="Login code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required className="code-boxes-field" autoFocus />
              <Input label="Your name (first time only)" name="name" maxLength={80} autoComplete="name" />
              <button className="btn gold lg block" disabled={verify.isPending}>Verify and continue</button>
              <div className="row between">
                <button type="button" className="btn ghost sm" onClick={() => setSent(false)}>Change number</button>
                <button type="button" className="btn ghost sm" disabled={wait > 0 || request.isPending} onClick={() => request.mutate()}>{wait > 0 ? `Resend in ${wait}s` : 'Resend code'}</button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}

const RewardRow = ({ r, slug, balance }: { r: Reward; slug: string; balance: number }) => (
  <li>
    <Link to={`/loyalty/${slug}/rewards/${r.id}`} className={`cx-row ${r.available ? 'unlocked' : ''}`}>
      {r.imageUrl && <img src={r.imageUrl} alt="" />}
      <div className="grow">
        <strong>{r.title}</strong>
        <div className="small muted">{r.available ? 'Ready to redeem' : r.exhausted ? 'Already used' : `${r.remaining} more stamp${r.remaining === 1 ? '' : 's'}`}</div>
        <div className="progress"><i style={{ width: `${Math.min(100, (balance / r.requiredStamps) * 100)}%` }} /></div>
      </div>
    </Link>
  </li>
);

const Activity = ({ items }: { items: Txn[] }) => (
  <ul className="cx-list">
    {items.map((a) => (
      <li key={a._id} className="cx-row">
        <div className="grow"><strong>{a.type === 'earn' ? 'Stamp collected' : a.type === 'redeem' ? 'Reward redeemed' : 'Stamp reversed'}</strong><div className="small muted">{a.note} · {when(a.createdAt)}</div></div>
        <strong style={{ color: a.delta > 0 ? 'var(--gold)' : 'inherit' }}>{a.delta > 0 ? `+${a.delta}` : a.delta}</strong>
      </li>
    ))}
  </ul>
);

export function CustomerHome() {
  const { user, slug } = useCtx();
  const query = useHome(slug);
  const location = useLocation();
  const fresh = (location.state as { fresh?: number } | null)?.fresh ?? 0;
  if (isBad(query.error)) return <Failed error={query.error!} />;
  return (
    <Load query={query}>
      {(d) => {
        const { cardSize, stampsPerBill, welcome } = d.program;
        const visits = d.nextReward ? Math.ceil(d.nextReward.remaining / stampsPerBill) : 0;
        const ready = d.rewards.filter((r) => r.available);
        return (
          <>
            <Banner cafe={d.cafe} subtitle={welcome} />
            <div className="cx-wrap">
              <p>Hello{user.name ? `, ${user.name}` : ''}.</p>
              <section className="cx-card">
                <span className="eyebrow">Your stamp card</span>
                <StampCard balance={d.balance} size={cardSize} fresh={fresh} />
                <p style={{ margin: '16px 0 0' }}><strong>{Math.min(d.balance, cardSize)} of {cardSize} stamps collected.</strong>{d.balance > cardSize && ` You have ${d.balance} saved in total.`}</p>
                {d.nextReward && <p className="muted" style={{ margin: 0 }}>Only {visits} more visit{visits === 1 ? '' : 's'} to unlock your reward!</p>}
                {!d.program.active && <p className="muted small">Stamp collection is paused for now.</p>}
                <Link to={`/loyalty/${slug}/verify-bill`} className="btn gold block" style={{ marginTop: 16 }}>Add a stamp from your bill</Link>
              </section>
              {ready.length > 0 && <><h2>Available rewards</h2><ul className="cx-list">{ready.map((r) => <RewardRow key={r.id} r={r} slug={slug} balance={d.balance} />)}</ul></>}
              {d.nextReward && <><h2>Next reward</h2><ul className="cx-list"><RewardRow r={d.nextReward} slug={slug} balance={d.balance} /></ul></>}
              <h2>Recent activity</h2>
              {d.activity.length ? <Activity items={d.activity} /> : <p className="muted">No stamps yet. Your first paid bill starts your card.</p>}
              <p className="row between small"><Link to={`/loyalty/${slug}/cafe`}>About this cafe</Link><Link to="/my-cafes">My cafes</Link></p>
            </div>
          </>
        );
      }}
    </Load>
  );
}

export function VerifyBill() {
  const { slug } = useCtx();
  const [params] = useSearchParams();
  const [billNo, setBill] = useState(params.get('bill')?.replace(/\D/g, '') ?? '');
  const [code, setCode] = useState('');
  const [result, setResult] = useState<{ added: number; balance: number; unlocked: { id: string; title: string }[] } | null>(null);
  const navigate = useNavigate();
  const client = useQueryClient();
  const home = useHome(slug);
  const claim = useAction(() => api<NonNullable<typeof result>>(`/loyalty/${slug}/claim`, { method: 'POST', body: { billNo, code } }), {
    onSuccess: (d) => { setResult(d); void client.invalidateQueries({ queryKey: ['loyalty'] }); },
  });
  const done = () => navigate(`/loyalty/${slug}`, { state: { fresh: result?.added ?? 0 } });
  return (
    <div className="cx-wrap" style={{ paddingTop: 32 }}>
      <span className="eyebrow">Add a stamp</span>
      <h1>Enter your bill details</h1>
      <p className="muted">Both are printed on your receipt{home.data ? `. Codes expire after ${home.data.program.otpHours} hours.` : '.'}</p>
      {result && !result.unlocked.length ? (
        <motion.section className="cx-card" initial={{ scale: 0.94, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} role="status">
          <h2>Stamp collected</h2>
          <StampCard balance={result.balance} size={home.data?.program.cardSize ?? 10} fresh={result.added} />
          <button className="btn gold block" style={{ marginTop: 16 }} onClick={done}>See my card</button>
        </motion.section>
      ) : (
        <form className="cx-card stack" onSubmit={(e) => { e.preventDefault(); claim.mutate(); }}>
          <Input label="Bill number" inputMode="numeric" required value={billNo} onChange={(e) => setBill(e.target.value.replace(/\D/g, '').slice(0, 9))} />
          <div className="field">
            <label htmlFor="code">6-digit bill code</label>
            <input id="code" className="input code-boxes" inputMode="numeric" autoComplete="off" required maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </div>
          {claim.error && <p className="error-text" role="alert" style={{ color: '#ffb4a4' }}>{claim.error.message}</p>}
          <button className="btn gold lg block" disabled={claim.isPending || code.length !== 6 || !billNo}>{claim.isPending ? 'Checking…' : 'Collect stamp'}</button>
        </form>
      )}
      <AnimatePresence>
        {result && result.unlocked.length > 0 && <Celebrate title="Reward unlocked" text={result.unlocked.map((r) => r.title).join(' and ')} onClose={done} />}
      </AnimatePresence>
    </div>
  );
}

export function CustomerRewards() {
  const { slug } = useCtx();
  const query = useHome(slug);
  return (
    <div className="cx-wrap" style={{ paddingTop: 32 }}>
      <h1>Rewards</h1>
      <Load query={query}>
        {(d) => (
          <>
            <p className="muted">You have {d.balance} stamps at {d.cafe.name}.</p>
            {!d.rewards.length ? <Empty title="No rewards yet" /> : <ul className="cx-list">{d.rewards.map((r) => <RewardRow key={r.id} r={r} slug={slug} balance={d.balance} />)}</ul>}
          </>
        )}
      </Load>
    </div>
  );
}

export function RewardDetail() {
  const { slug } = useCtx();
  const { rewardId } = useParams();
  const query = useHome(slug);
  const client = useQueryClient();
  const [ticket, setTicket] = useState<{ id: string; token: string; expiresAt: string } | null>(null);
  const [qr, setQr] = useState('');
  const create = useAction(() => api<NonNullable<typeof ticket>>(`/loyalty/${slug}/rewards/${rewardId}/token`, { method: 'POST' }), {
    onSuccess: (t) => { setTicket(t); void QRCode.toDataURL(t.token, { width: 400, margin: 1 }).then(setQr); },
  });
  const status = useApi<{ status: string }>(['redemption', ticket?.id], `/loyalty/${slug}/redemptions/${ticket?.id}`, { enabled: Boolean(ticket), refetchInterval: 3000 });
  const state = ticket ? status.data?.status : undefined;
  // A code that is still valid appears straight away.
  const saved = query.data?.rewards.find((x) => x.id === rewardId)?.codeExpiresAt;
  useEffect(() => { if (saved && !ticket && query.data?.rewards.find((x) => x.id === rewardId)?.available) create.mutate(); }, [saved]);
  const close = () => { setTicket(null); void client.invalidateQueries({ queryKey: ['loyalty'] }); };
  return (
    <div className="cx-wrap" style={{ paddingTop: 24 }}>
      <Load query={query}>
        {(d) => {
          const r = d.rewards.find((x) => x.id === rewardId);
          if (!r) return <Empty title="This reward is no longer offered"><Link className="btn gold" to={`/loyalty/${slug}/rewards`}>All rewards</Link></Empty>;
          return (
            <>
              {r.imageUrl && <img src={r.imageUrl} alt="" style={{ width: '100%', height: 220, objectFit: 'cover', borderRadius: 10, marginBottom: 16 }} />}
              <h1>{r.title}</h1>
              <p className="muted">{r.description}</p>
              <p className="small">{r.requiredStamps} stamp{r.requiredStamps === 1 ? '' : 's'}{r.endsAt ? ` · offer ends ${day(r.endsAt)}` : ''}</p>
              {ticket && state !== 'redeemed' && state !== 'expired' ? (
                <section className="cx-card" style={{ textAlign: 'center' }}>
                  <p>Show this to the staff</p>
                  {qr && <img className="qr-box" src={qr} alt="Redemption QR code" />}
                  <div className="token">{ticket.token}</div>
                  <p className="muted small">Use it any time until {day(ticket.expiresAt)}. Works once.</p>
                </section>
              ) : r.available ? (
                <>
                  {state === 'expired' && <p role="status">That code expired. Generate a new one.</p>}
                  <button className="btn gold lg block" disabled={create.isPending} onClick={() => create.mutate()}>Redeem at the counter</button>
                </>
              ) : (
                <section className="cx-card"><StampCard balance={d.balance} size={Math.min(r.requiredStamps, 30)} /><p style={{ marginTop: 16 }}>{r.exhausted ? 'You have already used this reward.' : `${r.remaining} more stamp${r.remaining === 1 ? '' : 's'} to go.`}</p></section>
              )}
              <AnimatePresence>{state === 'redeemed' && <Celebrate title="Enjoy your reward" text={`${r.title} has been redeemed.`} onClose={close} />}</AnimatePresence>
            </>
          );
        }}
      </Load>
    </div>
  );
}

export function CustomerHistory() {
  const { slug } = useCtx();
  const query = useApi<{ history: Txn[] }>(['loyalty', slug, 'history'], `/loyalty/${slug}/history`);
  return (
    <div className="cx-wrap" style={{ paddingTop: 32 }}>
      <h1>History</h1>
      <p className="muted">Stamps and rewards at this cafe only.</p>
      <Load query={query}>{(d) => d.history.length ? <Activity items={d.history} /> : <Empty title="Nothing here yet" />}</Load>
    </div>
  );
}

export function CustomerProfile() {
  const { user, slug } = useCtx();
  const session = useSession();
  const navigate = useNavigate();
  const client = useQueryClient();
  const save = useAction((body: object) => api('/loyalty/profile', { method: 'PATCH', body }), { success: 'Profile saved', onSuccess: () => void client.invalidateQueries({ queryKey: ['me', 'customer'] }) });
  return (
    <div className="cx-wrap" style={{ paddingTop: 32 }}>
      <h1>Profile and account</h1>
      <form className="cx-card stack" onSubmit={(e) => { const v = formValues(e); save.mutate({ name: v.name, marketingOptIn: v.optin === 'on' }); }}>
        <Input label="Name" name="name" required maxLength={80} defaultValue={user.name} />
        <Input label="Mobile number" value={user.phone} readOnly hint="This is your sign-in number" />
        <Check label="Cafes may send me offers" name="optin" defaultChecked={user.marketingOptIn} />
        <button className="btn gold" disabled={save.isPending}>Save</button>
      </form>
      <div className="stack">
        <Link to="/my-cafes" className="btn ghost">My cafes</Link>
        <Link to={`/loyalty/${slug}/cafe`} className="btn ghost">Cafe information</Link>
        <button className="btn ghost" onClick={async () => { await session.signOut('customer'); navigate(`/loyalty/${slug}/login`); }}>Sign out</button>
      </div>
    </div>
  );
}

export function CafeInfoPage() {
  const { slug } = useCtx();
  const query = useHome(slug);
  return (
    <Load query={query}>
      {({ cafe, program }) => (
        <>
          <Banner cafe={cafe} />
          <div className="cx-wrap">
            <p>{cafe.about || 'This cafe has not added a description yet.'}</p>
            <section className="cx-card">
              {([['Address', [cafe.address, cafe.city].filter(Boolean).join(', ')], ['Hours', cafe.hours], ['Phone', cafe.phone]] as const).filter(([, v]) => v).map(([k, v]) => <p key={k}><span className="eyebrow">{label(k)}</span><br />{v}</p>)}
              <p className="small muted">{program.stampsPerBill} stamp per eligible paid bill{program.minBill ? ` of ₹${program.minBill / 100} or more` : ''}. Cancelled or refunded bills do not count.</p>
            </section>
          </div>
        </>
      )}
    </Load>
  );
}

export function MyCafes() {
  const me = useMe('customer');
  const query = useApi<{ cafes: { name: string; slug: string; logoUrl: string; city: string; balance: number; visits: number; cardSize: number }[] }>(['loyalty', 'memberships'], '/loyalty/memberships', { enabled: Boolean(me.data) });
  if (me.isPending) return <div className="cx"><div className="cx-wrap"><Skeleton /></div></div>;
  if (!me.data) return <CustomerLogin />;
  return (
    <div className="cx">
      <div className="cx-wrap" style={{ paddingTop: 40 }}>
        <span className="eyebrow">LoyalBrew</span>
        <h1>My cafes</h1>
        <Load query={query}>
          {(d) => !d.cafes.length ? <Empty title="No memberships yet"><p>Scan a cafe's QR code and collect your first stamp.</p></Empty> : (
            <ul className="cx-list">
              {d.cafes.map((c) => (
                <li key={c.slug}><Link className="cx-row" to={`/loyalty/${c.slug}`}>
                  {c.logoUrl ? <img src={c.logoUrl} alt="" /> : <div className="cx-logo" aria-hidden>{c.name[0]}</div>}
                  <div className="grow"><strong>{c.name}</strong><div className="small muted">{c.balance} of {c.cardSize} stamps · {c.visits} visits</div>
                    <div className="progress"><i style={{ width: `${Math.min(100, (c.balance / c.cardSize) * 100)}%` }} /></div></div>
                </Link></li>
              ))}
            </ul>
          )}
        </Load>
      </div>
    </div>
  );
}
