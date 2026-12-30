# LoyalBrew

Every Bill Brings Them Back. Multi-tenant cafe POS and digital loyalty SaaS.

- `backend/`: Express 5, TypeScript, Mongoose, MongoDB
- `frontend/`: React 19, Vite, Framer Motion, Recharts
- `.kiro/`: specs and steering

## Run locally
Needs Node 22+. No separate MongoDB install: `npm run dev` starts a local replica set (first run downloads MongoDB 7.0) with data in `.data/`.

```powershell
npm install
Copy-Item .env.example .env   # then set SUPER_ADMIN_EMAIL / _PASSWORD and DEMO_OWNER_PASSWORD
npm run dev                   # database, API :4000, web http://localhost:5173
npm run seed                  # second terminal: plans + Super Admin
npm run seed:demo             # optional sample cafe: menu, tables, one reward, no sales
```

| Who | Where |
|---|---|
| Super Admin | `/login` with `SUPER_ADMIN_EMAIL` |
| Demo owner | `/login` as `owner@thecoffeehouse.test` |
| Staff | invited from Owner → Staff |
| Customer | `/loyalty/the-coffee-house`; in development the SMS code prints in the API terminal |

## Check
```powershell
npm run typecheck
npm test          # API tests against a temporary replica set (a few minutes)
npm run build
```

## Deploy
One Node process serves the API and the built web app.

1. Create a MongoDB Atlas cluster (or any replica set; transactions are required). Turn on backups.
2. Set the environment variables in `.env.example`. Production refuses to start without `MONGODB_URI`, `APP_URL`, `JWT_SECRET`, `OTP_SECRET`, or with `SMS_PROVIDER=console`.
3. `npm ci && npm run build`, then run `NODE_ENV=production npm start` behind HTTPS with `TRUST_PROXY=1`.
4. `npm run seed` once to create the Super Admin.

`APP_URL` is embedded in every QR code, receipt QR and NFC tag. Fix your domain **before** printing stands.

## Integrations
| Service | Variables | Without it |
|---|---|---|
| SMS (MSG91 or Twilio) | `SMS_PROVIDER`, `MSG91_*` / `TWILIO_*` | Customers cannot sign in (production). MSG91 needs a DLT-approved template with `##otp##`. |
| Email | `SMTP_URL`, `MAIL_FROM` | No reset emails; invite links are shown on screen to share by hand. |
| Cloudinary | `CLOUDINARY_*` | Image uploads are rejected in production (local disk in development). |
| Razorpay | `RAZORPAY_*` | Subscription invoices stay pending until the Super Admin records payment. |

## Receipt printing
Printing uses the browser dialog with 58 mm or 80 mm layouts.
- The printer needs an operating-system driver. Raw ESC/POS-only devices (many Bluetooth pocket printers) will not work.
- In the dialog set margins to none, scale 100%, headers and footers off, and match the paper size.
- Browsers cannot cut paper or open a cash drawer; use driver settings if supported.
- For silent printing on a dedicated Windows counter PC, start Chrome or Edge with `--kiosk-printing`.

## Behaviour worth knowing
- Customers enter the **bill number and** six-digit code. The bill number makes the five-attempt limit apply to one specific bill.
- Money is stored in paise; the server computes every total.
- Refunding a paid bill voids its code, reverses its stamp and restocks tracked items. The money is returned by the cafe.
- Changing plan starts a fresh 30 days; there is no proration.
- Plan prices (₹499 / ₹999 / ₹1,999) are starting values; edit them under Super Admin → Plans.

## Known limits
- Rate limits are held in memory. Run one instance, or add a shared store before scaling out.
- Billing needs a network connection; there is no offline mode.
- Owner email addresses are not verified.
- One email address belongs to one business account.
- Receipts are not a certified GST invoice (no HSN/SAC codes or financial-year series). Confirm requirements with an accountant.
- There are no privacy policy or terms pages. Add them before collecting real customers' mobile numbers (India's DPDP Act applies).
