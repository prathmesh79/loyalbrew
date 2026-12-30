import { motion } from 'framer-motion';
import {
  BarChart3, Bell, ChefHat, Coffee, Gift, LayoutDashboard, LogOut, Menu, Receipt, ScanLine,
  ShoppingBag, type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { setCafeId } from '../api/client';
import { Logo, useApi } from '../components/ui';
import { activeCafe, useSession, type CafeRef, type User } from '../context/session';
import '../styles/app.css';
import '../styles/dashboard.css';
import '../styles/billing.css';

export interface NavItem { to: string; label: string; icon: LucideIcon; permission?: string[]; tabs?: [string, string][] }

export const ownerNav: NavItem[] = [
  { to: '/owner/dashboard', label: 'Home', icon: LayoutDashboard },
  { to: '/owner/orders', label: 'Orders', icon: Receipt },
  { to: '/owner/products', label: 'Menu', icon: Coffee, tabs: [['/owner/products', 'Products'], ['/owner/categories', 'Categories'], ['/owner/tables', 'Tables']] },
  {
    to: '/owner/customers', label: 'Loyalty', icon: Gift,
    tabs: [['/owner/customers', 'Customers'], ['/owner/rewards', 'Rewards'], ['/owner/loyalty', 'Stamp rules'], ['/owner/qr', 'QR & NFC'], ['/owner/redeem', 'Redeem']],
  },
  {
    to: '/owner/reports', label: 'Business', icon: BarChart3,
    tabs: [['/owner/reports', 'Reports'], ['/owner/staff', 'Staff'], ['/owner/settings', 'Settings'], ['/owner/subscription', 'Subscription']],
  },
];

export const staffNav: NavItem[] = [
  { to: '/staff/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/staff/pos', label: 'POS', icon: ShoppingBag, permission: ['pos'] },
  { to: '/staff/orders', label: 'Orders', icon: Receipt, permission: ['orders.view', 'pos'] },
  { to: '/billing/kitchen', label: 'Kitchen', icon: ChefHat, permission: ['kitchen'] },
  { to: '/staff/redeem', label: 'Redeem', icon: ScanLine, permission: ['redeem'] },
];

export const allows = (cafe: CafeRef, permission?: string[]) =>
  !permission || cafe.role === 'CAFE_OWNER' || permission.some((p) => cafe.permissions.includes(p));

function Notifications() {
  const [open, setOpen] = useState(false);
  const { data } = useApi<{ notifications: { id: string; tone: string; text: string; href: string }[] }>(['notifications'], '/cafe/notifications', { refetchInterval: 60_000 });
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  const items = data?.notifications ?? [];
  const isStaff = pathname.startsWith('/staff');
  return (
    <div className="notif">
      <button className="icon-btn" aria-label={`Notifications (${items.length})`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Bell size={20} />{items.length > 0 && <span className="dot">{items.length}</span>}
      </button>
      {open && (
        <div className="pop">
          {items.length === 0 && <p className="small muted" style={{ padding: 12, margin: 0 }}>Nothing needs your attention.</p>}
          {items.map((n) => <Link key={n.id} to={isStaff ? '/staff/dashboard' : n.href} className={n.tone}>{n.text}</Link>)}
        </div>
      )}
    </div>
  );
}

export function Shell({ user, nav, children, title, notifications, extra, billing }: { user: User; nav: NavItem[]; children: ReactNode; title: string; notifications?: boolean; extra?: ReactNode; billing?: boolean }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const session = useSession();
  useEffect(() => setOpen(false), [pathname]);
  const section = nav.find((n) => n.tabs?.some(([to]) => to === pathname));
  return (
    <div className="app">
      {open && <button className="scrim" aria-label="Close menu" onClick={() => setOpen(false)} />}
      <aside className={`side ${open ? 'open' : ''}`}>
        <Logo to={nav[0]!.to} />
        {billing && <Link to="/billing/pos" className="btn gold lg start-billing"><ShoppingBag size={18} aria-hidden /> Billing mode</Link>}
        <nav aria-label="Sections">
          {nav.map((item) => {
            const { to, label, icon: Icon } = item;
            const active = item === section || pathname === to;
            return (
              <Link key={to} to={to} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined}>
                {active && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
                <Icon size={19} aria-hidden />{label}
              </Link>
            );
          })}
        </nav>
        <div className="who">
          <div>{user.name}</div>
          <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={async () => { await session.signOut('business'); navigate('/login'); }}>
            <LogOut size={14} aria-hidden /> Sign out
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" aria-label="Open menu" onClick={() => setOpen(true)}><Menu /></button>
          <strong className="grow">{title}</strong>
          {extra}
          {user.cafes.length > 1 && (
            <select className="input" style={{ width: 'auto' }} aria-label="Switch cafe" value={activeCafe(user)?.id}
              onChange={(e) => { setCafeId(e.target.value); window.location.reload(); }}>
              {user.cafes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          {notifications && <Notifications />}
        </header>
        {section?.tabs && (
          <nav className="tabs-bar" aria-label={section.label}>
            {section.tabs.map(([to, text]) => <NavLink key={to} to={to}>{text}</NavLink>)}
          </nav>
        )}
        <motion.main key={pathname} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
          {children}
        </motion.main>
      </div>
    </div>
  );
}

export const Page = ({ title, description, actions, children }: { title: string; description?: string; actions?: ReactNode; children: ReactNode }) => (
  <div className="content">
    <div className="page-title">
      <div><h1>{title}</h1>{description && <p className="muted small">{description}</p>}</div>
      {actions && <div className="row">{actions}</div>}
    </div>
    {children}
  </div>
);
