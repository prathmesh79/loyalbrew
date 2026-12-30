/** Billing mode: the counter screen and nothing else. */
import { motion } from 'framer-motion';
import { ArrowLeft, ChefHat, Receipt, ScanLine, ShoppingBag } from 'lucide-react';
import { Suspense, useEffect } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Skeleton, useApi } from '../components/ui';
import { activeCafe, type User } from '../context/session';
import { ReadyAlerts } from '../pages/pos/ReadyAlerts';
import { allows } from './Shell';
import '../styles/app.css';
import '../styles/billing.css';

/** Remembered so a counter device reopens straight into billing. */
export const BILLING_MODE = 'lb.mode';
export const inBillingMode = () => localStorage.getItem(BILLING_MODE) === 'billing';

export function BillingShell({ user }: { user: User }) {
  const cafe = activeCafe(user)!;
  const navigate = useNavigate();
  const open = useApi<{ total: number }>(['orders'], '/cafe/orders?status=open', { refetchInterval: 20_000, enabled: allows(cafe, ['orders.view', 'pos']) });
  useEffect(() => localStorage.setItem(BILLING_MODE, 'billing'), []);
  const exit = () => {
    localStorage.removeItem(BILLING_MODE);
    navigate(cafe.role === 'CAFE_OWNER' ? '/owner/dashboard' : '/staff/dashboard');
  };
  return (
    <div className="billing">
      <header className="billing-bar">
        <strong className="billing-name">{cafe.name}</strong>
        <nav aria-label="Billing">
          {allows(cafe, ['pos']) && <NavLink to="/billing/pos"><ShoppingBag size={18} aria-hidden /><span>New bill</span></NavLink>}
          {allows(cafe, ['orders.view', 'pos']) && <NavLink to="/billing/orders"><Receipt size={18} aria-hidden /><span>Orders</span>{(open.data?.total ?? 0) > 0 && <em aria-label={`${open.data!.total} open`}>{open.data!.total}</em>}</NavLink>}
          {allows(cafe, ['kitchen']) && <NavLink to="/billing/kitchen"><ChefHat size={18} aria-hidden /><span>Kitchen</span></NavLink>}
          {allows(cafe, ['redeem']) && <NavLink to="/billing/redeem"><ScanLine size={18} aria-hidden /><span>Redeem</span></NavLink>}
        </nav>
        <button className="btn ghost sm" onClick={exit}><ArrowLeft size={15} aria-hidden /> <span>Exit billing</span></button>
      </header>
      <ReadyAlerts cafe={cafe} />
      <motion.main initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <Suspense fallback={<div className="content"><Skeleton /></div>}>
          <Outlet context={cafe} />
        </Suspense>
      </motion.main>
    </div>
  );
}
