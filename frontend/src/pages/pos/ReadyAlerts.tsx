/** "Table T3 is ready" for the waiter who sent that order, on whichever staff screen they are on. */
import { AnimatePresence, motion } from 'framer-motion';
import { BellRing, Volume2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { api } from '../../api/client';
import { useAction, useApi } from '../../components/ui';
import type { CafeRef } from '../../context/session';
import { allows } from '../../layouts/Shell';
import { chime, unlockSound, useSoundReady, useWakeLock } from '../../utils/alerts';
import '../../styles/kitchen.css';

export interface Ticket {
  _id: string; orderNo: number; tableName: string; waiterName: string; status: 'new' | 'ready'; changed: boolean; createdAt: string; readyAt?: string;
  items: { productId: string; name: string; qty: number }[];
}

export const ticketPlace = (t: Ticket) => (t.tableName ? `Table ${t.tableName}` : `Counter order #${t.orderNo}`);

export function ReadyAlerts({ cafe }: { cafe: CafeRef }) {
  const enabled = allows(cafe, ['pos']);
  const query = useApi<{ tickets: Ticket[] }>(['ready'], '/cafe/kitchen/ready', { refetchInterval: 5000, refetchIntervalInBackground: true, enabled });
  const soundReady = useSoundReady();
  const tickets = query.data?.tickets ?? [];
  const known = useRef(new Set<string>());
  const waiting = tickets.length > 0;
  useWakeLock(enabled);

  useEffect(() => {
    const fresh = tickets.filter((t) => !known.current.has(t._id));
    for (const t of tickets) known.current.add(t._id);
    if (fresh.length) chime();
  }, [tickets]);
  // Keep reminding until it is picked up.
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(chime, 30_000);
    return () => clearInterval(timer);
  }, [waiting]);

  const served = useAction((id: string) => api(`/cafe/kitchen/tickets/${id}/served`, { method: 'POST' }), { refresh: ['ready'] });
  if (!enabled) return null;
  return (
    <>
      <div className="ready-stack" role="alert" aria-live="assertive">
        <AnimatePresence>
          {tickets.map((t) => (
            <motion.div key={t._id} className="ready-card" initial={{ opacity: 0, y: -30, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: 80 }}>
              <BellRing size={28} aria-hidden />
              <div className="grow">
                <strong>{ticketPlace(t)} is ready</strong>
                <span>{t.items.map((i) => `${i.qty} × ${i.name}`).join(', ')}</span>
              </div>
              <button className="btn" onClick={() => served.mutate(t._id)}>Picked up</button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      {!soundReady && (
        <button className="sound-on" onClick={() => void unlockSound().then(chime)}><Volume2 size={16} aria-hidden /> Turn on alert sound</button>
      )}
    </>
  );
}
