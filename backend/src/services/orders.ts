import type { Id } from '../utils/core.js';
/** Billing. Every amount is computed here from database prices. */
import mongoose, { type ClientSession } from 'mongoose';
import {
  BillOtp, Cafe, KitchenTicket, LoyaltyProgram, Membership, Order, Payment, Product, StampTransaction, StockMovement, Table,
  type CafeDoc, type OrderDoc,
} from '../models/index.js';
import { AppError, hmac, notFound, randomToken } from '../utils/core.js';
import { assertUsable } from './platform.js';
import { cancelTickets, removeFromKitchen } from './kitchen.js';

export interface OrderInput {
  type: 'counter' | 'dine_in';
  tableId?: string | null;
  items: { productId: string; qty: number }[];
  discountType: 'none' | 'percent' | 'flat';
  discountValue: number;
  note?: string;
}

export async function transaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => work(session));
  } finally {
    await session.endSession();
  }
}

export interface PricedLine { price: number; qty: number; taxBps: number }

/** Order discount is spread across lines (largest remainder) so tax is charged on the discounted value. */
export function calculate(lines: PricedLine[], discountType: OrderInput['discountType'], discountValue: number, inclusive: boolean) {
  const gross = lines.map((l) => l.price * l.qty);
  const subtotal = gross.reduce((a, b) => a + b, 0);
  let discount = 0;
  if (discountType === 'percent') discount = Math.round((subtotal * Math.min(discountValue, 100)) / 100);
  if (discountType === 'flat') discount = Math.min(Math.round(discountValue), subtotal);

  const shares = gross.map((g) => (subtotal ? Math.floor((discount * g) / subtotal) : 0));
  let remainder = discount - shares.reduce((a, b) => a + b, 0);
  for (let i = 0; remainder > 0 && i < shares.length; i++) {
    if (shares[i]! < gross[i]!) {
      shares[i]!++;
      remainder--;
    }
  }

  const items = lines.map((l, i) => {
    const net = gross[i]! - shares[i]!;
    const tax = inclusive ? net - Math.round((net * 10000) / (10000 + l.taxBps)) : Math.round((net * l.taxBps) / 10000);
    return { gross: gross[i]!, discount: shares[i]!, tax, total: inclusive ? net : net + tax };
  });
  return {
    items,
    subtotal,
    discount,
    tax: items.reduce((a, b) => a + b.tax, 0),
    total: items.reduce((a, b) => a + b.total, 0),
  };
}

export async function priceOrder(cafe: CafeDoc, input: OrderInput, previous?: OrderDoc) {
  const merged = new Map<string, number>();
  for (const item of input.items) merged.set(item.productId, (merged.get(item.productId) ?? 0) + item.qty);
  const products = await Product.find({ _id: { $in: [...merged.keys()] }, cafeId: cafe._id });
  const byId = new Map(products.map((p) => [p.id as string, p]));
  const kept = new Map(previous?.items.map((i) => [String(i.productId), i]) ?? []);

  const lines = [...merged].map(([productId, qty]) => {
    const product = byId.get(productId);
    const old = kept.get(productId);
    if (!product) throw new AppError(400, 'BAD_PRODUCT', 'A product in this order no longer exists');
    // Items already on an open tab keep the price they were ordered at.
    if (old && qty <= old.qty) return { productId: product._id, name: old.name, price: old.price, taxBps: old.taxBps, qty };
    if (!product.active || !product.available) throw new AppError(409, 'UNAVAILABLE', `${product.name} is not available`);
    if (product.trackStock && product.stock < qty) throw new AppError(409, 'OUT_OF_STOCK', `Only ${product.stock} of ${product.name} left`);
    return { productId: product._id, name: product.name, price: old?.price ?? product.price, taxBps: old?.taxBps ?? product.taxBps, qty };
  });

  const inclusive = previous?.pricesIncludeTax ?? cafe.settings!.pricesIncludeTax;
  const totals = calculate(lines, input.discountType, input.discountValue, inclusive);
  return {
    items: lines.map((l, i) => ({ ...l, ...totals.items[i]!, sentQty: Math.min(kept.get(String(l.productId))?.sentQty ?? 0, l.qty) })),
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total,
    discountType: totals.discount ? input.discountType : ('none' as const),
    discountValue: totals.discount ? input.discountValue : 0,
    pricesIncludeTax: inclusive,
  };
}

async function claimTable(cafeId: Id, tableId: Id, orderId: Id, session: ClientSession) {
  const table = await Table.findOneAndUpdate(
    { _id: tableId, cafeId, archived: false, currentOrderId: null },
    { currentOrderId: orderId },
    { session, returnDocument: 'after' },
  );
  if (!table) throw new AppError(409, 'TABLE_BUSY', 'That table already has an open order or does not exist');
  return table;
}

export async function createOrder(cafe: CafeDoc, userId: string, input: OrderInput) {
  await assertUsable(cafe._id);
  const priced = await priceOrder(cafe, input);
  if (input.type === 'dine_in' && !input.tableId) throw new AppError(400, 'VALIDATION', 'Choose a table');
  return transaction(async (session) => {
    const counter = await Cafe.findByIdAndUpdate(cafe._id, { $inc: { orderSeq: 1 } }, { session, returnDocument: 'after' });
    const orderId = new mongoose.Types.ObjectId();
    const table = input.type === 'dine_in' ? await claimTable(cafe._id, input.tableId!, orderId, session) : null;
    const [order] = await Order.create(
      [{
        _id: orderId, cafeId: cafe._id, orderNo: counter!.orderSeq, type: input.type,
        tableId: table?._id ?? null, tableName: table?.name ?? '', note: input.note ?? '', createdBy: userId, ...priced,
      }],
      { session },
    );
    return order!;
  });
}

export async function findOrder(cafeId: Id, orderId: string) {
  const order = await Order.findOne({ _id: orderId, cafeId });
  if (!order) throw notFound('Order');
  return order;
}

export async function updateOrder(cafe: CafeDoc, orderId: string, input: OrderInput) {
  return transaction(async (session) => {
    const order = await Order.findOne({ _id: orderId, cafeId: cafe._id }).session(session);
    if (!order) throw notFound('Order');
    if (order.status !== 'open') throw new AppError(409, 'ORDER_CLOSED', 'Only unpaid orders can be edited');
    const sent = new Map(order.items.map((i) => [String(i.productId), i.sentQty]));
    order.set({ ...(await priceOrder(cafe, input, order)), note: input.note ?? '' });
    await order.save({ session }); // optimistic concurrency rejects a stale edit
    for (const item of order.items) {
      const key = String(item.productId);
      sent.set(key, Math.max(0, (sent.get(key) ?? 0) - item.sentQty));
      if (!sent.get(key)) sent.delete(key);
    }
    if (sent.size) await removeFromKitchen(cafe._id, order._id, sent, session);
    return order;
  });
}

export async function transferOrder(cafeId: Id, orderId: string, tableId: string) {
  return transaction(async (session) => {
    const order = await Order.findOne({ _id: orderId, cafeId, status: 'open', type: 'dine_in' }).session(session);
    if (!order) throw new AppError(409, 'ORDER_CLOSED', 'Only open table orders can be moved');
    if (String(order.tableId) === tableId) return order;
    const target = await claimTable(cafeId, tableId, order._id, session);
    await Table.updateOne({ _id: order.tableId, cafeId, currentOrderId: order._id }, { currentOrderId: null }, { session });
    order.set({ tableId: target._id, tableName: target.name });
    await order.save({ session });
    await KitchenTicket.updateMany({ cafeId, orderId: order._id, status: { $in: ['new', 'ready'] } }, { tableName: target.name }, { session });
    return order;
  });
}

/* ---------- bill OTP: derived from a random nonce, so reprints match without storing the code ---------- */
export function billCode(cafeId: Id, orderId: Id, nonce: string) {
  return String(parseInt(hmac(`bill|${cafeId}|${orderId}|${nonce}`).slice(0, 12), 16) % 1_000_000).padStart(6, '0');
}
export const billCodeHash = (cafeId: Id, code: string) => hmac(`hash|${cafeId}|${code}`);

const earnsStamp = (program: { active: boolean; minBill: number }, total: number) => program.active && total > 0 && total >= program.minBill;
function newBillCode(cafeId: Id, orderId: Id) {
  const nonce = randomToken(16);
  return { nonce, codeHash: billCodeHash(cafeId, billCode(cafeId, orderId, nonce)) };
}

export async function payOrder(
  cafe: CafeDoc,
  userId: string,
  orderId: string,
  payment: { method: 'cash' | 'upi' | 'card'; expectedTotal: number; reference?: string },
) {
  await assertUsable(cafe._id);
  return transaction(async (session) => {
    const order = await Order.findOneAndUpdate(
      { _id: orderId, cafeId: cafe._id, status: 'open', total: payment.expectedTotal },
      { status: 'paid', paidAt: new Date(), paymentMethod: payment.method, $inc: { __v: 1 } },
      { session, returnDocument: 'after' },
    );
    if (!order) {
      const current = await Order.findOne({ _id: orderId, cafeId: cafe._id }).session(session);
      if (!current) throw notFound('Order');
      if (current.status !== 'open') throw new AppError(409, 'ORDER_CLOSED', `This order is already ${current.status}`);
      throw new AppError(409, 'TOTAL_CHANGED', 'The order total changed. Review it before taking payment.');
    }
    await Payment.create(
      [{ cafeId: cafe._id, orderId: order._id, method: payment.method, amount: order.total, reference: payment.reference ?? '', recordedBy: userId }],
      { session },
    );
    for (const item of order.items) {
      const product = await Product.findOne({ _id: item.productId, cafeId: cafe._id }).session(session);
      if (!product?.trackStock) continue;
      const updated = await Product.updateOne(
        { _id: product._id, cafeId: cafe._id, stock: { $gte: item.qty } },
        { $inc: { stock: -item.qty } },
        { session },
      );
      if (!updated.modifiedCount) throw new AppError(409, 'OUT_OF_STOCK', `Not enough stock of ${item.name}`);
      await StockMovement.create([{ cafeId: cafe._id, productId: product._id, delta: -item.qty, reason: `Sale #${order.orderNo}`, actorId: userId }], { session });
    }
    if (order.tableId) await Table.updateOne({ _id: order.tableId, cafeId: cafe._id, currentOrderId: order._id }, { currentOrderId: null }, { session });

    // Payment activates the code: the one already printed on the bill, or a new one.
    const program = await LoyaltyProgram.findOne({ cafeId: cafe._id }).session(session);
    if (program && earnsStamp(program, order.total)) {
      await BillOtp.updateOne(
        { cafeId: cafe._id, orderId: order._id },
        { $setOnInsert: newBillCode(cafe._id, order._id), $set: { status: 'active', attempts: 0, expiresAt: new Date(Date.now() + program.otpHours * 3600_000) } },
        { upsert: true, session },
      );
    } else await BillOtp.updateOne({ cafeId: cafe._id, orderId: order._id }, { status: 'void' }, { session });
    return order;
  });
}

export async function cancelOrder(cafeId: Id, orderId: string, reason: string) {
  return transaction(async (session) => {
    const order = await Order.findOneAndUpdate(
      { _id: orderId, cafeId, status: 'open' },
      { status: 'cancelled', closedReason: reason, $inc: { __v: 1 } },
      { session, returnDocument: 'after' },
    );
    if (!order) throw new AppError(409, 'ORDER_CLOSED', 'Only unpaid orders can be cancelled. Refund paid orders instead.');
    await BillOtp.updateOne({ cafeId, orderId: order._id }, { status: 'void' }, { session });
    await cancelTickets(cafeId, order._id, session);
    if (order.tableId) await Table.updateOne({ _id: order.tableId, cafeId, currentOrderId: order._id }, { currentOrderId: null }, { session });
    return order;
  });
}

export async function refundOrder(cafeId: Id, userId: string, orderId: string, reason: string) {
  return transaction(async (session) => {
    const order = await Order.findOneAndUpdate(
      { _id: orderId, cafeId, status: 'paid' },
      { status: 'refunded', closedReason: reason, $inc: { __v: 1 } },
      { session, returnDocument: 'after' },
    );
    if (!order) throw new AppError(409, 'NOT_REFUNDABLE', 'Only paid orders can be refunded');
    await Payment.updateOne({ orderId: order._id, cafeId }, { status: 'refunded' }, { session });
    await cancelTickets(cafeId, order._id, session);
    await BillOtp.updateOne({ orderId: order._id, cafeId }, { status: 'void' }, { session });
    const earned = await StampTransaction.findOne({ cafeId, orderId: order._id, type: 'earn' }).session(session);
    if (earned) {
      await StampTransaction.create(
        [{ cafeId, customerId: earned.customerId, orderId: order._id, type: 'reversal', delta: -earned.delta, note: `Refund of bill #${order.orderNo}` }],
        { session },
      );
      await Membership.updateOne(
        { cafeId, customerId: earned.customerId },
        { $inc: { balance: -earned.delta, lifetime: -earned.delta, visits: -1 } },
        { session },
      );
    }
    for (const item of order.items) {
      const restocked = await Product.updateOne({ _id: item.productId, cafeId, trackStock: true }, { $inc: { stock: item.qty } }, { session });
      if (restocked.modifiedCount) {
        await StockMovement.create([{ cafeId, productId: item.productId, delta: item.qty, reason: `Refund #${order.orderNo}`, actorId: userId }], { session });
      }
    }
    return order;
  });
}

export async function receipt(cafe: CafeDoc, orderId: string) {
  const order = await findOrder(cafe._id, orderId);
  const program = await LoyaltyProgram.findOne({ cafeId: cafe._id });
  const validHours = program?.otpHours ?? 24;
  let otp = order.status === 'paid' ? await BillOtp.findOne({ cafeId: cafe._id, orderId: order._id }) : null;
  // An unpaid bill already carries its code so it is printed only once. It cannot be claimed until paid.
  if (order.status === 'open' && program && earnsStamp(program, order.total)) {
    otp = await BillOtp.findOneAndUpdate(
      { cafeId: cafe._id, orderId: order._id },
      { $setOnInsert: { ...newBillCode(cafe._id, order._id), expiresAt: new Date(Date.now() + validHours * 3600_000) } },
      { upsert: true, returnDocument: 'after' },
    );
  }
  return {
    cafe: {
      name: cafe.name, slug: cafe.slug, address: cafe.address, city: cafe.city, phone: cafe.phone,
      gstin: cafe.gstin, logoUrl: cafe.logoUrl, footer: cafe.settings!.receiptFooter, width: cafe.settings!.receiptWidth,
    },
    order,
    otp: otp
      ? {
          code: otp.status === 'active' ? billCode(cafe._id, order._id, otp.nonce) : null,
          status: order.status === 'open' ? 'pending' : otp.status === 'active' && otp.expiresAt < new Date() ? 'expired' : otp.status,
          expiresAt: otp.expiresAt,
          validHours,
        }
      : null,
  };
}
