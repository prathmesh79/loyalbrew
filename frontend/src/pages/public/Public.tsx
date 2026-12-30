import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import { Menu, Nfc, QrCode, X } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { api } from '../../api/client';
import { formValues, Input, Logo, Textarea, useAction } from '../../components/ui';
import '../../styles/marketing.css';
import '../../styles/customer.css';
import { CinematicIntro } from './Intro';
import { BeanField, HeroHeadline, Marquee, ScrollStory, Tilt } from './Cinematic';
import { ChartMock, Faqs, FinalCta, Points, PosMock, Pricing, Reveal, StampDemo, usePlans } from './sections';

export function PublicLayout() {
  const [open, setOpen] = useState(false);
  const [solid, setSolid] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [pathname]);
  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 24);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return (
    <div className="site">
      <header className={`nav ${solid || open ? 'solid' : ''}`}>
        <nav className="wrap" aria-label="Main">
          <Logo />
          <button className="icon-btn nav-toggle" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
          <div className={`nav-links ${open ? 'open' : ''}`}>
            <NavLink to="/features">Features</NavLink>
            <NavLink to="/how-it-works">How it works</NavLink>
            <NavLink to="/pricing">Pricing</NavLink>
            <NavLink to="/about">About</NavLink>
            <NavLink to="/login">Login</NavLink>
            <Link to="/register" className="btn gold sm">Get started</Link>
          </div>
        </nav>
      </header>
      <motion.main key={pathname} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }}>
        <Outlet />
      </motion.main>
      <Footer />
    </div>
  );
}

function Footer() {
  const { data } = usePlans();
  return (
    <footer className="footer">
      <div className="wrap">
        <div className="cols">
          <div><Logo /><p className="muted" style={{ marginTop: 12, maxWidth: '36ch' }}>Cafe billing and digital loyalty, built in Nagpur for cafes that want regulars.</p>
            {data?.supportEmail && <a href={`mailto:${data.supportEmail}`}>{data.supportEmail}</a>}
            {data?.supportPhone && <a href={`tel:${data.supportPhone}`}>{data.supportPhone}</a>}
          </div>
          <div><strong>Product</strong><Link to="/features">Features</Link><Link to="/how-it-works">How it works</Link><Link to="/pricing">Pricing</Link></div>
          <div><strong>Company</strong><Link to="/about">About</Link><Link to="/contact">Contact</Link><Link to="/login">Login</Link></div>
        </div>
        <p className="muted">© {new Date().getFullYear()} LoyalBrew. Every Bill Brings Them Back.</p>
      </div>
    </footer>
  );
}

const Billing = () => (
  <section className="band cream" id="billing">
    <div className="wrap split">
      <Reveal>
        <span className="eyebrow">Smart cafe billing</span>
        <h2>A counter that keeps up with the morning rush</h2>
        <p className="lead muted">Tap, total, take payment, print. Counter orders and table tabs live in one screen.</p>
        <Points items={[['Tables and counter', 'Save a tab, add to it later, move it to another table, then settle.'], ['Prices and tax worked out for you', 'The server calculates every total from your menu, so bills stay consistent across devices.'], ['58 mm and 80 mm receipts', 'With your logo, GSTIN and the loyalty code already on them.']]} />
      </Reveal>
      <Reveal delay={0.15}><PosMock /></Reveal>
    </div>
  </section>
);

const LoyaltyCards = () => (
  <section className="band coffee" id="loyalty">
    <div className="wrap split reverse">
      <Reveal>
        <span className="eyebrow">Digital loyalty cards</span>
        <h2>The paper punch card, without the paper</h2>
        <p className="lead muted">Nothing to lose in a wallet, and nothing for staff to stamp by hand.</p>
        <Points items={[['Your rules', 'Choose the card size, minimum bill and rewards.'], ['One bill, one stamp', 'Every code is single use and expires, so stamps reflect real purchases.'], ['Redeem at the counter', 'The customer shows a one-time code and your staff confirm it.']]} />
      </Reveal>
      <Reveal delay={0.15}><StampDemo /></Reveal>
    </div>
  </section>
);

const QrNfc = () => (
  <section className="band cream" id="qr">
    <div className="wrap split">
      <Reveal className="photo"><img src="/images/barista.jpg" alt="A cafe with a lit sign above the counter" loading="lazy" /></Reveal>
      <Reveal delay={0.15}>
        <span className="eyebrow">QR and NFC</span>
        <h2>Customers join from the table, in seconds</h2>
        <p className="lead muted">Print a stand for every table or write your link to an NFC tag. Both open your own loyalty page.</p>
        <p className="row"><QrCode aria-hidden /> Downloadable, printable QR designs with scan counts.</p>
        <p className="row"><Nfc aria-hidden /> One link you can write to any standard NFC tag.</p>
      </Reveal>
    </div>
  </section>
);

const Retention = () => (
  <section className="band coffee" id="retention">
    <div className="wrap split reverse">
      <Reveal>
        <span className="eyebrow">Customer retention</span>
        <h2>Know who is becoming a regular</h2>
        <p className="lead muted">See visits, stamp balances and redemptions for every member, and how many come back a second time.</p>
      </Reveal>
      <Reveal className="photo wide"><img src="/images/cups.jpg" alt="Friends touching coffee cups together over a table" loading="lazy" /></Reveal>
    </div>
  </section>
);

const Analytics = () => (
  <section className="band cream" id="analytics">
    <div className="wrap split">
      <Reveal>
        <span className="eyebrow">Sales analytics</span>
        <h2>Today's numbers before you close the shutter</h2>
        <Points items={[['Revenue, orders and average bill', 'By day, week or month.'], ['What actually sells', 'Product ranking and payment method split.'], ['Take it to your accountant', 'Export any range to CSV.']]} />
      </Reveal>
      <Reveal delay={0.15}><ChartMock /></Reveal>
    </div>
  </section>
);

const Steps = () => (
  <section className="band" id="how">
    <div className="wrap">
      <Reveal><span className="eyebrow">How LoyalBrew works</span><h2>From bill to return visit</h2></Reveal>
      <div className="steps">
        {[['Bill', 'Ring up the order and record payment.'], ['Print', 'The receipt carries a bill number and six-digit code.'], ['Collect', 'The customer scans your QR and enters the code.'], ['Return', 'A full card unlocks the reward they come back for.']].map(([title, text], i) => (
          <Reveal key={title} delay={i * 0.1}><h3>{title}</h3><p className="muted">{text}</p></Reveal>
        ))}
      </div>
    </div>
  </section>
);

/** The film plays each time the site is opened or refreshed, not on in-app navigation back home. */
let introSeen = false;

export function Home() {
  const [intro, setIntro] = useState(() => !introSeen);
  // `run` replays the hero entrance when the film closes.
  const [run, setRun] = useState(0);
  const closeIntro = useCallback(() => {
    introSeen = true;
    setIntro(false);
    setRun((n) => n + 1);
  }, []);
  const enter = (delay: number) => ({ initial: { opacity: 0, y: 30 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.9, delay, ease: [0.2, 0.7, 0.2, 1] as const } });
  return (
    <MotionConfig reducedMotion="never">
    <div className="cinema">
      <AnimatePresence>{intro && <CinematicIntro onClose={closeIntro} />}</AnimatePresence>
      <section className="hero" key={run}>
        <div className="hero-bg">
          <motion.img src="/images/pour.jpg" alt="" initial={{ scale: 1.15 }} animate={{ scale: 1 }} transition={{ duration: 2.2, ease: [0.2, 0.7, 0.2, 1] }} />
        </div>
        <BeanField />
        <div className="wrap">
          <div>
            <motion.span className="eyebrow" {...enter(0.1)}>Cafe POS and digital loyalty</motion.span>
            <HeroHeadline />
            <motion.p {...enter(0.9)}>Turn everyday cafe visits into lasting customer relationships. Manage billing, reward loyal customers and grow repeat business with one simple platform.</motion.p>
            <motion.div className="row" {...enter(1.05)}>
              <Link to="/register" className="btn gold lg">Get Started</Link>
              <Link to="/features" className="btn ghost lg">Explore Platform</Link>
            </motion.div>
          </div>
          <motion.div className="mock-wrap" {...enter(0.6)}>
            <Tilt>
              <PosMock />
              <div className="mock-float"><StampDemo /></div>
            </Tilt>
          </motion.div>
        </div>
        <span className="scroll-cue" aria-hidden />
      </section>

      <Marquee />
      <ScrollStory />

      <section className="band coffee">
        <Reveal className="wrap head-center">
          <span className="eyebrow">LoyalBrew</span>
          <h2>Hospitality first, software second</h2>
          <p className="lead muted">A cafe earns its living from people who return. LoyalBrew joins the bill you already print to a membership your guests will actually use.</p>
        </Reveal>
      </section>

      <section className="band cream">
        <div className="wrap">
          <Reveal><span className="eyebrow">The problem</span><h2>A good cup alone does not bring everyone back</h2></Reveal>
          <div className="problems">
            {[['Strangers at the counter', 'You serve hundreds of people and cannot tell a first visit from a tenth.'], ['Punch cards that vanish', 'Paper cards get lost, forgotten or stamped twice.'], ['Billing that tells you nothing', 'Receipts pile up while you guess which items and hours earn money.']].map(([title, text], i) => (
              <Reveal key={title} delay={i * 0.1}><span className="num">{i + 1}</span><h3>{title}</h3><p className="muted">{text}</p></Reveal>
            ))}
          </div>
        </div>
      </section>

      <Billing />
      <LoyaltyCards />
      <QrNfc />
      <Retention />
      <Analytics />

      <section className="band coffee">
        <div className="wrap">
          <Reveal><span className="eyebrow">Product screens</span><h2>One platform, three points of view</h2></Reveal>
          <div className="screens">
            <Reveal><figure><PosMock /><figcaption>Staff: billing and tables</figcaption></figure></Reveal>
            <Reveal delay={0.1}><figure><StampDemo /><figcaption>Customer: the stamp card</figcaption></figure></Reveal>
            <Reveal delay={0.2}><figure><ChartMock /><figcaption>Owner: sales overview</figcaption></figure></Reveal>
          </div>
        </div>
      </section>

      <section className="band cream">
        <div className="wrap">
          <Reveal className="head-center"><span className="eyebrow">Pricing</span><h2>A monthly subscription, per cafe</h2></Reveal>
          <Pricing />
        </div>
      </section>
      <section className="band cream" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <Reveal className="head-center"><span className="eyebrow">Questions</span><h2>Before you start</h2></Reveal>
          <Faqs />
        </div>
      </section>
      <FinalCta />
    </div>
    </MotionConfig>
  );
}

const Head = ({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) => (
  <header className="page-head">
    <Reveal className="wrap"><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p className="muted" style={{ maxWidth: '60ch' }}>{children}</p></Reveal>
  </header>
);

export const Features = () => (
  <>
    <Head eyebrow="Features" title="Everything between the order and the next visit">Billing, loyalty, tables, stock, staff and reports in one place.</Head>
    <Billing /><LoyaltyCards /><QrNfc /><Retention /><Analytics /><FinalCta />
  </>
);

export const HowItWorks = () => (
  <>
    <Head eyebrow="How it works" title="Set up once, then just bill">Add your menu, tables and reward. Print your QR stand. Your first stamp can be collected on the first paid bill.</Head>
    <Steps />
    <section className="band cream"><div className="wrap"><h2 className="head-center">Common questions</h2><Faqs /></div></section>
    <FinalCta />
  </>
);

export const PricingPage = () => (
  <>
    <Head eyebrow="Pricing" title="Simple monthly plans">No per-bill fees. Choose a plan by the size of your menu, team and floor.</Head>
    <section className="band cream"><div className="wrap"><Pricing /><Faqs /></div></section>
  </>
);

export const About = () => (
  <>
    <Head eyebrow="About" title="Built for independent cafes">LoyalBrew starts in Nagpur. The aim is to give a neighbourhood cafe the same membership experience a large chain has, without the large chain's budget.</Head>
    <section className="band cream">
      <div className="wrap split">
        <Reveal className="photo wide"><img src="/images/cafe-interior.jpg" alt="Inside a cafe with tables and a long counter" /></Reveal>
        <Reveal>
          <h2>What we hold to</h2>
          <Points items={[['Honest numbers', 'Reports come only from bills you recorded.'], ['Fair loyalty', 'A stamp means a paid visit, for every customer alike.'], ["Each cafe's data stays its own", 'No cafe can see another cafe’s customers or sales.']]} />
        </Reveal>
      </div>
    </section>
    <FinalCta />
  </>
);

export function Contact() {
  const [sent, setSent] = useState(false);
  const send = useAction((body: Record<string, string>) => api('/public/contact', { method: 'POST', body }), { onSuccess: () => setSent(true) });
  return (
    <>
      <Head eyebrow="Contact" title="Tell us about your cafe">We will get back to you about setup and onboarding.</Head>
      <section className="band cream">
        <div className="wrap" style={{ maxWidth: 680 }}>
          {sent ? (
            <div className="empty" role="status"><h3>Message received</h3><p>Thank you. We will be in touch.</p></div>
          ) : (
            <form className="form-grid" onSubmit={(e) => send.mutate(formValues(e))}>
              <Input label="Your name" name="name" required maxLength={80} autoComplete="name" />
              <Input label="Email" name="email" type="email" required autoComplete="email" />
              <Input label="Phone" name="phone" type="tel" maxLength={20} autoComplete="tel" />
              <Input label="Cafe name" name="cafeName" maxLength={80} />
              <Textarea label="Message" name="message" required maxLength={1500} className="full" />
              <div className="full"><button className="btn lg" disabled={send.isPending}>{send.isPending ? 'Sending…' : 'Send message'}</button></div>
            </form>
          )}
        </div>
      </section>
    </>
  );
}
