# LoyalBrew — Design

## Architecture
React SPA (Vite) → REST `/api` → Express 5 → services → Mongoose → MongoDB replica set (transactions). Same origin in production (API serves `frontend/dist`); Vite proxies `/api` and `/uploads` in development. Integration boundaries: `integrations/{sms,mailer,storage,razorpay}`.

## Data model (all money integer paise; tenant records carry `cafeId`)
| Collection | Key fields | Indexes |
|---|---|---|
| users | role, name, email?, phone?, passwordHash, status | unique sparse email, unique sparse phone |
| sessions | userId, tokenHash, expiresAt | tokenHash, TTL |
| otp_challenges | phone, codeHash, attempts, expiresAt | unique phone, TTL |
| cafes | name, slug, address, gstin, logoUrl, status, settings, counters | unique slug |
| cafe_members | cafeId, userId, role, permissions[], status, inviteHash | unique (cafeId,userId) |
| categories | cafeId, name, sortOrder, active | (cafeId,sortOrder) |
| products | cafeId, categoryId, price, taxBps, available, active, stock | (cafeId,categoryId) |
| stock_movements | cafeId, productId, delta, reason | (cafeId,productId) |
| tables | cafeId, name, capacity, archived, currentOrderId | unique (cafeId,name) among active |
| orders | cafeId, orderNo, type, tableId, items[snapshot], totals, status | unique (cafeId,orderNo); (cafeId,status,paidAt) |
| payments | cafeId, orderId, method, amount | unique (orderId) |
| bill_otps | cafeId, orderId, nonce, codeHash, status, attempts, expiresAt | unique orderId; unique (cafeId,codeHash) while active |
| loyalty_programs | cafeId, cardSize, stampsPerBill, minBill, otpHours, welcome | unique cafeId |
| loyalty_memberships | cafeId, customerId, balance, lifetime, visits | unique (cafeId,customerId) |
| stamp_transactions | cafeId, customerId, orderId?, type, delta | unique (cafeId,orderId,type) |
| rewards | cafeId, title, requiredStamps, imageUrl, endsAt, active | (cafeId,active) |
| reward_redemptions | cafeId, customerId, rewardId, tokenHash, status, expiresAt | unique tokenHash; unique pending (cafeId,customerId,rewardId) |
| qr_stands | cafeId, code, label, kind, scans | unique code |
| plans | key, name, priceMonthly, limits, features | unique key |
| subscriptions | cafeId, planKey, status, periodEnd, cancelRequested | unique cafeId |
| invoices | cafeId, planKey, amount, status, provider refs | (cafeId,createdAt) |
| audit_logs | cafeId?, actorId, action, target, meta | (cafeId,createdAt) |
| contact_messages, platform_settings | | |

## Bill OTP
`nonce = random 16 bytes`; `code = HMAC(OTP_SECRET, "bill|cafe|order|nonce") mod 1e6`; stored `codeHash = HMAC(OTP_SECRET, "hash|cafe|code")`. Reprint recomputes the code from the nonce, so no reversible value is stored. Claim: transaction → conditional update `{status:'active', expiresAt>now, attempts<5, codeHash}` → `claimed`; insert stamp transaction (unique index); upsert membership.

## Authorization
`authenticate` (JWT) → `requireRole` → `loadCafe` (cafe id from `X-Cafe-Id` header is accepted only if an active membership exists for the user) → `requirePermission`. Services always filter by `req.cafe._id`. Customer routes resolve the cafe by slug and filter by the JWT user id.

## API (prefix `/api`)
- `auth`: POST register, login, refresh, logout, forgot-password, reset-password, accept-invite, otp/request, otp/verify; GET me
- `public`: GET plans, cafes/:slug; POST contact, cafes/:slug/scan
- `cafe` (owner/staff): GET/PATCH profile; categories, products (+stock), tables CRUD; orders (list, create, get, update, pay, cancel, refund, transfer, receipt); redemptions (lookup, confirm); dashboard; reports (+csv); customers; program; rewards; qr-stands; staff; subscription (view, upgrade, verify, cancel); uploads
- `loyalty` (customer): GET memberships, :slug, :slug/history; POST :slug/claim, :slug/rewards/:id/token; GET :slug/redemptions/:id; PATCH profile
- `admin`: stats, cafes, subscriptions, invoices (mark-paid), plans, audit-logs, messages, settings

Errors: `{ error: { code, message, details? } }`.

## UI
Public/customer theme: espresso `#211914`, dark coffee `#30251F`, caramel `#B9854B`, gold `#D6AC70`, cream `#F7F3EC`. Management theme: cream/latte surfaces, espresso sidebar, caramel accents. Headings Playfair Display, text Inter (self-hosted). Radius 4–10px. Tokens live in `frontend/src/styles/tokens.css`.
Layouts: marketing (top nav + footer); management (sidebar → drawer on mobile); POS (categories | grid | cart, cart becomes a bottom sheet below 900px); customer (single column, bottom tab bar).

## Integrations
SMS: `console` (dev), `msg91`, `twilio`. Mail: SMTP or console. Images: Cloudinary or local disk (dev). Billing: Razorpay or manual. Printing: browser `window.print` with `@page` 58mm/80mm.
