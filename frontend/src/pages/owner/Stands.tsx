import QRCode from 'qrcode';
import { Copy, Download, Nfc, Plus, Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { Empty, formValues, Input, Load, Modal, PrintPortal, Select, useAction, useApi, useToast } from '../../components/ui';
import type { CafeRef } from '../../context/session';
import { Page } from '../../layouts/Shell';
import { when } from '../../utils/format';

interface Stand { _id: string; code: string; label: string; kind: 'qr' | 'nfc'; active: boolean; scans: number; lastScanAt?: string; url: string }

const qrOf = (url: string) => QRCode.toDataURL(url, { width: 1000, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#211914', light: '#ffffff' } });

function Card({ cafe, stand, qr }: { cafe: CafeRef; stand: Stand; qr: string }) {
  return (
    <div style={{ width: '105mm', height: '148mm', margin: '0 auto', background: '#211914', color: '#f7f3ec', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', padding: '10mm 8mm', textAlign: 'center', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}>
      <div><div style={{ letterSpacing: '0.2em', fontSize: 11, color: '#d6ac70' }}>LOYALTY CARD</div><div style={{ fontFamily: 'var(--serif)', fontSize: 28 }}>{cafe.name}</div></div>
      <img src={qr} alt={`QR code for ${stand.label}`} style={{ width: '66mm', borderRadius: 4 }} />
      <div><div style={{ fontFamily: 'var(--serif)', fontSize: 20, color: '#d6ac70' }}>Scan. Collect. Return.</div><div style={{ fontSize: 12 }}>Enter the code from your bill to earn a stamp.</div></div>
      <div style={{ fontSize: 9, opacity: 0.7 }}>LoyalBrew · stand {stand.code}</div>
    </div>
  );
}

function StandModal({ cafe, stand, onClose }: { cafe: CafeRef; stand: Stand; onClose: () => void }) {
  const [qr, setQr] = useState('');
  const toast = useToast();
  useEffect(() => void qrOf(stand.url).then(setQr), [stand.url]);
  const options = { refresh: ['stands'], onSuccess: onClose };
  const save = useAction((body: object) => api(`/cafe/qr-stands/${stand._id}`, { method: 'PATCH', body }), { ...options, success: 'Stand saved' });
  const remove = useAction(() => api(`/cafe/qr-stands/${stand._id}`, { method: 'DELETE' }), { ...options, success: 'Stand removed' });
  const writeNfc = async () => {
    try {
      const Reader = (window as unknown as { NDEFReader: new () => { write(m: object): Promise<void> } }).NDEFReader;
      toast('Hold an NFC tag to the back of the device');
      await new Reader().write({ records: [{ recordType: 'url', data: stand.url }] });
      toast('Tag written');
    } catch (e) {
      toast(`Could not write the tag: ${(e as Error).message}`, true);
    }
  };
  return (
    <Modal title={stand.label} onClose={onClose}>
      <div className="stack">
        {qr && <div style={{ overflow: 'auto', zoom: 0.8 }}><Card cafe={cafe} stand={stand} qr={qr} /></div>}
        <div className="row">
          <button className="btn" onClick={() => window.print()}><Printer size={16} aria-hidden /> Print stand</button>
          <a className="btn ghost" href={qr} download={`${cafe.slug}-${stand.code}.png`}><Download size={16} aria-hidden /> Download QR</a>
          <button className="btn ghost" onClick={() => navigator.clipboard.writeText(stand.url).then(() => toast('Link copied'), () => toast('Copy failed', true))}><Copy size={16} aria-hidden /> Copy link</button>
          {'NDEFReader' in window && <button className="btn ghost" onClick={writeNfc}><Nfc size={16} aria-hidden /> Write NFC tag</button>}
        </div>
        <p className="small muted" style={{ wordBreak: 'break-all' }}>{stand.url}</p>
        {!('NDEFReader' in window) && stand.kind === 'nfc' && <p className="small">This browser cannot write tags. Copy the link and write it as a URL record with an NFC writer app, or open this page in Chrome on Android.</p>}
        <form className="form-grid" onSubmit={(e) => { const v = formValues(e); save.mutate({ label: v.label, kind: v.kind, active: v.active === 'true' }); }}>
          <Input label="Label" name="label" required maxLength={40} defaultValue={stand.label} />
          <Select label="Type" name="kind" defaultValue={stand.kind}><option value="qr">QR stand</option><option value="nfc">NFC tag</option></Select>
          <Select label="Scan counting" name="active" defaultValue={String(stand.active)}><option value="true">On</option><option value="false">Off</option></Select>
          <div className="full row between"><button className="btn" disabled={save.isPending}>Save</button>
            <button type="button" className="btn ghost" onClick={() => window.confirm(`Remove ${stand.label}?`) && remove.mutate()}>Remove</button></div>
        </form>
      </div>
      {qr && <PrintPortal size="A6"><Card cafe={cafe} stand={stand} qr={qr} /></PrintPortal>}
    </Modal>
  );
}

export function Stands({ cafe }: { cafe: CafeRef }) {
  const query = useApi<{ stands: Stand[]; url: string }>(['stands'], '/cafe/qr-stands');
  const [selected, setSelected] = useState<Stand | null>(null);
  const [adding, setAdding] = useState(false);
  const create = useAction((body: Record<string, string>) => api<{ stand: Stand }>('/cafe/qr-stands', { method: 'POST', body }), {
    refresh: ['stands'], onSuccess: (d) => { setAdding(false); setSelected(d.stand); },
  });
  return (
    <Page title="QR & NFC" description="Every stand opens your loyalty page. Scanning never awards a stamp." actions={<button className="btn" onClick={() => setAdding(true)}><Plus size={16} aria-hidden /> New stand</button>}>
      <div className="panel">
        <Load query={query}>
          {(d) => (
            <>
              <p className="small">Loyalty page: <a href={d.url} target="_blank" rel="noreferrer">{d.url}</a></p>
              {!d.stands.length ? <Empty title="No stands yet" /> : (
                <div className="table-wrap"><table className="data">
                  <thead><tr><th>Stand</th><th>ID</th><th>Type</th><th className="num">Scans</th><th>Last scan</th><th><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>{d.stands.map((s) => (
                    <tr key={s._id}><td><strong>{s.label}</strong></td><td><code>{s.code}</code></td><td>{s.kind.toUpperCase()}</td><td className="num">{s.scans}</td><td>{when(s.lastScanAt)}</td>
                      <td className="num"><button className="btn ghost sm" onClick={() => setSelected(s)}>Open</button></td></tr>
                  ))}</tbody>
                </table></div>
              )}
            </>
          )}
        </Load>
      </div>
      {adding && (
        <Modal title="New stand" onClose={() => setAdding(false)}>
          <form className="stack" onSubmit={(e) => create.mutate(formValues(e))}>
            <Input label="Label" name="label" required maxLength={40} placeholder="Table 3, Window bar" />
            <Select label="Type" name="kind"><option value="qr">QR stand</option><option value="nfc">NFC tag</option></Select>
            <button className="btn" disabled={create.isPending}>Create</button>
          </form>
        </Modal>
      )}
      {selected && <StandModal cafe={cafe} stand={selected} onClose={() => setSelected(null)} />}
    </Page>
  );
}
