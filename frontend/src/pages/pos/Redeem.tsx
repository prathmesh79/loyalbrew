import jsQR from 'jsqr';
import { motion } from 'framer-motion';
import { Camera, Gift } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api/client';
import { Empty, Load, useAction, useApi, useToast } from '../../components/ui';
import { Page } from '../../layouts/Shell';
import { when } from '../../utils/format';

interface Lookup { title: string; description: string; stamps: number; balance: number; eligible: boolean; customer: { name: string; phone: string } }

function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const toast = useToast();
  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer: number;
    let stopped = false;
    const canvas = document.createElement('canvas');
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        timer = window.setInterval(() => {
          if (!v.videoWidth) return;
          canvas.width = v.videoWidth;
          canvas.height = v.videoHeight;
          const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
          ctx.drawImage(v, 0, 0);
          const found = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
          if (found && /^[A-Z2-9]{8}$/.test(found.data)) onCode(found.data);
        }, 300);
      } catch {
        toast('Camera is not available. Type the code instead.', true);
      }
    })();
    return () => { stopped = true; clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return <video ref={video} className="scanner" muted playsInline aria-label="Camera preview for scanning" />;
}

export function RedeemPage() {
  const [token, setToken] = useState('');
  const [found, setFound] = useState<Lookup | null>(null);
  const [done, setDone] = useState('');
  const [scanning, setScanning] = useState(false);
  const history = useApi<{ redemptions: { id: string; title: string; stamps: number; redeemedAt: string; customer: string }[] }>(['redemptions'], '/cafe/redemptions');
  const lookup = useAction((code: string) => api<Lookup>('/cafe/redemptions/lookup', { method: 'POST', body: { token: code } }), { onSuccess: setFound });
  const confirm = useAction(() => api<{ title: string }>('/cafe/redemptions/confirm', { method: 'POST', body: { token } }), {
    refresh: ['redemptions', 'dashboard', 'customers'],
    onSuccess: (d) => { setDone(d.title); setFound(null); setToken(''); },
  });
  const check = (code: string) => { setToken(code); setDone(''); setFound(null); setScanning(false); lookup.mutate(code); };
  return (
    <Page title="Redeem a reward" description="Scan the customer's reward QR or type the 8-character code.">
      <div className="cols-2">
        <section className="panel stack">
          <form className="stack" onSubmit={(e) => { e.preventDefault(); check(token); }}>
            <div className="field">
              <label htmlFor="token">Reward code</label>
              <input id="token" className="input code-input" value={token} maxLength={8} autoComplete="off"
                onChange={(e) => { setToken(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')); setFound(null); }} />
            </div>
            <div className="row">
              <button className="btn" disabled={token.length !== 8 || lookup.isPending}>Check code</button>
              <button type="button" className="btn ghost" onClick={() => setScanning(!scanning)}><Camera size={16} aria-hidden /> {scanning ? 'Stop camera' : 'Scan QR'}</button>
            </div>
          </form>
          {scanning && <Scanner onCode={check} />}
          {found && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="stack">
              <div><h2>{found.title}</h2><p className="muted">{found.description}</p></div>
              <p>{found.customer.name} · {found.customer.phone}<br />Balance {found.balance} stamps · this reward uses {found.stamps}</p>
              {found.eligible
                ? <button className="btn gold lg" onClick={() => confirm.mutate()} disabled={confirm.isPending}>Confirm redemption</button>
                : <p className="error-text" role="alert">This customer is not eligible for the reward right now.</p>}
            </motion.div>
          )}
          {done && (
            <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="empty" role="status">
              <div className="success-mark"><Gift aria-hidden /></div><h3>Redeemed</h3><p>Serve the customer their {done}.</p>
            </motion.div>
          )}
        </section>
        <section className="panel">
          <h2>Recent redemptions</h2>
          <Load query={history}>
            {(d) => !d.redemptions.length ? <Empty title="None yet" /> : (
              <div className="table-wrap"><table className="data">
                <thead><tr><th>Reward</th><th>Customer</th><th>When</th></tr></thead>
                <tbody>{d.redemptions.map((r) => <tr key={r.id}><td>{r.title}</td><td>{r.customer}</td><td>{when(r.redeemedAt)}</td></tr>)}</tbody>
              </table></div>
            )}
          </Load>
        </section>
      </div>
    </Page>
  );
}
