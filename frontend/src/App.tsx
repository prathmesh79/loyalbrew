import { BarChart3, ClipboardList, CreditCard, LayoutDashboard, Settings as Cog, Store, Tags } from 'lucide-react';
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Empty, Skeleton } from './components/ui';
import { activeCafe, Guard, type CafeRef, type User } from './context/session';
import { allows, ownerNav, Page, Shell, staffNav, type NavItem } from './layouts/Shell';
import { BillingShell, inBillingMode } from './layouts/Billing';
import { About, Contact, Features, Home, HowItWorks, PricingPage, PublicLayout } from './pages/public/Public';
import { AcceptInvite, ForgotPassword, Login, Register, ResetPassword } from './pages/auth/Auth';
import {
  CafeInfoPage, CustomerHistory, CustomerHome, CustomerLayout, CustomerLogin, CustomerProfile, CustomerRewards, MyCafes, RewardDetail, VerifyBill,
} from './pages/customer/Customer';

/* Management screens load on demand, so public and customer pages stay light. */
const pick = <T, K extends keyof T>(load: () => Promise<T>, name: K) => lazy(() => load().then((m) => ({ default: m[name] as T[K] extends ComponentType<any> ? T[K] : never })));
const overview = () => import('./pages/owner/Overview');
const catalog = () => import('./pages/owner/Catalog');
const loyalty = () => import('./pages/owner/Loyalty');
const account = () => import('./pages/owner/Account');
const admin = () => import('./pages/admin/Admin');
const Dashboard = pick(() => import('./pages/owner/Dashboard'), 'Dashboard');
const Reports = pick(overview, 'Reports');
const Products = pick(catalog, 'Products');
const Categories = pick(catalog, 'Categories');
const Tables = pick(() => import('./pages/owner/Tables'), 'Tables');
const Loyalty = pick(loyalty, 'Loyalty');
const Rewards = pick(loyalty, 'Rewards');
const Customers = pick(loyalty, 'Customers');
const Staff = pick(account, 'Staff');
const Settings = pick(account, 'Settings');
const Subscription = pick(account, 'Subscription');
const Stands = pick(() => import('./pages/owner/Stands'), 'Stands');
const Pos = pick(() => import('./pages/pos/Pos'), 'Pos');
const OrdersPage = pick(() => import('./pages/pos/Orders'), 'OrdersPage');
const RedeemPage = pick(() => import('./pages/pos/Redeem'), 'RedeemPage');
const KitchenPage = pick(() => import('./pages/pos/Kitchen'), 'KitchenPage');
const ReadyAlerts = pick(() => import('./pages/pos/ReadyAlerts'), 'ReadyAlerts');
const AdminOverview = pick(admin, 'AdminOverview');
const AdminCafes = pick(admin, 'AdminCafes');
const AdminSubscriptions = pick(admin, 'AdminSubscriptions');
const AdminPlans = pick(admin, 'AdminPlans');
const AdminAudit = pick(admin, 'AdminAudit');
const AdminSettings = pick(admin, 'AdminSettings');

const Lazy = ({ children }: { children: ReactNode }) => <Suspense fallback={<div className="content"><Skeleton /></div>}>{children}</Suspense>;

const adminNav: NavItem[] = [
  { to: '/super-admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/super-admin/cafes', label: 'Cafes', icon: Store },
  { to: '/super-admin/subscriptions', label: 'Subscriptions', icon: CreditCard },
  { to: '/super-admin/plans', label: 'Plans', icon: Tags },
  { to: '/super-admin/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/super-admin/audit-logs', label: 'Audit logs', icon: ClipboardList },
  { to: '/super-admin/settings', label: 'Settings', icon: Cog },
];

/** Keeps ?table= and ?order= when moving to the billing screen. */
function ToBilling() {
  const { pathname, search } = useLocation();
  return <Navigate to={`/billing/pos${pathname === '/owner/pos' ? search : ''}`} replace />;
}

function CafeArea({ user, area }: { user: User; area: 'owner' | 'staff' }) {
  const { pathname } = useLocation();
  const cafe = activeCafe(user);
  if (!cafe) return <Empty title="No cafe access"><p>Your account is not linked to an active cafe.</p><Link className="btn" to="/">Home</Link></Empty>;
  // The counter screen lives in billing mode; a device left in that mode reopens there.
  if (area === 'owner' && (pathname === '/owner/pos' || inBillingMode())) return <ToBilling />;
  const nav = area === 'owner' ? ownerNav : staffNav.filter((n) => allows(cafe, n.permission));
  return (
    <Shell user={user} nav={nav} title={cafe.name} notifications billing={area === 'owner'}>
      {cafe.status === 'suspended'
        ? <Page title="Cafe suspended"><p>This cafe account is suspended. Contact LoyalBrew support.</p></Page>
        : <Lazy key={pathname}><Outlet context={cafe} /></Lazy>}
      <Suspense fallback={null}><ReadyAlerts cafe={cafe} /></Suspense>
    </Shell>
  );
}

const OwnerArea = () => <Guard roles={['CAFE_OWNER']}>{(user) => <CafeArea user={user} area="owner" />}</Guard>;
const StaffArea = () => <Guard roles={['CAFE_STAFF', 'CAFE_OWNER']}>{(user) => <CafeArea user={user} area="staff" />}</Guard>;
const AdminArea = () => (
  <Guard roles={['SUPER_ADMIN']}>{(user) => <Shell user={user} nav={adminNav} title="Super Admin"><Lazy><Outlet /></Lazy></Shell>}</Guard>
);

/** Passes the active cafe to a page and enforces staff permissions on the route. */
function WithCafe({ permission, render }: { permission?: string[]; render: (cafe: CafeRef) => ReactNode }) {
  return (
    <Guard roles={['CAFE_OWNER', 'CAFE_STAFF']}>
      {(user) => {
        const cafe = activeCafe(user)!;
        return allows(cafe, permission) ? <>{render(cafe)}</> : <Page title="Not permitted"><p>Ask the cafe owner to give you access to this feature.</p></Page>;
      }}
    </Guard>
  );
}

function StaffHome() {
  return (
    <WithCafe render={(cafe) => (
      <Page title="Overview" description={`You are signed in to ${cafe.name}.`}>
        <div className="cards">
          {staffNav.slice(1).filter((n) => allows(cafe, n.permission)).map(({ to, label, icon: Icon }) => (
            <Link key={to} to={to} className="card-item" style={{ textDecoration: 'none' }}><div><Icon aria-hidden /><h3>{label}</h3></div></Link>
          ))}
        </div>
      </Page>
    )} />
  );
}

const NotFound = () => <Empty title="Page not found"><p>The page you asked for does not exist.</p><Link className="btn" to="/">Go home</Link></Empty>;

export function App() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<Home />} />
        <Route path="features" element={<Features />} />
        <Route path="how-it-works" element={<HowItWorks />} />
        <Route path="pricing" element={<PricingPage />} />
        <Route path="about" element={<About />} />
        <Route path="contact" element={<Contact />} />
      </Route>
      <Route path="login" element={<Login />} />
      <Route path="register" element={<Register />} />
      <Route path="forgot-password" element={<ForgotPassword />} />
      <Route path="reset-password" element={<ResetPassword />} />
      <Route path="accept-invite" element={<AcceptInvite />} />

      <Route path="owner" element={<OwnerArea />}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="pos" element={<ToBilling />} />
        <Route path="orders" element={<WithCafe render={(c) => <OrdersPage cafe={c} base="/owner" />} />} />
        <Route path="products" element={<Products />} />
        <Route path="categories" element={<Categories />} />
        <Route path="tables" element={<Tables />} />
        <Route path="customers" element={<Customers />} />
        <Route path="loyalty" element={<Loyalty />} />
        <Route path="rewards" element={<Rewards />} />
        <Route path="redeem" element={<RedeemPage />} />
        <Route path="qr" element={<WithCafe render={(c) => <Stands cafe={c} />} />} />
        <Route path="staff" element={<Staff />} />
        <Route path="reports" element={<Reports />} />
        <Route path="settings" element={<Settings />} />
        <Route path="subscription" element={<Subscription />} />
      </Route>

      <Route path="billing" element={<Guard roles={['CAFE_OWNER', 'CAFE_STAFF']}>{(user) => <BillingShell user={user} />}</Guard>}>
        <Route index element={<Navigate to="pos" replace />} />
        <Route path="pos" element={<WithCafe permission={['pos']} render={(c) => <Pos cafe={c} />} />} />
        <Route path="orders" element={<WithCafe permission={['orders.view', 'pos']} render={(c) => <OrdersPage cafe={c} base="/billing" />} />} />
        <Route path="redeem" element={<WithCafe permission={['redeem']} render={() => <RedeemPage />} />} />
        <Route path="kitchen" element={<WithCafe permission={['kitchen']} render={() => <KitchenPage />} />} />
      </Route>

      <Route path="staff" element={<StaffArea />}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<StaffHome />} />
        <Route path="pos" element={<WithCafe permission={['pos']} render={(c) => <Pos cafe={c} />} />} />
        <Route path="orders" element={<WithCafe permission={['orders.view', 'pos']} render={(c) => <OrdersPage cafe={c} base="/staff" />} />} />
        <Route path="redeem" element={<WithCafe permission={['redeem']} render={() => <RedeemPage />} />} />
      </Route>

      <Route path="super-admin" element={<AdminArea />}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<AdminOverview />} />
        <Route path="cafes" element={<AdminCafes />} />
        <Route path="subscriptions" element={<AdminSubscriptions />} />
        <Route path="plans" element={<AdminPlans />} />
        <Route path="analytics" element={<AdminOverview analytics />} />
        <Route path="audit-logs" element={<AdminAudit />} />
        <Route path="settings" element={<AdminSettings />} />
      </Route>

      <Route path="my-cafes" element={<MyCafes />} />
      <Route path="loyalty/:cafeSlug/login" element={<CustomerLogin />} />
      <Route path="loyalty/:cafeSlug" element={<CustomerLayout />}>
        <Route index element={<CustomerHome />} />
        <Route path="verify-bill" element={<VerifyBill />} />
        <Route path="rewards" element={<CustomerRewards />} />
        <Route path="rewards/:rewardId" element={<RewardDetail />} />
        <Route path="history" element={<CustomerHistory />} />
        <Route path="profile" element={<CustomerProfile />} />
        <Route path="cafe" element={<CafeInfoPage />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
