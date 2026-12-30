import mongoose, { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

const id = (ref: string, required = true) => ({ type: Schema.Types.ObjectId, ref, required });
const paise = { type: Number, required: true, min: 0, validate: Number.isInteger };
const str = (def?: string) => (def === undefined ? { type: String, required: true } : { type: String, default: def });
const opts = { timestamps: true } as const;

export const ROLES = ['SUPER_ADMIN', 'CAFE_OWNER', 'CAFE_STAFF', 'CUSTOMER'] as const;
export type Role = (typeof ROLES)[number];
export const PERMISSIONS = [
  'pos', 'orders.view', 'orders.cancel', 'orders.refund', 'discounts', 'tables.transfer',
  'redeem', 'products.manage', 'customers.view', 'reports.view', 'kitchen',
] as const;
export type Permission = (typeof PERMISSIONS)[number];
export const DEFAULT_STAFF_PERMISSIONS: Permission[] = ['pos', 'orders.view', 'redeem'];

/* ---------- identity ---------- */
const userSchema = new Schema(
  {
    role: { type: String, enum: ROLES, required: true },
    name: str(''),
    email: { type: String, lowercase: true, trim: true },
    phone: { type: String },
    passwordHash: { type: String, select: false },
    status: { type: String, enum: ['active', 'disabled'], default: 'active' },
    marketingOptIn: { type: Boolean, default: false },
    resetHash: { type: String, select: false },
    resetExpires: { type: Date, select: false },
    lastLoginAt: Date,
  },
  opts,
);
userSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } });
userSchema.index({ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });
export const User = model('User', userSchema, 'users');

const sessionSchema = new Schema(
  { userId: id('User'), tokenHash: str(), prevHash: str(''), rotatedAt: Date, expiresAt: { type: Date, required: true } },
  opts,
);
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
sessionSchema.index({ userId: 1 });
export const Session = model('Session', sessionSchema, 'sessions');

const otpChallengeSchema = new Schema(
  {
    phone: { ...str(), unique: true },
    codeHash: str(),
    attempts: { type: Number, default: 0 },
    sentAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  opts,
);
otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });
export const OtpChallenge = model('OtpChallenge', otpChallengeSchema, 'otp_challenges');

/* ---------- cafe ---------- */
const cafeSchema = new Schema(
  {
    name: str(),
    slug: { ...str(), unique: true },
    ownerId: id('User'),
    phone: str(''),
    address: str(''),
    city: str('Nagpur'),
    gstin: str(''),
    logoUrl: str(''),
    coverUrl: str(''),
    about: str(''),
    hours: str(''),
    status: { type: String, enum: ['active', 'suspended'], default: 'active' },
    settings: {
      pricesIncludeTax: { type: Boolean, default: false },
      receiptWidth: { type: Number, enum: [58, 80], default: 80 },
      receiptFooter: { type: String, default: 'Thank you. See you again soon.' },
      defaultTaxBps: { type: Number, default: 500 },
    },
    orderSeq: { type: Number, default: 0 },
  },
  opts,
);
export const Cafe = model('Cafe', cafeSchema, 'cafes');

const memberSchema = new Schema(
  {
    cafeId: id('Cafe'),
    userId: id('User'),
    role: { type: String, enum: ['CAFE_OWNER', 'CAFE_STAFF'], required: true },
    permissions: [{ type: String, enum: PERMISSIONS }],
    status: { type: String, enum: ['invited', 'active', 'inactive'], default: 'active' },
    inviteHash: { type: String },
    inviteExpires: Date,
  },
  opts,
);
memberSchema.index({ cafeId: 1, userId: 1 }, { unique: true });
memberSchema.index({ userId: 1 });
memberSchema.index({ inviteHash: 1 }, { sparse: true });
export const CafeMember = model('CafeMember', memberSchema, 'cafe_members');

/* ---------- catalog ---------- */
const categorySchema = new Schema(
  { cafeId: id('Cafe'), name: str(), description: str(''), sortOrder: { type: Number, default: 0 }, active: { type: Boolean, default: true } },
  opts,
);
categorySchema.index({ cafeId: 1, sortOrder: 1 });
export const Category = model('Category', categorySchema, 'categories');

const productSchema = new Schema(
  {
    cafeId: id('Cafe'),
    categoryId: id('Category'),
    name: str(),
    description: str(''),
    imageUrl: str(''),
    price: paise,
    taxBps: { type: Number, default: 500, min: 0, max: 4000 },
    available: { type: Boolean, default: true },
    active: { type: Boolean, default: true },
    trackStock: { type: Boolean, default: false },
    stock: { type: Number, default: 0 },
    lowStockAt: { type: Number, default: 5 },
  },
  opts,
);
productSchema.index({ cafeId: 1, categoryId: 1 });
productSchema.index({ cafeId: 1, name: 1 });
export const Product = model('Product', productSchema, 'products');

const stockSchema = new Schema(
  { cafeId: id('Cafe'), productId: id('Product'), delta: { type: Number, required: true }, reason: str(), actorId: id('User') },
  opts,
);
stockSchema.index({ cafeId: 1, productId: 1, createdAt: -1 });
export const StockMovement = model('StockMovement', stockSchema, 'stock_movements');

const tableSchema = new Schema(
  {
    cafeId: id('Cafe'),
    name: str(),
    capacity: { type: Number, default: 4, min: 1, max: 50 },
    archived: { type: Boolean, default: false },
    currentOrderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
  },
  opts,
);
tableSchema.index({ cafeId: 1, name: 1 }, { unique: true, partialFilterExpression: { archived: false } });
export const Table = model('Table', tableSchema, 'tables');

/* ---------- sales ---------- */
const itemSchema = new Schema(
  {
    productId: id('Product'),
    name: str(),
    price: paise,
    taxBps: { type: Number, required: true },
    qty: { type: Number, required: true, min: 1 },
    gross: paise,
    discount: paise,
    tax: paise,
    total: paise,
    sentQty: { type: Number, default: 0, min: 0 }, // how many the kitchen has been told about
  },
  { _id: false },
);
const orderSchema = new Schema(
  {
    cafeId: id('Cafe'),
    orderNo: { type: Number, required: true },
    type: { type: String, enum: ['counter', 'dine_in'], required: true },
    tableId: { type: Schema.Types.ObjectId, ref: 'Table', default: null },
    tableName: str(''),
    items: { type: [itemSchema], required: true },
    discountType: { type: String, enum: ['none', 'percent', 'flat'], default: 'none' },
    discountValue: { type: Number, default: 0 },
    pricesIncludeTax: { type: Boolean, default: false },
    subtotal: paise,
    discount: paise,
    tax: paise,
    total: paise,
    note: str(''),
    status: { type: String, enum: ['open', 'paid', 'cancelled', 'refunded'], default: 'open' },
    paymentMethod: str(''),
    paidAt: Date,
    createdBy: id('User'),
    closedReason: str(''),
  },
  { ...opts, optimisticConcurrency: true },
);
orderSchema.index({ cafeId: 1, orderNo: 1 }, { unique: true });
orderSchema.index({ cafeId: 1, status: 1, paidAt: -1 });
orderSchema.index({ cafeId: 1, createdAt: -1 });
export const Order = model('Order', orderSchema, 'orders');

const ticketSchema = new Schema(
  {
    cafeId: id('Cafe'),
    orderId: id('Order'),
    orderNo: { type: Number, required: true },
    tableName: str(''),
    waiterId: id('User'),
    waiterName: str(''),
    items: [{ _id: false, productId: id('Product'), name: str(), qty: { type: Number, required: true } }],
    status: { type: String, enum: ['new', 'ready', 'served', 'cancelled'], default: 'new' },
    changed: { type: Boolean, default: false },
    readyAt: Date,
    servedAt: Date,
  },
  opts,
);
ticketSchema.index({ cafeId: 1, status: 1, createdAt: 1 });
ticketSchema.index({ cafeId: 1, waiterId: 1, status: 1 });
ticketSchema.index({ cafeId: 1, orderId: 1 });
export const KitchenTicket = model('KitchenTicket', ticketSchema, 'kitchen_tickets');

const paymentSchema = new Schema(
  {
    cafeId: id('Cafe'),
    orderId: { ...id('Order'), unique: true },
    method: { type: String, enum: ['cash', 'upi', 'card'], required: true },
    amount: paise,
    reference: str(''),
    status: { type: String, enum: ['received', 'refunded'], default: 'received' },
    recordedBy: id('User'),
  },
  opts,
);
paymentSchema.index({ cafeId: 1, createdAt: -1 });
export const Payment = model('Payment', paymentSchema, 'payments');

const billOtpSchema = new Schema(
  {
    cafeId: id('Cafe'),
    orderId: { ...id('Order'), unique: true },
    nonce: str(),
    codeHash: str(),
    status: { type: String, enum: ['active', 'claimed', 'void'], default: 'active' },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
    claimedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    claimedAt: Date,
  },
  opts,
);
billOtpSchema.index({ cafeId: 1, status: 1 });
export const BillOtp = model('BillOtp', billOtpSchema, 'bill_otps');

/* ---------- loyalty ---------- */
const programSchema = new Schema(
  {
    cafeId: { ...id('Cafe'), unique: true },
    active: { type: Boolean, default: true },
    cardSize: { type: Number, default: 10, min: 3, max: 30 },
    stampsPerBill: { type: Number, default: 1, min: 1, max: 5 },
    minBill: { type: Number, default: 0 },
    otpHours: { type: Number, default: 24, min: 1, max: 168 },
    welcome: str('Welcome back. Your next cup counts.'),
  },
  opts,
);
export const LoyaltyProgram = model('LoyaltyProgram', programSchema, 'loyalty_programs');

const membershipSchema = new Schema(
  {
    cafeId: id('Cafe'),
    customerId: id('User'),
    balance: { type: Number, default: 0 },
    lifetime: { type: Number, default: 0 },
    visits: { type: Number, default: 0 },
    redeemed: { type: Number, default: 0 },
    lastVisitAt: Date,
  },
  opts,
);
membershipSchema.index({ cafeId: 1, customerId: 1 }, { unique: true });
membershipSchema.index({ customerId: 1 });
export const Membership = model('Membership', membershipSchema, 'loyalty_memberships');

const stampSchema = new Schema(
  {
    cafeId: id('Cafe'),
    customerId: id('User'),
    orderId: { type: Schema.Types.ObjectId, ref: 'Order' },
    type: { type: String, enum: ['earn', 'redeem', 'reversal'], required: true },
    delta: { type: Number, required: true },
    note: str(''),
  },
  opts,
);
stampSchema.index({ cafeId: 1, orderId: 1, type: 1 }, { unique: true, partialFilterExpression: { orderId: { $type: 'objectId' } } });
stampSchema.index({ cafeId: 1, customerId: 1, createdAt: -1 });
export const StampTransaction = model('StampTransaction', stampSchema, 'stamp_transactions');

const rewardSchema = new Schema(
  {
    cafeId: id('Cafe'),
    title: str(),
    description: str(''),
    requiredStamps: { type: Number, required: true, min: 1, max: 100 },
    imageUrl: str(''),
    endsAt: { type: Date, default: null },
    maxPerCustomer: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  opts,
);
rewardSchema.index({ cafeId: 1, active: 1, requiredStamps: 1 });
export const Reward = model('Reward', rewardSchema, 'rewards');

const redemptionSchema = new Schema(
  {
    cafeId: id('Cafe'),
    customerId: id('User'),
    rewardId: id('Reward'),
    rewardTitle: str(),
    stamps: { type: Number, required: true },
    tokenHash: { ...str(), unique: true },
    nonce: str(''), // lets the same code be shown again without storing it
    status: { type: String, enum: ['pending', 'redeemed', 'cancelled'], default: 'pending' },
    expiresAt: { type: Date, required: true },
    redeemedAt: Date,
    redeemedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  opts,
);
redemptionSchema.index({ cafeId: 1, customerId: 1, rewardId: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });
redemptionSchema.index({ cafeId: 1, status: 1, redeemedAt: -1 });
export const Redemption = model('Redemption', redemptionSchema, 'reward_redemptions');

const standSchema = new Schema(
  {
    cafeId: id('Cafe'),
    code: { ...str(), unique: true },
    label: str(),
    kind: { type: String, enum: ['qr', 'nfc'], default: 'qr' },
    active: { type: Boolean, default: true },
    scans: { type: Number, default: 0 },
    lastScanAt: Date,
  },
  opts,
);
standSchema.index({ cafeId: 1 });
export const QrStand = model('QrStand', standSchema, 'qr_stands');

/* ---------- platform ---------- */
const planSchema = new Schema(
  {
    key: { ...str(), unique: true },
    name: str(),
    tagline: str(''),
    priceMonthly: paise,
    limits: {
      products: { type: Number, required: true },
      staff: { type: Number, required: true },
      tables: { type: Number, required: true },
    },
    features: [String],
    active: { type: Boolean, default: true },
  },
  opts,
);
export const Plan = model('Plan', planSchema, 'plans');

const subscriptionSchema = new Schema(
  {
    cafeId: { ...id('Cafe'), unique: true },
    planKey: str(),
    status: { type: String, enum: ['trial', 'active', 'cancelled'], default: 'trial' },
    periodEnd: { type: Date, required: true },
    cancelRequested: { type: Boolean, default: false },
    cancelReason: str(''),
  },
  opts,
);
export const Subscription = model('Subscription', subscriptionSchema, 'subscriptions');

const invoiceSchema = new Schema(
  {
    cafeId: id('Cafe'),
    planKey: str(),
    amount: paise,
    status: { type: String, enum: ['pending', 'paid', 'void'], default: 'pending' },
    provider: { type: String, enum: ['manual', 'razorpay'], default: 'manual' },
    providerOrderId: str(''),
    providerPaymentId: str(''),
    reference: str(''),
    paidAt: Date,
  },
  opts,
);
invoiceSchema.index({ cafeId: 1, createdAt: -1 });
invoiceSchema.index({ providerOrderId: 1 });
export const Invoice = model('Invoice', invoiceSchema, 'invoices');

const auditSchema = new Schema(
  {
    cafeId: { type: Schema.Types.ObjectId, ref: 'Cafe' },
    actorId: { type: Schema.Types.ObjectId, ref: 'User' },
    action: str(),
    target: str(''),
    meta: { type: Schema.Types.Mixed },
    ip: str(''),
  },
  opts,
);
auditSchema.index({ cafeId: 1, createdAt: -1 });
auditSchema.index({ createdAt: -1 });
export const AuditLog = model('AuditLog', auditSchema, 'audit_logs');

export const ContactMessage = model(
  'ContactMessage',
  new Schema({ name: str(), email: str(), phone: str(''), cafeName: str(''), message: str(), handled: { type: Boolean, default: false } }, opts),
  'contact_messages',
);

export const PlatformSettings = model(
  'PlatformSettings',
  new Schema(
    {
      key: { type: String, default: 'main', unique: true },
      supportEmail: { type: String, default: '' },
      supportPhone: { type: String, default: '' },
      trialDays: { type: Number, default: 14 },
      graceDays: { type: Number, default: 7 },
      registrationOpen: { type: Boolean, default: true },
    },
    opts,
  ),
  'platform_settings',
);

export type UserDoc = HydratedDocument<InferSchemaType<typeof userSchema>>;
export type CafeDoc = HydratedDocument<InferSchemaType<typeof cafeSchema>>;
export type OrderDoc = HydratedDocument<InferSchemaType<typeof orderSchema>>;

export async function syncIndexes() {
  for (const m of Object.values(mongoose.models)) {
    await m.createCollection();
    await m.init();
  }
}
