/** The chef's screen: oldest order first, one big button each. */
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChefHat } from 'lucide-react';
import { api } from '../../api/client';
import { Load, useAction, useApi } from '../../components/ui';
import { useWakeLock } from '../../utils/alerts';
import '../../styles/kitchen.css';
import { ticketPlace, type Ticket } from './ReadyAlerts';

const minutes = (since: string) => Math.max(0, Math.floor((Date.now() - Date.parse(since)) / 60_000));

export function KitchenPage() {
  useWakeLock(true);
  const query = useApi<{ tickets: Ticket[] }>(['kitchen'], '/cafe/kitchen/tickets', { refetchInterval: 4000, refetchIntervalInBackground: true });
  const ready = useAction((t: Ticket) => api(`/cafe/kitchen/tickets/${t._id}/ready`, { method: 'POST' }), { refresh: ['kitchen', 'ready'] });
  return (
    <div className="content">
      <Load query={query}>
        {({ tickets }) => {
          const cooking = tickets.filter((t) => t.status === 'new');
          const pickup = tickets.filter((t) => t.status === 'ready');
          return (
            <>
              {!cooking.length && (
                <div className="empty"><ChefHat size={48} aria-hidden /><h3>No orders to prepare</h3><p>New orders from the waiters appear here.</p></div>
              )}
              <div className="kitchen-grid">
                <AnimatePresence>
                  {cooking.map((t) => {
                    const age = minutes(t.createdAt);
                    return (
                      <motion.article layout key={t._id} className={`ticket ${age >= 15 ? 'late' : age >= 8 ? 'slow' : ''}`} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, y: -30 }}>
                        <header><strong>{ticketPlace(t)}</strong><span>{age} min</span></header>
                        <p className="small muted">#{t.orderNo} · {t.waiterName}{t.changed && <span className="badge bad" style={{ marginLeft: 8 }}>Changed</span>}</p>
                        <ul>{t.items.map((i) => <li key={i.productId}><b>{i.qty}×</b> {i.name}</li>)}</ul>
                        <button className="btn lg block" disabled={ready.isPending} onClick={() => ready.mutate(t)}><Check size={20} aria-hidden /> Ready</button>
                      </motion.article>
                    );
                  })}
                </AnimatePresence>
              </div>
              {pickup.length > 0 && (
                <section style={{ marginTop: 32 }}>
                  <h2>Waiting to be picked up</h2>
                  <div className="row">{pickup.map((t) => <span key={t._id} className="badge good">{ticketPlace(t)} · {t.waiterName}</span>)}</div>
                </section>
              )}
            </>
          );
        }}
      </Load>
    </div>
  );
}
