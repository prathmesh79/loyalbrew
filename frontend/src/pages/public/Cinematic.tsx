/** Landing-page motion: bean field, 3D headline, tilting mockups and the scroll-driven story. */
import { AnimatePresence, motion, useMotionValue, useMotionValueEvent, useScroll, useSpring, useTransform } from 'framer-motion';
import { Coffee, Gift } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import '../../styles/cinematic.css';

/** Coffee beans drifting at three depths; they lean away from the pointer. Pauses when off screen. */
export function BeanField() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let width = 0, height = 0, frame = 0, visible = true;
    const pointer = { x: 0, y: 0 };
    const eased = { x: 0, y: 0 };
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    resize();
    const beans = Array.from({ length: window.innerWidth < 700 ? 18 : 42 }, () => {
      const depth = 0.3 + Math.random() * 0.7;
      return { x: Math.random(), y: Math.random(), depth, size: 4 + depth * 11, spin: Math.random() * 6.28, turn: (Math.random() - 0.5) * 0.012 };
    });
    const draw = () => {
      frame = requestAnimationFrame(draw);
      if (!visible) return;
      ctx.clearRect(0, 0, width, height);
      eased.x += (pointer.x - eased.x) * 0.04;
      eased.y += (pointer.y - eased.y) * 0.04;
      for (const b of beans) {
        b.y -= 0.0003 + b.depth * 0.0005;
        b.spin += b.turn;
        if (b.y < -0.05) { b.y = 1.05; b.x = Math.random(); }
        ctx.save();
        ctx.translate(b.x * width - eased.x * b.depth * 50, b.y * height - eased.y * b.depth * 35);
        ctx.rotate(b.spin);
        ctx.globalAlpha = 0.12 + b.depth * 0.45;
        ctx.fillStyle = '#b9854b';
        ctx.beginPath();
        ctx.ellipse(0, 0, b.size * 0.68, b.size, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#211914';
        ctx.lineWidth = b.size * 0.18;
        ctx.beginPath();
        ctx.moveTo(0, -b.size * 0.85);
        ctx.bezierCurveTo(b.size * 0.4, -b.size * 0.3, -b.size * 0.4, b.size * 0.3, 0, b.size * 0.85);
        ctx.stroke();
        ctx.restore();
      }
    };
    const move = (e: globalThis.PointerEvent) => { pointer.x = e.clientX / window.innerWidth - 0.5; pointer.y = e.clientY / window.innerHeight - 0.5; };
    const watcher = new IntersectionObserver(([entry]) => { visible = Boolean(entry?.isIntersecting); });
    watcher.observe(canvas);
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('resize', resize);
    draw();
    return () => { cancelAnimationFrame(frame); watcher.disconnect(); window.removeEventListener('pointermove', move); window.removeEventListener('resize', resize); };
  }, []);
  return <canvas ref={ref} className="bean-field" aria-hidden />;
}

/** Words rise and rotate into place one after another. */
export function HeroHeadline() {
  const word = (text: string, i: number, gold = false) => (
    <span className="word-mask" key={text + i}>
      <motion.span className={gold ? 'word gold-shine' : 'word'} initial={{ y: '110%', rotateX: -80, opacity: 0 }} animate={{ y: 0, rotateX: 0, opacity: 1 }} transition={{ delay: 0.25 + i * 0.13, duration: 0.9, ease: [0.16, 1, 0.3, 1] }}>
        {text}
      </motion.span>
    </span>
  );
  return (
    <h1 aria-label="Every Bill Brings Them Back.">
      <span aria-hidden>
        <span className="line">{['Every', 'Bill'].map((w, i) => word(w, i))}</span>
        <em className="line">{['Brings', 'Them', 'Back.'].map((w, i) => word(w, i + 2, true))}</em>
      </span>
    </h1>
  );
}

/** Leans toward the pointer in 3D. */
export function Tilt({ children }: { children: ReactNode }) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotateY = useSpring(useTransform(x, [-0.5, 0.5], [-12, 8]), { stiffness: 90, damping: 14 });
  const rotateX = useSpring(useTransform(y, [-0.5, 0.5], [9, -7]), { stiffness: 90, damping: 14 });
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    x.set((e.clientX - box.left) / box.width - 0.5);
    y.set((e.clientY - box.top) / box.height - 0.5);
  };
  return (
    <div className="tilt" onPointerMove={move} onPointerLeave={() => { x.set(0); y.set(0); }}>
      <motion.div style={{ rotateX, rotateY }}>{children}</motion.div>
    </div>
  );
}

export const Marquee = () => (
  <div className="marquee" aria-hidden>
    <div>
      {[0, 1].map((copy) => ['Counter billing', 'Table tabs', 'Digital stamp cards', 'QR stands', 'NFC tap', 'Rewards', 'Sales reports', '58 & 80 mm receipts'].map((t) => (
        <span key={copy + t}><Coffee size={16} />{t}</span>
      )))}
    </div>
  </div>
);

const STAGES = [
  ['Ring up the order', 'Tap the items. Prices and GST add up as you go.'],
  ['Print the receipt', 'Every paid bill carries its own single-use code.'],
  ['The stamp lands', 'Your customer enters the code and watches the card fill.'],
  ['They come back', 'A full card unlocks a reward worth returning for.'],
] as const;

function Scene({ stage }: { stage: number }) {
  return (
    <div className="scene">
      <div className="scene-glow" />
      <AnimatePresence mode="wait">
        {stage < 2 ? (
          <motion.div key="paper" className="slip" initial={{ opacity: 0, y: 80, rotate: -6 }} animate={{ opacity: 1, y: 0, rotate: stage ? 0 : -3 }} exit={{ opacity: 0, y: -90, rotate: 8 }} transition={{ duration: 0.45 }}>
            <strong>{stage ? 'Receipt' : 'New order'}</strong>
            {[['Cappuccino × 2', '₹360'], ['Butter croissant', '₹140'], ['GST 5%', '₹25']].map(([name, price], i) => (
              <motion.div key={name} className="slip-line" initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.25 + i * 0.18 }}><span>{name}</span><span>{price}</span></motion.div>
            ))}
            <div className="slip-line total"><span>Total</span><span>₹525</span></div>
            {stage === 1 && (
              <motion.div className="slip-code" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} transition={{ duration: 0.6 }}>
                <span>Sample loyalty code</span><b>{'482917'.split('').map((d, i) => <motion.i key={i} initial={{ opacity: 0, y: -14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 + i * 0.09 }}>{d}</motion.i>)}</b>
              </motion.div>
            )}
          </motion.div>
        ) : stage === 2 ? (
          <motion.div key="card" className="stampcard-demo pass" initial={{ opacity: 0, rotateY: 90 }} animate={{ opacity: 1, rotateY: 0 }} exit={{ opacity: 0, scale: 0.8 }} transition={{ duration: 0.5 }}>
            <span className="eyebrow">Sample card</span>
            <div className="stamps">
              {Array.from({ length: 10 }, (_, i) => (
                <motion.span key={i} className="slot on" initial={{ scale: 3, opacity: 0, rotate: -60 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} transition={{ delay: 0.3 + i * 0.12, type: 'spring', stiffness: 300, damping: 17 }}><Coffee size={18} /></motion.span>
              ))}
            </div>
            <strong>10 of 10 stamps collected</strong>
          </motion.div>
        ) : (
          <motion.div key="reward" className="prize" initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ type: 'spring', stiffness: 160 }}>
            {Array.from({ length: 24 }, (_, i) => (
              <motion.span key={i} className="spark" initial={{ x: 0, y: 0, opacity: 1 }} animate={{ x: Math.cos((i / 24) * 6.28) * (110 + (i % 3) * 45), y: Math.sin((i / 24) * 6.28) * (110 + (i % 3) * 45), opacity: 0 }} transition={{ duration: 1.3, delay: 0.15, ease: 'easeOut' }} />
            ))}
            <motion.div className="prize-medal" animate={{ y: [0, -12, 0] }} transition={{ repeat: Infinity, duration: 3 }}><Gift size={64} /></motion.div>
            <h3>A cappuccino on the house</h3>
            <p>Reward unlocked</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Pinned for four screens of scrolling; each quarter plays one stage. */
export function ScrollStory() {
  const ref = useRef<HTMLElement>(null);
  const [stage, setStage] = useState(0);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  useMotionValueEvent(scrollYProgress, 'change', (v) => setStage(Math.min(3, Math.max(0, Math.floor(v * 4)))));

  return (
    <section ref={ref} className="story" aria-label="From bill to return visit">
      <div className="story-pin">
        <motion.div className="story-bar" style={{ scaleX: scrollYProgress }} />
        <div className="wrap story-grid">
          <div>
            <span className="eyebrow">Scroll to brew a regular</span>
            <ol className="story-steps">
              {STAGES.map(([title, text], i) => (
                <li key={title} className={i === stage ? 'on' : ''}>
                  <span>{String(i + 1).padStart(2, '0')}</span>
                  <div><h3>{title}</h3><p>{text}</p></div>
                </li>
              ))}
            </ol>
          </div>
          <Scene stage={stage} />
        </div>
      </div>
    </section>
  );
}
