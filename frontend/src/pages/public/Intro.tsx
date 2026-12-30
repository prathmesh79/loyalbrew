/** A short film about the whole product: nine scenes with skip, pause and scene selection. */
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import { BarChart3, Coffee, Gift, Pause, Play, QrCode, ShieldCheck, ShoppingBag, Store, Users, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import '../../styles/intro.css';

const rise = (delay = 0) => ({ initial: { opacity: 0, y: 40 }, animate: { opacity: 1, y: 0 }, transition: { delay, duration: 0.9, ease: [0.16, 1, 0.3, 1] as const } });
const pop = (delay: number) => ({ initial: { opacity: 0, scale: 0.3 }, animate: { opacity: 1, scale: 1 }, transition: { delay, type: 'spring' as const, stiffness: 220, damping: 16 } });

const Words = ({ text, delay = 0 }: { text: string; delay?: number }) => (
  <>
    {text.split(' ').map((w, i) => (
      <motion.span key={i} className="intro-word" {...rise(delay + i * 0.12)}>{w}</motion.span>
    ))}
  </>
);

const Caption = ({ kicker, title, children }: { kicker: string; title: string; children?: ReactNode }) => (
  <div className="intro-caption">
    <motion.span className="eyebrow" {...rise(0.1)}>{kicker}</motion.span>
    <h2><Words text={title} delay={0.25} /></h2>
    {children && <motion.p {...rise(1)}>{children}</motion.p>}
  </div>
);

const Split = ({ children, ...caption }: { kicker: string; title: string; text: string; children: ReactNode }) => (
  <div className="intro-split">
    <Caption kicker={caption.kicker} title={caption.title}>{caption.text}</Caption>
    <div className="intro-visual">{children}</div>
  </div>
);

function Logo() {
  return (
    <div className="intro-center">
      <motion.svg viewBox="0 0 64 64" className="intro-bean" aria-hidden initial={{ rotate: -120, scale: 0.2, opacity: 0 }} animate={{ rotate: 0, scale: 1, opacity: 1 }} transition={{ duration: 1.4, ease: [0.16, 1, 0.3, 1] }}>
        <ellipse cx="32" cy="32" rx="15" ry="21" transform="rotate(35 32 32)" fill="#d6ac70" />
        <motion.path d="M43 17C29 24 38 39 21 47" stroke="#211914" strokeWidth="4" fill="none" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.9, duration: 1 }} />
      </motion.svg>
      <h2 className="intro-title">{'LoyalBrew'.split('').map((l, i) => <motion.span key={i} {...rise(0.7 + i * 0.07)}>{l}</motion.span>)}</h2>
      <motion.p {...rise(1.8)}>Cafe billing and digital loyalty</motion.p>
    </div>
  );
}

const Problem = () => (
  <div className="intro-center">
    <Caption kicker="Every cafe knows this" title="Hundreds of faces. How many come back?" />
    <div className="crowd" aria-hidden>
      {Array.from({ length: 36 }, (_, i) => (
        <motion.span key={i} initial={{ opacity: 0, y: 20 }} animate={{ opacity: i % 7 === 3 ? 1 : [0, 0.8, 0.14], y: 0 }} transition={{ delay: 0.8 + (i % 12) * 0.08, duration: 2.6 }} className={i % 7 === 3 ? 'stays' : ''}><Coffee size={20} /></motion.span>
      ))}
    </div>
  </div>
);

const Billing = () => (
  <Split kicker="1 · At the counter" title="Bill in a few taps" text="Counter orders and table tabs. Prices and GST are calculated for you.">
    <div className="intro-pos">
      <div className="intro-menu">
        {['espresso', 'cappuccino', 'cold-brew', 'croissant'].map((img, i) => (
          <motion.img key={img} src={`/images/${img}.jpg`} alt="" {...pop(0.6 + i * 0.15)} />
        ))}
      </div>
      <div className="intro-cart">
        {[['Cappuccino × 2', '₹360'], ['Butter croissant', '₹140'], ['GST 5%', '₹25']].map(([n, p], i) => (
          <motion.div key={n} initial={{ opacity: 0, x: -60 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 1.6 + i * 0.4 }}><span>{n}</span><span>{p}</span></motion.div>
        ))}
        <motion.div className="sum" {...pop(3)}><span>Total</span><span>₹525</span></motion.div>
      </div>
    </div>
  </Split>
);

const Receipt = () => (
  <Split kicker="2 · On the receipt" title="Every bill carries a code" text="Six digits, single use, printed on 58 mm or 80 mm paper.">
    <div className="intro-printer">
      <div className="slot-mouth" />
      <div className="paper-window">
        <motion.div className="intro-paper" initial={{ y: '-102%' }} animate={{ y: 0 }} transition={{ delay: 0.6, duration: 2.2, ease: 'linear' }}>
          <strong>Your Cafe</strong><span>Total ₹525 · UPI</span><hr /><span>Sample loyalty code</span><b>482917</b><QrCode size={74} />
        </motion.div>
      </div>
    </div>
  </Split>
);

const Stamp = () => (
  <Split kicker="3 · On the customer's phone" title="Scan. Enter. Stamped." text="No app to download. The customer scans your QR and enters the code from the bill.">
    <motion.div className="intro-phone" initial={{ opacity: 0, rotateY: -50, y: 60 }} animate={{ opacity: 1, rotateY: -8, y: 0 }} transition={{ delay: 0.3, duration: 1.2 }}>
      <span className="eyebrow">Stamp card</span>
      <div className="intro-stamps">
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i}>{i < 7 && <motion.i initial={{ scale: 3.5, opacity: 0, rotate: -80 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} transition={{ delay: i < 6 ? 0.9 + i * 0.08 : 2.6, type: 'spring', stiffness: 260, damping: 15 }}><Coffee size={20} /></motion.i>}</span>
        ))}
      </div>
      <motion.strong {...rise(3)}>7 of 10 collected</motion.strong>
    </motion.div>
  </Split>
);

const Reward = () => (
  <div className="intro-center">
    {Array.from({ length: 44 }, (_, i) => {
      const angle = (i / 44) * Math.PI * 2;
      const reach = 180 + (i % 5) * 70;
      return <motion.span key={i} className="intro-spark" aria-hidden initial={{ x: 0, y: 0, opacity: 0 }} animate={{ x: Math.cos(angle) * reach, y: Math.sin(angle) * reach, opacity: [0, 1, 0], rotate: 320 }} transition={{ delay: 0.7, duration: 2.2, ease: 'easeOut' }} />;
    })}
    <motion.div className="intro-medal" {...pop(0.4)}><Gift size={62} aria-hidden /></motion.div>
    <Caption kicker="4 · The return visit" title="The reward brings them back">Staff scan a one-time token, confirm, and serve.</Caption>
  </div>
);

const Insight = () => (
  <Split kicker="5 · For the owner" title="Watch regulars grow" text="Revenue, popular products, payment split and returning customers, from your own bills.">
    <div className="intro-chart" role="img" aria-label="Illustrative sales chart">
      {[30, 42, 38, 55, 50, 68, 62, 84, 100].map((h, i) => (
        <motion.i key={i} initial={{ height: 0 }} animate={{ height: `${h}%` }} transition={{ delay: 0.6 + i * 0.14, type: 'spring', stiffness: 90, damping: 14 }} />
      ))}
      <motion.span {...pop(2.4)}><BarChart3 size={16} aria-hidden /> Sample data</motion.span>
    </div>
  </Split>
);

const Platform = () => (
  <div className="intro-center">
    <Caption kicker="One platform" title="Made for everyone around the counter" />
    <div className="intro-roles">
      {([[Store, 'Cafe owner', 'Menu, tables, rewards, reports'], [ShoppingBag, 'Staff', 'Billing and redemptions'], [Users, 'Customer', 'One account, every cafe'], [ShieldCheck, 'Super admin', 'Cafes, plans, subscriptions']] as const).map(([Icon, name, text], i) => (
        <motion.div key={name} initial={{ opacity: 0, y: 80, rotateX: -60 }} animate={{ opacity: 1, y: 0, rotateX: 0 }} transition={{ delay: 1 + i * 0.25, duration: 0.8 }}>
          <Icon size={28} aria-hidden /><strong>{name}</strong><span>{text}</span>
        </motion.div>
      ))}
    </div>
  </div>
);

const Finale = ({ close }: { close: () => void }) => (
  <div className="intro-center">
    <h2 className="intro-final"><Words text="Every Bill" delay={0.2} /><br /><em><Words text="Brings Them Back." delay={0.7} /></em></h2>
    <motion.div className="row" style={{ justifyContent: 'center' }} {...rise(1.8)}>
      <Link to="/register" className="btn gold lg">Start your cafe</Link>
      <button className="btn ghost lg" onClick={close}>Explore the site</button>
    </motion.div>
  </div>
);

const SCENES: { name: string; seconds: number; image: string; Scene: (p: { close: () => void }) => ReactNode }[] = [
  { name: 'LoyalBrew', seconds: 4, image: 'hero', Scene: Logo },
  { name: 'The problem', seconds: 5, image: 'cafe-interior', Scene: Problem },
  { name: 'Billing', seconds: 6, image: 'pour', Scene: Billing },
  { name: 'Receipt', seconds: 5, image: 'barista', Scene: Receipt },
  { name: 'Stamp', seconds: 6, image: 'cups', Scene: Stamp },
  { name: 'Reward', seconds: 5, image: 'cappuccino', Scene: Reward },
  { name: 'Insights', seconds: 5, image: 'espresso', Scene: Insight },
  { name: 'Platform', seconds: 6, image: 'cafe-interior', Scene: Platform },
  { name: 'Finale', seconds: 6, image: 'pour', Scene: Finale },
];

export function CinematicIntro({ onClose }: { onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const { Scene, image, seconds } = SCENES[index]!;
  const last = index === SCENES.length - 1;
  const go = useCallback((n: number) => setIndex(Math.min(SCENES.length - 1, Math.max(0, n))), []);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    const app = document.getElementById('root');
    document.body.style.overflow = 'hidden';
    if (app) app.inert = true; // keeps keyboard focus inside the film
    root.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      if (app) app.inert = false;
      previous?.focus();
    };
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') go(index + 1);
      if (e.key === 'ArrowLeft') go(index - 1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [index, go, onClose]);

  return createPortal(
    <MotionConfig reducedMotion="never">
    <motion.div ref={root} tabIndex={-1} className={`intro cinema ${paused ? 'paused' : ''}`} role="dialog" aria-modal="true" aria-label="LoyalBrew introduction" initial={false} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: 1.08 }} transition={{ duration: 0.6 }}>
      <AnimatePresence>
        <motion.img key={`${index}-bg`} className="intro-bg" src={`/images/${image}.jpg`} alt="" initial={{ opacity: 0, scale: 1.25 }} animate={{ opacity: 0.28, scale: 1.05 }} exit={{ opacity: 0 }} transition={{ opacity: { duration: 1 }, scale: { duration: seconds + 1, ease: 'linear' } }} />
      </AnimatePresence>
      <div className="intro-shade" />
      <AnimatePresence>
        <motion.div key={index} className="intro-stage" exit={{ opacity: 0, scale: 0.94 }} transition={{ duration: 0.35 }}>
          <Scene close={onClose} />
        </motion.div>
      </AnimatePresence>

      <div className="intro-top">
        <button className="btn gold" onClick={onClose}>{last ? <><X size={14} aria-hidden /> Close</> : 'Skip intro'}</button>
      </div>
      <div className="intro-controls">
        <button className="icon-btn" onClick={() => setPaused(!paused)} aria-label={paused ? 'Play' : 'Pause'}>{paused ? <Play size={18} /> : <Pause size={18} />}</button>
        <div className="intro-track">
          {SCENES.map((s, i) => (
            <button key={s.name + i} aria-label={`Scene ${i + 1}: ${s.name}`} aria-current={i === index} onClick={() => go(i)}>
              <span>
                {i < index && <i className="done" />}
                {i === index && <i className="run" style={{ animationDuration: `${s.seconds}s` }} onAnimationEnd={() => !last && go(i + 1)} />}
              </span>
            </button>
          ))}
        </div>
      </div>
    </motion.div>
    </MotionConfig>,
    document.body,
  );
}
