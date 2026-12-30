import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { Banknote, Check, ChefHat, Coffee, CreditCard, Printer, Smartphone, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import { Empty, Modal, Skeleton, useAction, useApi, useToast } from '../../components/ui';
import type { CafeRef } from '../../context/session';
import { allows } from '../../layouts/Shell';
import { inr, toPaise } from '../../utils/format';
import { Receipt } from './Receipt';

export interface Product { _id: string; categoryId: string; name: string; description: string; imageUrl: string; price: number; taxBps: number; available: boolean; active: boolean; trackStock: boolean; stock: number; lowStockAt: number }
export interface Category { _id: string; name: string; description: string; sortOrder: number; active: boolean }
export interface TableInfo { _id: string; name: string; capacity: number; status: 'available' | 'occupied'; order: { _id: string; orderNo: number; total: number; items: number; since: string } | null }
export interface Order {
  _id: string; orderNo: number; type: 'counter' | 'dine_in'; status: string; tableId: string | null; tableName: string;
  items: { productId: string; name: string; price: number; taxBps: number; qty: number; total: number; sentQty: number }[];
  discountType: 'none' | 'percent' | 'flat'; discountValue: number; subtotal: number; discount: number; tax: number; total: number;
  note: string; createdAt: string; paymentMethod: string; pricesIncludeTax: boolean; closedReason: string;
}

interface Line { productId: string; name: string; price: number; taxBps: number; qty: number }
type Method = 'cash' | 'upi' | 'card';
const METHODS = [['cash', 'Cash', Banknote], ['upi', 'UPI', Smartphone], ['card', 'Card', CreditCard]] as const;

const signature = (o: Order) => `${o.total}|${o.items.map((i) => `${i.productId}x${i.qty}`).join()}`;

/** Preview only. The server recalculates and its total is the one charged. */
function preview(lines: Line[], type: string, value: number, inclusive: boolean) {
  const subtotal = lines.reduce((a, l) => a + l.price * l.qty, 0);
  const discount = type === 'percent' ? Math.round((subtotal * Math.min(value, 100)) / 100) : type === 'flat' ? Math.min(value, subtotal) : 0;
  const factor = subtotal ? (subtotal - discount) / subtotal : 0;
  const tax = lines.reduce((a, l) => {
    const net = l.price * l.qty * factor;
    return a + (inclusive ? net - (net * 10000) / (10000 + l.taxBps) : (net * l.taxBps) / 10000);
  }, 0);
  return { subtotal, discount, tax: Math.round(tax), total: Math.round(subtotal - discount + (inclusive ? 0 : tax)) };
}

export function Pos({ cafe }: { cafe: CafeRef }) {
  const client = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const categories = useApi<{ categories: Category[] }>(['categories'], '/cafe/categories');
  const products = useApi<{ products: Product[] }>(['products'], '/cafe/products');
  const tables = useApi<{ tables: TableInfo[] }>(['tables'], '/cafe/tables', { refetchInterval: 20_000 });
  const profile = useApi<{ cafe: { settings: { pricesIncludeTax: boolean } } }>(['profile'], '/cafe/profile');

  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [current, setCurrent] = useState<Order | null>(null);
  const [type, setType] = useState<'counter' | 'dine_in'>('counter');
  const [tableId, setTableId] = useState('');
  const [discountType, setDiscountType] = useState<'none' | 'percent' | 'flat'>('none');
  const [discount, setDiscount] = useState('');
  const [dirty, setDirty] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [confirming, setConfirming] = useState<Method | null>(null);
  const [tendered, setTendered] = useState('');
  const [receiptFor, setReceiptFor] = useState<{ id: string; orderNo: number; paid: number | null } | null>(null);
  const loaded = useRef('');

  const value = discountType === 'flat' ? toPaise(discount) : Number(discount || 0);
  const inclusive = current?.pricesIncludeTax ?? profile.data?.cafe.settings.pricesIncludeTax ?? false;
  const totals = dirty || !current ? preview(lines, discountType, value, inclusive) : current;
  const count = lines.reduce((a, l) => a + l.qty, 0);
  const change = toPaise(tendered) - totals.total;

  function load(order: Order | null, table = '') {
    setCurrent(order);
    setLines(order?.items.map(({ total: _total, ...i }) => i) ?? []);
    setType(order?.type ?? (table ? 'dine_in' : 'counter'));
    setTableId(order?.tableId ?? table);
    setDiscountType(order?.discountType ?? 'none');
    setDiscount(order && order.discountType !== 'none' ? String(order.discountType === 'flat' ? order.discountValue / 100 : order.discountValue) : '');
    setDirty(false);
    setConfirming(null);
    setTendered('');
  }
  const openOrder = (id: string) => api<{ order: Order }>(`/cafe/orders/${id}`).then((d) => load(d.order)).catch((e) => toast(e.message, true));

  // Deep links: ?order=ID reopens a tab, ?table=ID starts one.
  const orderParam = params.get('order');
  const tableParam = params.get('table');
  useEffect(() => {
    const key = `${orderParam}|${tableParam}`;
    if ((!orderParam && !tableParam) || loaded.current === key) return;
    loaded.current = key;
    if (orderParam) void openOrder(orderParam);
    else load(null, tableParam!);
    setParams({}, { replace: true });
  }, [orderParam, tableParam]);

  const edit = (next: Line[]) => { setLines(next); setDirty(true); setConfirming(null); };
  const add = (p: Product) => {
    const found = lines.find((l) => l.productId === p._id);
    edit(found ? lines.map((l) => (l === found ? { ...l, qty: l.qty + 1 } : l)) : [...lines, { productId: p._id, name: p.name, price: p.price, taxBps: p.taxBps, qty: 1 }]);
  };
  const setQty = (id: string, qty: number) => edit(qty < 1 ? lines.filter((l) => l.productId !== id) : lines.map((l) => (l.productId === id ? { ...l, qty: Math.min(qty, 200) } : l)));

  const refresh = () => ['orders', 'tables', 'products', 'dashboard', 'notifications', 'receipt'].forEach((k) => void client.invalidateQueries({ queryKey: [k] }));

  async function saveOrder() {
    if (current && !dirty) return current;
    const body = {
      type, tableId: type === 'dine_in' ? tableId : null,
      items: lines.map((l) => ({ productId: l.productId, qty: l.qty })),
      discountType: value > 0 ? discountType : 'none', discountValue: value > 0 ? value : 0,
    };
    const res = await api<{ order: Order }>(current ? `/cafe/orders/${current._id}` : '/cafe/orders', { method: current ? 'PUT' : 'POST', body });
    load(res.order);
    refresh();
    return res.order;
  }
  // Items on screen that the kitchen has not been told about yet.
  const unsent = lines.reduce((n, l) => n + Math.max(0, l.qty - (current?.items.find((i) => i.productId === l.productId)?.sentQty ?? 0)), 0);
  const send = useAction(async () => {
    const order = await saveOrder();
    return (await api<{ order: Order }>(`/cafe/orders/${order._id}/kitchen`, { method: 'POST' })).order;
  }, {
    onSuccess: (order) => {
      toast(`Sent to kitchen: ${order.tableName ? `table ${order.tableName}` : `order #${order.orderNo}`}`);
      // A waiter moves on to the next table; a counter order stays for payment.
      load(order.type === 'dine_in' ? null : order);
      setSheet(false);
      refresh();
    },
  });
  const toKitchen = () => (
    <button className="btn ghost" disabled={!ready || !unsent} onClick={() => send.mutate()}>
      <ChefHat size={18} aria-hidden /> {send.isPending ? 'Sending…' : unsent || !lines.length ? `Send to kitchen${unsent ? ` (${unsent})` : ''}` : 'Kitchen has this order'}
    </button>
  );
  // The second tap on the confirm button is the cashier's statement that the money arrived.
  const pay = useAction(async (method: Method) => {
    const shown = totals.total;
    const order = await saveOrder();
    if (order.total !== shown) throw new Error(`The total is now ${inr(order.total)}. Please check and confirm again.`);
    await api(`/cafe/orders/${order._id}/pay`, { method: 'POST', body: { method, confirmed: true, expectedTotal: order.total } });
    return order;
  }, {
    onSuccess: (order) => {
      setReceiptFor({ id: order._id, orderNo: order.orderNo, paid: order.total });
      load(null);
      setSheet(false);
      refresh();
    },
  });

  /** Moves between tables and the counter. Unsaved items are saved to their table first, never dropped. */
  const switchTo = useAction(async (target: TableInfo | 'counter' | 'table') => {
    const table = typeof target === 'object' ? target : null;
    if (table && table._id === tableId && type === 'dine_in') return;
    if (current) {
      if (dirty) {
        if (!lines.length) throw new Error('Add an item first, or cancel this order from Orders');
        toast(`Order #${(await saveOrder()).orderNo} saved`);
      }
    } else if (table?.order && lines.length) {
      if (!(type === 'dine_in' && tableId)) throw new Error(`${table.name} already has an order. Pick a free table for these items, or clear them.`);
      toast(`Order #${(await saveOrder()).orderNo} saved`);
    } else if (!table?.order) {
      // a new bill: the items travel with the choice of counter or free table
      setType(table || target === 'table' ? 'dine_in' : 'counter');
      setTableId(table?._id ?? '');
      setConfirming(null);
      return;
    }
    if (table?.order) return openOrder(table.order._id);
    load(null, table?._id ?? '');
    if (target === 'table') setType('dine_in');
  });

  // The bill is printed first, then paid. Changing the items means printing again.
  const printBill = useAction(async () => {
    const order = await saveOrder();
    sessionStorage.setItem(`lb.printed.${order._id}`, signature(order));
    return order;
  }, { onSuccess: (o) => setReceiptFor({ id: o._id, orderNo: o.orderNo, paid: null }) });
  const printed = Boolean(current) && !dirty && sessionStorage.getItem(`lb.printed.${current!._id}`) === signature(current!);

  const ready = !switchTo.isPending && !printBill.isPending && lines.length > 0 && (type === 'counter' || Boolean(tableId)) && !pay.isPending && !send.isPending;
  const visible = useMemo(() => (products.data?.products ?? []).filter((p) =>
    p.active && (category === 'all' || p.categoryId === category) && p.name.toLowerCase().includes(search.trim().toLowerCase())), [products.data, category, search]);

  return (
    <div className="pos">
      <div className="pos-rail" role="group" aria-label="Product categories">
        <button aria-pressed={category === 'all'} onClick={() => setCategory('all')}>All items</button>
        {categories.data?.categories.filter((c) => c.active).map((c) => (
          <button key={c._id} aria-pressed={category === c._id} onClick={() => setCategory(c._id)}>{c.name}</button>
        ))}
      </div>

      <div className="pos-menu">
        <input className="input" type="search" placeholder="Search products" aria-label="Search products" value={search} onChange={(e) => setSearch(e.target.value)} />
        {products.isPending ? <Skeleton /> : products.error ? <Empty title="Could not load products"><p>{products.error.message}</p></Empty> : !visible.length ? (
          <Empty title="No products here"><p>{products.data.products.length ? 'Try another category or search.' : 'Add products to start billing.'}</p></Empty>
        ) : (
          <div className="pos-grid">
            {visible.map((p) => {
              const inCart = lines.find((l) => l.productId === p._id)?.qty;
              const soldOut = !p.available || (p.trackStock && p.stock <= 0);
              return (
                <motion.button key={p._id} className="product" disabled={soldOut} onClick={() => add(p)} whileTap={{ scale: 0.96 }}>
                  {p.imageUrl ? <img src={p.imageUrl} alt="" loading="lazy" /> : <div className="noimg"><Coffee aria-hidden /></div>}
                  <span>{p.name}</span>
                  <b>{soldOut ? 'Unavailable' : inr(p.price)}</b>
                  {inCart && <motion.em key={inCart} initial={{ scale: 1.6 }} animate={{ scale: 1 }}>{inCart}</motion.em>}
                </motion.button>
              );
            })}
          </div>
        )}
      </div>

      <aside className={`cart ${sheet ? 'open' : ''}`} aria-label="Current order">
        <button className="cart-toggle" onClick={() => setSheet(!sheet)} aria-expanded={sheet}>
          <span>{count} item{count === 1 ? '' : 's'} · {inr(totals.total)}</span><span>{sheet ? 'Hide' : 'View bill'}</span>
        </button>
        <div className="cart-head">
          <div className="row between" style={{ flexWrap: 'nowrap' }}>
            <div className="segmented grow" role="group" aria-label="Order type">
              <button aria-pressed={type === 'counter'} disabled={switchTo.isPending} onClick={() => type !== 'counter' && switchTo.mutate('counter')}>Counter</button>
              <button aria-pressed={type === 'dine_in'} disabled={switchTo.isPending} onClick={() => type !== 'dine_in' && switchTo.mutate('table')}>Table</button>
            </div>
            {(current || lines.length > 0) && <button className="btn ghost sm" onClick={() => load(null)}>{current ? 'New bill' : 'Clear'}</button>}
          </div>
          {type === 'dine_in' && (
            <div className="table-chips" role="group" aria-label="Choose a table">
              {tables.data?.tables.map((t) => (
                <button key={t._id} aria-pressed={tableId === t._id} className={t.order ? 'busy' : ''} disabled={switchTo.isPending}
                  onClick={() => switchTo.mutate(t)}>{t.name}</button>
              ))}
              {tables.data && !tables.data.tables.length && <span className="small muted">No tables yet</span>}
            </div>
          )}
          {current && <span className="small muted">Saved order #{current.orderNo}</span>}
        </div>

        <div className="cart-lines">
          {!lines.length && <p className="muted small" style={{ padding: '24px 0', textAlign: 'center' }}>Tap a product to start the bill.</p>}
          <AnimatePresence initial={false}>
            {lines.map((l) => (
              <motion.div key={l.productId} className="cart-line" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
                <span><strong>{l.name}</strong><br /><span className="muted">{inr(l.price * l.qty)}</span></span>
                <span className="qty">
                  <button aria-label={`Decrease ${l.name}`} onClick={() => setQty(l.productId, l.qty - 1)}>−</button>
                  <output>{l.qty}</output>
                  <button aria-label={`Increase ${l.name}`} onClick={() => setQty(l.productId, l.qty + 1)}>+</button>
                </span>
                <button className="icon-btn" aria-label={`Remove ${l.name}`} onClick={() => setQty(l.productId, 0)}><Trash2 size={16} /></button>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>

        <div className="cart-foot">
          <div className="sum total" aria-live="polite"><span>Total</span><span>{inr(totals.total)}</span></div>
          <div className="row between small muted">
            <span>GST {inr(totals.tax)}{inclusive ? ' included' : ''}{totals.discount > 0 ? ` · off ${inr(totals.discount)}` : ''}</span>
            {allows(cafe, ['discounts']) && discountType === 'none' && lines.length > 0 && <button className="link-btn" onClick={() => { setDiscountType('percent'); setDirty(true); }}>Add discount</button>}
          </div>
          {discountType !== 'none' && allows(cafe, ['discounts']) && (
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <select className="input" aria-label="Discount type" value={discountType} onChange={(e) => { setDiscountType(e.target.value as typeof discountType); setDiscount(''); setDirty(true); }}>
                <option value="percent">Discount %</option><option value="flat">Discount ₹</option>
              </select>
              <input className="input" type="number" min="0" step="any" aria-label="Discount value" value={discount} onChange={(e) => { setDiscount(e.target.value); setDirty(true); setConfirming(null); }} />
              <button className="btn ghost sm" onClick={() => { setDiscountType('none'); setDiscount(''); setDirty(true); }}>Remove</button>
            </div>
          )}

          {!printed ? (
            <>
              <button className="btn gold lg block" disabled={!ready} onClick={() => printBill.mutate()}>
                <Printer size={18} aria-hidden /> {printBill.isPending ? 'Preparing…' : 'Print bill'}
              </button>
              {toKitchen()}
            </>
          ) : confirming ? (
            <motion.div className="stack" style={{ gap: 8 }} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
              {confirming === 'cash' && (
                <div className="row" style={{ flexWrap: 'nowrap' }}>
                  <input className="input" type="number" min="0" step="any" aria-label="Cash given (optional)" placeholder="Cash given (optional)" value={tendered} onChange={(e) => setTendered(e.target.value)} />
                  {tendered && <strong role="status">{change >= 0 ? `Change ${inr(change)}` : `Short ${inr(-change)}`}</strong>}
                </div>
              )}
              <button className="btn gold lg block" autoFocus disabled={!ready || (confirming === 'cash' && Boolean(tendered) && change < 0)} onClick={() => pay.mutate(confirming)}>
                <Check size={18} aria-hidden /> {pay.isPending ? 'Saving…' : `${inr(totals.total)} received by ${confirming === 'upi' ? 'UPI' : confirming}`}
              </button>
              <button className="link-btn" onClick={() => setConfirming(null)}>Back</button>
            </motion.div>
          ) : (
            <>
              <div className="pay-row" role="group" aria-label="Take payment">
                {METHODS.map(([key, name, Icon]) => (
                  <button key={key} className="pay-btn" disabled={!ready} onClick={() => setConfirming(key)}><Icon size={20} aria-hidden />{name}</button>
                ))}
              </div>
              {unsent > 0 && toKitchen()}
              <button className="link-btn" onClick={() => setReceiptFor({ id: current!._id, orderNo: current!.orderNo, paid: null })}>Print bill again</button>
            </>
          )}
        </div>
      </aside>

      {receiptFor && (
        <Modal title={receiptFor.paid === null ? 'Bill' : `Paid ${inr(receiptFor.paid)}`} onClose={() => setReceiptFor(null)}>
          <div className="stack">
            {receiptFor.paid !== null && <motion.div className="success-mark" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 220 }}><Check size={38} aria-hidden /></motion.div>}
            <button className="btn gold lg block" autoFocus onClick={() => setReceiptFor(null)}>{receiptFor.paid === null ? 'Take payment' : 'Next bill'}</button>
            {/* The printed bill already has the code, so printing again is only a fallback. */}
            <button className="link-btn" onClick={() => window.print()}>{receiptFor.paid === null ? 'Print again' : 'Customer needs another copy'}</button>
            {receiptFor.paid === null && <Receipt orderId={receiptFor.id} noPrintButton autoPrint />}
            {receiptFor.paid !== null && <div className="copy-only"><Receipt orderId={receiptFor.id} noPrintButton /></div>}
          </div>
        </Modal>
      )}
    </div>
  );
}
