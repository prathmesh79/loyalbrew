/** Kitchen tickets. Each "send" holds only the items the kitchen has not seen yet. */
import type { ClientSession } from 'mongoose';
import { KitchenTicket, Order } from '../models/index.js';
import { AppError, DAY, notFound, type Id } from '../utils/core.js';
import { transaction } from './orders.js';

export async function sendToKitchen(cafeId: Id, orderId: string, waiter: { id: string; name: string }) {
  return transaction(async (session) => {
    const order = await Order.findOne({ _id: orderId, cafeId }).session(session);
    if (!order) throw notFound('Order');
    if (order.status !== 'open') throw new AppError(409, 'ORDER_CLOSED', 'Send items to the kitchen before taking payment');
    const fresh = order.items.filter((i) => i.qty > i.sentQty).map((i) => ({ productId: i.productId, name: i.name, qty: i.qty - i.sentQty }));
    if (!fresh.length) throw new AppError(409, 'NOTHING_NEW', 'The kitchen already has all these items');
    for (const item of order.items) item.sentQty = item.qty;
    await order.save({ session }); // the version check stops two taps creating two tickets
    const [ticket] = await KitchenTicket.create(
      [{ cafeId, orderId: order._id, orderNo: order.orderNo, tableName: order.tableName, waiterId: waiter.id, waiterName: waiter.name, items: fresh }],
      { session },
    );
    return { ticket: ticket!, order };
  });
}

/** Takes items the waiter removed back out of tickets that are still being cooked. */
export async function removeFromKitchen(cafeId: Id, orderId: Id, removed: Map<string, number>, session: ClientSession) {
  const tickets = await KitchenTicket.find({ cafeId, orderId, status: 'new' }).sort({ createdAt: -1 }).session(session);
  for (const ticket of tickets) {
    let changed = false;
    for (const item of ticket.items) {
      const take = Math.min(item.qty, removed.get(String(item.productId)) ?? 0);
      if (!take) continue;
      item.qty -= take;
      removed.set(String(item.productId), removed.get(String(item.productId))! - take);
      changed = true;
    }
    if (!changed) continue;
    ticket.set('items', ticket.items.filter((i) => i.qty > 0));
    ticket.changed = true;
    if (!ticket.items.length) ticket.status = 'cancelled';
    await ticket.save({ session });
  }
}

export const cancelTickets = (cafeId: Id, orderId: Id, session: ClientSession) =>
  KitchenTicket.updateMany({ cafeId, orderId, status: { $in: ['new', 'ready'] } }, { status: 'cancelled' }, { session });

const recent = () => ({ $gte: new Date(Date.now() - DAY) });

export const kitchenBoard = (cafeId: Id) =>
  KitchenTicket.find({ cafeId, status: { $in: ['new', 'ready'] }, createdAt: recent() }).sort({ createdAt: 1 });

export const readyFor = (cafeId: Id, waiterId: string) =>
  KitchenTicket.find({ cafeId, waiterId, status: 'ready', createdAt: recent() }).sort({ readyAt: 1 });

export async function markReady(cafeId: Id, ticketId: string) {
  const ticket = await KitchenTicket.findOneAndUpdate(
    { _id: ticketId, cafeId, status: 'new' }, { status: 'ready', readyAt: new Date() }, { returnDocument: 'after' },
  );
  if (!ticket) throw new AppError(409, 'NOT_COOKING', 'This order is already marked ready or was cancelled');
  return ticket;
}

/** Only the waiter who sent it (or the owner) can say it was picked up. */
export async function markServed(cafeId: Id, ticketId: string, waiterId: string, isOwner: boolean) {
  const done = await KitchenTicket.updateOne(
    { _id: ticketId, cafeId, status: 'ready', ...(isOwner ? {} : { waiterId }) }, { status: 'served', servedAt: new Date() },
  );
  if (!done.modifiedCount) throw new AppError(409, 'NOT_READY', 'This order is not waiting for you');
}
