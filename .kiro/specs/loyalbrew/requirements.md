# LoyalBrew — Requirements

"Every Bill Brings Them Back." Multi-tenant Cafe POS + digital loyalty SaaS. Initial market: Nagpur (INR, Asia/Kolkata). Target: 25 cafes. Monthly subscription; cafes buy their own printers and QR/NFC hardware.

Acceptance criteria use EARS style. "THE SYSTEM" means the LoyalBrew API plus web app.

## Roles
| Role | Login | Scope |
|---|---|---|
| SUPER_ADMIN | email + password | Platform. Not a cafe member. |
| CAFE_OWNER | email + password | Their own cafe(s). |
| CAFE_STAFF | email + password (set via invite) | One cafe, permission-limited. |
| CUSTOMER | mobile OTP | One account, many cafes. |

Staff permissions: `pos`, `orders.view`, `orders.cancel`, `orders.refund`, `discounts`, `tables.transfer`, `redeem`, `products.manage`, `customers.view`, `reports.view`.

## R1 Authentication
- WHEN an owner registers with name, email, password (min 8), cafe name, phone and city, THE SYSTEM SHALL create user, cafe (unique slug), membership, loyalty program and a 14-day trial.
- THE SYSTEM SHALL hash passwords with bcrypt, issue 15-minute access JWTs and rotating 30-day refresh tokens in httpOnly SameSite=Strict cookies, storing only token hashes.
- IF a rotated refresh token is reused, THEN the session SHALL be revoked.
- Password reset uses a single-use 30-minute emailed link and revokes all sessions. Responses never reveal whether an email exists.
- Customer login: 6-digit mobile OTP, 5-minute expiry, 5 attempts, 30s resend cooldown. First login creates the account.
- Logout revokes the session.

## R2 Marketing website
Routes `/`, `/features`, `/how-it-works`, `/pricing`, `/about`, `/contact`, `/login`, `/register`. Home sections: hero (headline, supporting text, photograph, product mockup, Get Started, Explore Platform), brand intro, owner problems, billing, loyalty cards, QR/NFC, retention, analytics, how it works, product screenshots, pricing (from the plans API), FAQs, final CTA, footer. Contact form persists messages for Super Admin.

## R3 Owner dashboard (`/owner/dashboard`)
Database-backed: today's sales, revenue, orders, average order value, total and returning customers, stamps issued, rewards redeemed, popular products, recent transactions, sales trend, payment breakdown. Date range filter, charts, empty states, skeletons, notifications (low stock, subscription).

## R4 POS (`/owner/pos`, `/staff/pos`)
- Category rail + search, product grid with photo/price/availability, cart with quantity, discount, tax, subtotal, total, payment, checkout.
- Counter and dine-in orders; save, reopen and edit open orders; one open order per table.
- THE SYSTEM SHALL compute all prices, discounts and taxes on the server from database prices.
- WHEN payment is recorded, THE SYSTEM SHALL require an explicit cashier confirmation and method (cash/upi/card). An order can be paid only once.
- Receipts in 58mm and 80mm: cafe name/logo/address/GSTIN, order number, date, items, discounts, taxes, total, method, bill OTP, loyalty invitation + QR, thank-you. Browser printing.
- Paid orders may be refunded (permission), unpaid orders cancelled.

- Billing mode (`/billing/*`): full screen with only New bill, Orders and Redeem; remembered on the device until "Exit billing". `/owner/pos` leads there. Payment is two taps: choose Cash, UPI or Card, then confirm the amount received.
- Owner sidebar has five sections (Home, Orders, Menu, Loyalty, Business) with tabs inside each.

- Kitchen: "Send to kitchen" creates a ticket holding only items not yet sent. The kitchen screen (`/billing/kitchen`, `kitchen` permission) lists tickets oldest first with a Ready button. When ready, only the waiter who sent the ticket gets an on-screen alert with a tone, repeated every 30s until "Picked up". Removing items, cancelling or refunding withdraws them from pending tickets.

## R5 Catalog and inventory
CRUD categories (name, description, order, status) and products (name, description, photo, price, category, tax, availability, active). Optional stock tracking with adjustments, movement history, low-stock warnings. Images upload via Cloudinary.

## R6 Tables
Create, edit, archive; capacity; available/occupied; active order; visual floor; table checkout; transfer with `tables.transfer`.

## R7 Bill OTP
After payment: cryptographically secure 6-digit OTP bound to cafe + order; only an HMAC hash stored; 24h expiry (configurable 1–168h); single use; locked after 5 failed attempts; rate limited; reprints reuse it; refund/cancel voids it and reverses any stamp. Claim requires bill number + OTP.

Billing order: the bill is printed once, before payment, already carrying the OTP and QR. The code is refused until payment is recorded; its expiry starts at payment; cancelling the order voids it.

## R8 Customer loyalty (`/loyalty/:cafeSlug` + `/login`, `/verify-bill`, `/rewards`, `/rewards/:id`, `/history`, `/profile`, `/cafe`; `/my-cafes`)
Mobile first. Cafe logo/name/welcome, progress, animated stamp card with configurable size, available and next reward, recent activity, "Only N more visits". Each eligible paid bill earns one stamp (configurable, with minimum bill). Balances, rewards and history are per cafe. Profile, account settings, cafe information.

## R9 Rewards and redemption
Owner manages title, description, required stamps, image, end date, active. Customer opens an unlocked reward and gets a single-use code that stays the same and valid for 30 days (or until the offer ends). Staff scans or types it, sees eligibility, confirms. Stamps are deducted atomically; history and audit log updated.

## R10 QR and NFC (`/owner/qr`)
Unique stand codes per cafe (QR or NFC), downloadable PNG, printable stand design, NFC URL (Web NFC write where supported), scan counts. Scanning never awards a stamp.

## R11 Staff
Invite by link, set permissions, activate/deactivate, view activity.

## R12 Reports
Daily/weekly/monthly revenue, orders, AOV, popular products, payment breakdown, returning customers, stamps, redemptions, date filters, CSV export.

## R13 Super Admin (`/super-admin/*`)
Dashboard, cafes (add/edit/suspend/activate), subscriptions, invoices, plans, platform revenue, usage analytics, audit logs, contact messages, settings.

## R14 Subscriptions (`/owner/subscription`)
Plans STARTER, GROWTH, PREMIUM with limits (products, staff, tables). View plan, limits, status, billing history; upgrade; request cancellation. Razorpay when configured (signature verified server-side), otherwise an invoice stays `pending` until Super Admin records the offline payment. Payment success is never assumed.

## R15 Non-functional
Tenant isolation on every query; integer paise; input validation; rate limiting; CORS; secure headers; audit log; responsive (POS tuned for tablet/desktop); keyboard and screen-reader labels; reduced motion respected; tests for the 16 areas in the brief.
