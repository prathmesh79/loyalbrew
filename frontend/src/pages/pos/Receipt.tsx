import QRCode from 'qrcode';
import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Load, PrintPortal, useApi } from '../../components/ui';
import { inr, when } from '../../utils/format';

export interface ReceiptData {
  cafe: { name: string; slug: string; address: string; city: string; phone: string; gstin: string; logoUrl: string; footer: string; width: 58 | 80 };
  order: {
    _id: string; orderNo: number; status: string; type: string; tableName: string; paymentMethod: string; paidAt?: string; createdAt: string;
    subtotal: number; discount: number; tax: number; total: number; pricesIncludeTax: boolean;
    items: { productId: string; name: string; qty: number; price: number; gross: number; taxBps: number; tax: number }[];
  };
  otp: { code: string | null; status: string; expiresAt: string; validHours: number } | null;
}

function Paper({ data, width, qr }: { data: ReceiptData; width: 58 | 80; qr: string }) {
  const { cafe, order, otp } = data;
  return (
    <div className={`receipt ${width === 58 ? 'w58' : ''}`}>
      {cafe.logoUrl && <img className="logo-img" src={cafe.logoUrl} alt="" />}
      <h2>{cafe.name}</h2>
      <div className="c">{[cafe.address, cafe.city].filter(Boolean).join(', ')}</div>
      {cafe.phone && <div className="c">{cafe.phone}</div>}
      {cafe.gstin && <div className="c">GSTIN {cafe.gstin}</div>}
      <hr />
      <table><tbody>
        <tr><td>Bill no.</td><td className="big">{order.orderNo}</td></tr>
        <tr><td>Date</td><td>{when(order.paidAt ?? order.createdAt)}</td></tr>
        <tr><td>Type</td><td>{order.type === 'dine_in' ? `Table ${order.tableName}` : 'Counter'}</td></tr>
      </tbody></table>
      {order.status !== 'paid' && <div className="c big">{order.status === 'open' ? 'PAYMENT PENDING' : order.status.toUpperCase()}</div>}
      <hr />
      <table><tbody>
        {order.items.map((i) => <tr key={i.productId}><td>{i.name}<br />{i.qty} × {inr(i.price)}</td><td>{inr(i.gross)}</td></tr>)}
      </tbody></table>
      <hr />
      <table><tbody>
        <tr><td>Subtotal</td><td>{inr(order.subtotal)}</td></tr>
        {order.discount > 0 && <tr><td>Discount</td><td>-{inr(order.discount)}</td></tr>}
        {cafe.gstin ? (
          <>
            <tr><td>CGST{order.pricesIncludeTax ? ' (included)' : ''}</td><td>{inr(Math.ceil(order.tax / 2))}</td></tr>
            <tr><td>SGST{order.pricesIncludeTax ? ' (included)' : ''}</td><td>{inr(Math.floor(order.tax / 2))}</td></tr>
          </>
        ) : <tr><td>{order.pricesIncludeTax ? 'GST (included)' : 'GST'}</td><td>{inr(order.tax)}</td></tr>}
        <tr className="big"><td>Total</td><td>{inr(order.total)}</td></tr>
        {order.status === 'paid' && <tr><td>Paid by</td><td>{order.paymentMethod.toUpperCase()}</td></tr>}
      </tbody></table>
      {otp?.code && (
        <>
          <hr />
          <div className="c">Collect your loyalty stamp</div>
          <div className="c otp">{otp.code}</div>
          <div className="c">Bill no. {order.orderNo} · {otp.status === 'pending' ? `works after payment, for ${otp.validHours} hours` : `valid till ${when(otp.expiresAt)}`}</div>
          {qr && <img className="qr" src={qr} alt="QR code for the loyalty page" />}
          <div className="c">Scan, sign in, enter the code.</div>
        </>
      )}
      <hr />
      <div className="c">{cafe.footer}</div>
    </div>
  );
}

export function Receipt({ orderId, noPrintButton, autoPrint }: { orderId: string; noPrintButton?: boolean; autoPrint?: boolean }) {
  const query = useApi<ReceiptData>(['receipt'], `/cafe/orders/${orderId}/receipt`);
  // Waits for fresh data, so an edited order never prints its old version.
  const fresh = Boolean(query.data) && !query.isFetching;
  const [width, setWidth] = useState<58 | 80>();
  const [qr, setQr] = useState('');
  // The QR image is drawn after the data arrives; printing waits for it too.
  const complete = fresh && (!query.data?.otp?.code || qr !== '');
  useEffect(() => {
    if (!autoPrint || !complete) return;
    const timer = setTimeout(() => window.print(), 300);
    return () => clearTimeout(timer);
  }, [autoPrint, complete]);
  const slug = query.data?.cafe.slug;
  const orderNo = query.data?.order.orderNo;
  useEffect(() => {
    if (slug) void QRCode.toDataURL(`${window.location.origin}/loyalty/${slug}/verify-bill?bill=${orderNo}`, { margin: 0, width: 240 }).then(setQr);
  }, [slug, orderNo]);
  return (
    <Load query={query}>
      {(data) => {
        const w = width ?? data.cafe.width;
        return (
          <div className="stack">
            <div className="row between">
              <div className="segmented" role="group" aria-label="Paper width">
                {([58, 80] as const).map((n) => <button key={n} aria-pressed={w === n} onClick={() => setWidth(n)} style={{ padding: '0 16px' }}>{n} mm</button>)}
              </div>
              {!noPrintButton && <button className="btn" onClick={() => window.print()}><Printer size={16} aria-hidden /> Print receipt</button>}
            </div>
            <div className="receipt-preview"><Paper data={data} width={w} qr={qr} /></div>
            <PrintPortal size={`${w}mm auto`}><Paper data={data} width={w} qr={qr} /></PrintPortal>
          </div>
        );
      }}
    </Load>
  );
}
