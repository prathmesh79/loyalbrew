import { motion } from 'framer-motion';
import { Check, Coffee } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../../components/ui';
import { inr } from '../../utils/format';

export const Reveal = ({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) => (
  <motion.div className={className} initial={{ opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-60px' }} transition={{ duration: 0.7, delay, ease: [0.2, 0.7, 0.2, 1] }}>
    {children}
  </motion.div>
);

export const Points = ({ items }: { items: [string, string][] }) => (
  <ul className="points">
    {items.map(([title, text]) => (
      <li key={title}><Check size={20} aria-hidden /><div><strong>{title}</strong><span className="muted">{text}</span></div></li>
    ))}
  </ul>
);

export const PosMock = () => (
  <div className="mock" role="img" aria-label="Illustration of the LoyalBrew billing screen with a sample order">
    <div className="mock-bar"><span>Counter order</span><span>Sample screen</span></div>
    <div className="mock-pos">
      <div className="mock-grid">
        {[['espresso', 'Espresso', 120], ['cappuccino', 'Cappuccino', 180], ['flat-white', 'Flat White', 200], ['cold-brew', 'Cold Brew', 210], ['croissant', 'Croissant', 140], ['cake', 'Cake', 170]].map(([img, name, price]) => (
          <div className="mock-item" key={name}><img src={`/images/${img}.jpg`} alt="" loading="lazy" /><span>{name}<br /><b>₹{price}</b></span></div>
        ))}
      </div>
      <div className="mock-cart">
        <div className="mock-line"><span>Cappuccino × 2</span><span>₹360</span></div>
        <div className="mock-line"><span>Croissant × 1</span><span>₹140</span></div>
        <div className="mock-line"><span>GST 5%</span><span>₹25</span></div>
        <div className="mock-line mock-total"><span>Total</span><span>₹525</span></div>
        <div className="mock-cta">Record payment</div>
      </div>
    </div>
  </div>
);

export const StampDemo = ({ filled = 7, size = 10, name = 'Your cafe' }: { filled?: number; size?: number; name?: string }) => (
  <div className="stampcard-demo">
    <div className="row between"><span className="eyebrow">{name}</span><span className="small">Sample card</span></div>
    <div className="stamps" role="img" aria-label={`${filled} of ${size} stamps collected`}>
      {Array.from({ length: size }, (_, i) => (
        <motion.span key={i} className={`slot ${i < filled ? 'on' : ''}`} initial={{ scale: 0.5, opacity: 0 }} whileInView={{ scale: 1, opacity: 1 }} viewport={{ once: true }} transition={{ delay: i * 0.07, type: 'spring' }}>
          {i < filled && <Coffee size={18} aria-hidden />}
        </motion.span>
      ))}
    </div>
    <p style={{ margin: 0 }}><strong>{filled} of {size} stamps collected.</strong><br /><span className="small">Only {size - filled} more visits to unlock your reward!</span></p>
  </div>
);

export const ChartMock = () => (
  <div className="mock" role="img" aria-label="Illustration of a sales chart">
    <div className="mock-bar"><span>Sales trend</span><span>Sample screen</span></div>
    <div style={{ padding: '18px 0 14px' }}>
      <div className="bars">{[38, 52, 46, 61, 55, 82, 96].map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</div>
    </div>
  </div>
);

interface Plan { key: string; name: string; tagline: string; priceMonthly: number; limits: { products: number; staff: number; tables: number }; features: string[] }
export const usePlans = () => useApi<{ plans: Plan[]; trialDays: number; supportEmail: string; supportPhone: string; registrationOpen: boolean }>(['plans'], '/public/plans');

export function Pricing() {
  const query = usePlans();
  if (query.isPending) return <div className="plans">{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 360 }} />)}</div>;
  if (!query.data) return <p className="muted head-center" role="alert">Pricing could not be loaded. Please refresh the page.</p>;
  return (
    <>
      <div className="plans">
        {query.data.plans.map((p) => (
          <div key={p.key} className={`plan ${p.key === 'GROWTH' ? 'featured' : ''}`}>
            <h3>{p.name}</h3>
            <p className="muted small">{p.tagline}</p>
            <div><span className="price">{inr(p.priceMonthly)}</span> <span className="muted small">/ month</span></div>
            <ul>
              {[`${p.limits.products} products`, `${p.limits.staff} staff accounts`, `${p.limits.tables} tables`, ...p.features].map((f) => (
                <li key={f}><Check size={16} aria-hidden />{f}</li>
              ))}
            </ul>
            <Link to="/register" className={`btn block ${p.key === 'GROWTH' ? 'gold' : ''}`}>Start {query.data!.trialDays}-day trial</Link>
          </div>
        ))}
      </div>
      <p className="muted small head-center" style={{ marginTop: 24 }}>Printers, QR stands and NFC tags are bought separately by the cafe.</p>
    </>
  );
}

const FAQS: [string, string][] = [
  ['How do customers collect a stamp?', 'They scan your QR code or tap your NFC tag, sign in with their mobile number, and enter the bill number and six-digit code printed on the receipt. Each bill can be used once.'],
  ['Can someone collect stamps just by scanning the QR?', 'No. Scanning only opens your loyalty page. A stamp needs the code from a paid bill.'],
  ['Which printers work?', 'Receipts print through your browser in 58 mm or 80 mm layouts. Any thermal printer installed on the computer or tablet with a system driver should work. Printers that only accept raw ESC/POS commands without a driver are not supported.'],
  ['Does LoyalBrew take payments from my customers?', 'No. You collect cash, UPI or card as you do today, and record the method on the bill after you confirm the money arrived.'],
  ['Do customers need to download an app?', 'No. The loyalty card is a website. One account works at every LoyalBrew cafe, and each cafe keeps its own separate stamp balance.'],
  ['Do I need internet at the counter?', 'Yes. Billing and stamp verification happen on the server.'],
];
export const Faqs = () => (
  <div className="faq">
    {FAQS.map(([q, a]) => <details key={q}><summary>{q}</summary><p className="muted">{a}</p></details>)}
  </div>
);

export const FinalCta = () => (
  <section className="band final">
    <img src="/images/cups.jpg" alt="" loading="lazy" />
    <Reveal className="wrap">
      <h2>Give today's customer a reason to come back tomorrow</h2>
      <p className="muted">Set up your menu and print your first QR stand in an afternoon.</p>
      <div className="row"><Link to="/register" className="btn gold lg">Get started</Link><Link to="/contact" className="btn ghost lg">Talk to us</Link></div>
    </Reveal>
  </section>
);
