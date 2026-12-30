import { motion } from 'framer-motion';
import { reducedMotion } from '../../utils/motion';
import { Coffee, Gift } from 'lucide-react';
import type { ReactNode } from 'react';

export function StampCard({ balance, size, fresh = 0 }: { balance: number; size: number; fresh?: number }) {
  const filled = Math.min(balance, size);
  return (
    <>
      <div className="stamps" role="img" aria-label={`${filled} of ${size} stamps collected`}>
        {Array.from({ length: size }, (_, i) => {
          const on = i < filled;
          const isNew = on && i >= filled - fresh;
          return (
            <motion.span key={`${i}-${on}`} className={`slot ${on ? 'on' : ''}`}
              initial={isNew ? { scale: 2.4, opacity: 0, rotate: -40 } : { scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 260, damping: 16, delay: isNew ? 0.5 + (i - (filled - fresh)) * 0.25 : i * 0.04 }}>
              {on ? <Coffee size={20} aria-hidden /> : i + 1}
            </motion.span>
          );
        })}
      </div>
      <div className="progress" role="progressbar" aria-valuenow={filled} aria-valuemin={0} aria-valuemax={size} aria-label="Card progress">
        <motion.i initial={{ width: 0 }} animate={{ width: `${(filled / size) * 100}%` }} transition={{ duration: 0.9, ease: [0.2, 0.7, 0.2, 1] }} />
      </div>
    </>
  );
}

export function Celebrate({ title, text, onClose, children }: { title: string; text: ReactNode; onClose: () => void; children?: ReactNode }) {
  const reduced = reducedMotion;
  return (
    <motion.div className="celebrate" role="dialog" aria-modal="true" aria-label={title} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      {!reduced && Array.from({ length: 28 }, (_, i) => {
        const angle = (i / 28) * Math.PI * 2;
        const reach = 140 + (i % 4) * 55;
        return <motion.span key={i} className="bean" aria-hidden initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }} animate={{ x: Math.cos(angle) * reach, y: Math.sin(angle) * reach + 90, opacity: 0, rotate: 260 }} transition={{ duration: 1.6, ease: 'easeOut', delay: 0.15 }} />;
      })}
      <div>
        <motion.div className="medal" initial={{ scale: 0, rotate: -90 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 180 }}><Gift size={48} aria-hidden /></motion.div>
        <h2 style={{ fontSize: '2rem' }}>{title}</h2>
        <p className="muted">{text}</p>
        {children}
        <button className="btn gold lg" autoFocus onClick={onClose}>Continue</button>
      </div>
    </motion.div>
  );
}
