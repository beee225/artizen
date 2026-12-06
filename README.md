# Artizen 2.0 — one site, two panels, one backend

```
 Browser                                   Express API (TypeScript)                 Services
 ┌────────────────────┐   /api/*  (JWT:customer secret)  ┌──────────────────────┐   ┌─────────────┐
 │ Customer app  /    │ ────────────────────────────────▶│ routes/auth, orders  │──▶│ PostgreSQL  │
 │  /account          │                                   │ routes/catalog       │   │ (Prisma)    │
 ├────────────────────┤   /api/admin/* (JWT:admin secret) │ routes/uploads       │──▶│ Cloudinary  │
 │ Admin app  /admin  │ ────────────────────────────────▶│ payments/*           │──▶│ Razorpay    │
 │  /admin/login      │                                   └──────────────────────┘   └─────────────┘
 └────────────────────┘    Razorpay ──webhook──▶ /api/payments/webhook (raw body + signature)
```
Both panels call the SAME API and database. Sync = polling `GET /api/orders/changes?since=` (customer) and
`GET /api/admin/orders/changes?since=` (admin), driven by `Order.updatedAt`; every quotation/status/payment
write bumps it. (WebSockets can replace polling later without changing the data model.)

## Security model
- Two token types: customer (`JWT_SECRET`, aud `artizen-customer`, 7d) and admin (`ADMIN_JWT_SECRET`, aud `artizen-admin`, 8h). Different secrets: one cannot be replayed as the other.
- Admin routes sit behind `requireAdmin` on the server; hiding UI is never the control. No admin registration route exists; the first admin is created by `npm run seed`.
- Every customer query is scoped by `userId`; foreign orders return 404.
- Prices/amounts come only from the DB (product price, admin quotation). The client sends order codes, never amounts.
- Payments: signature check + Razorpay re-fetch (status captured, amount, currency) + Serializable transaction + unique event ids + overpayment guard (payment → REVIEW) + reconciliation.

## Status
| Phase | Scope | State |
|---|---|---|
| 1 | Schema (all 23 models), auth, catalog + admin CRUD, uploads, orders, quotations, Razorpay advance/balance, refunds, reconcile, polling, WhatsApp text/links | **Code written, NOT yet run** (see below) |
| 2 | Cart, wishlist, hamper builder, reviews, coupons, banners, settings, inventory deduction, analytics endpoints | Schema ready, routes pending |
| 3 | Customer layer `public/artizen-app.js` injected into your storefront: sign-up/login, real orders from the cart, quotation approve/decline, Razorpay advance + balance, receipts, polling | **Code written, NOT yet run** |
| 4 | Admin app `public/admin/index.html` at `/admin`: dashboard, orders (items, photos, customization), quotations, status, payments, refunds, reconcile, products/images, customers, settings, WhatsApp | **Code written, NOT yet run** |

Written without network access: dependencies were not installed, nothing was run against PostgreSQL or Razorpay.
Only `test/payments.test.ts` (money, signatures, status rules; 8 tests) has been executed. Expect small fixes on first `npm run build`.

## How a customer order flows (real, end to end)
1. Customer adds products in the storefront, opens *My Order*, fills the form and taps **Place Order & Pay Advance After Quote** (signs up/in first). The WhatsApp button still works.
2. Order is saved in PostgreSQL and appears in **/admin → Orders** within ~12 s (items, notes, photos, address, date).
3. Admin enters the final price + advance % (default 30%) → quotation appears in the customer's *My Account*.
4. Customer approves → **PAY ADVANCE – ₹…** opens Razorpay Checkout → server verifies → order PARTIALLY_PAID, admin sees it.
5. Admin: Preparing → Ready for dispatch → customer gets **PAY REMAINING BALANCE** → verified → FULLY_PAID → admin dispatches.
Storefront items that are not yet in the DB catalogue are ordered by name and priced only by the admin quotation.

## Progress against the completion brief (honest status)
| Phase | Status |
|---|---|
| 1 Audit/build (install, prisma generate, build, tests) | **Blocked in my sandbox (no network). Not done. Run on your machine; send me the errors.** Executed so far: 13 pure-logic unit tests PASS; `tsc` syntax check clean apart from missing-dependency noise |
| 2 DB-driven storefront (catalogue, search, filters, details, galleries, availability, wishlist UI) | Backend APIs exist; **storefront still uses its built-in product list. Not done** |
| 3 Admin product management | Product/category/image/inventory APIs + basic UI exist; edit/delete/customization-option/featured UI **incomplete** |
| 4 Wishlist, hamper builder, photo customization, gift finder | **APIs written, untested; no storefront UI yet** (photo upload endpoint exists) |
| 5 Order management + status history | **Status history table + writes added (untested)**; customer-facing timeline UI pending |
| 6 Payments | Existing module preserved; payment tests against Razorpay **not run** |
| 7 Admin modules | **APIs written, untested**: coupons, reviews, banners, settings, hampers, wishlist demand, analytics, customers. Admin UI screens pending |
| 8 Sync | Polling in place (untested) |
| 9 Security audit | Static review only; no runtime verification |
| 10 Testing | Integration/API/upload/authorization tests **not run** |
| 11 Deployment | README section exists; nothing deployed |

## Google sign-in (customer + admin)
1. Google Cloud Console → APIs & Services → Credentials → *Create OAuth client ID* → **Web application**. Add your site origins (e.g. `http://localhost:4000`, `https://yourdomain.com`) under *Authorised JavaScript origins*.
2. Put the client ID in `.env` as `GOOGLE_CLIENT_ID`. It is public by design; there is no client secret in this flow.
3. The browser gets a signed Google ID token; the server verifies signature, expiry, audience and `email_verified` (`src/google.ts`) before issuing its own JWT.
4. **Admin:** Google never creates admins. The Google email must already exist in the `Admin` table (created by `npm run seed`). On first use the Google account id (`sub`) is bound to that admin, so a recycled email cannot take over. **Customer:** a new customer account is created on first Google sign-in.
5. Without `GOOGLE_CLIENT_ID` the buttons hide themselves. Needs `npm install` (adds `google-auth-library`) and a fresh `prisma migrate` (new `googleSub` columns).

## Setup
```
cp .env.example .env            # fill secrets (openssl rand -hex 48, twice) and Razorpay TEST keys
npm install
npx prisma migrate dev --name init
npm run seed                    # creates the admin from ADMIN_EMAIL / ADMIN_PASSWORD (12+ chars)
npm run dev                     # http://localhost:4000
npm test
```
Razorpay Dashboard (Test Mode) → Webhooks → `https://<public-url>/api/payments/webhook`, events `payment.captured`, `payment.failed`, `refund.processed`, secret = `RAZORPAY_WEBHOOK_SECRET`. Locally use a tunnel (e.g. ngrok).

## API
Public: `GET /api/categories`, `/api/products?category=&q=&featured=&page=`, `/api/products/:slug`
Customer auth: `POST /api/auth/register|login`; `GET|PATCH /api/me`; `POST /api/me/addresses`; `DELETE /api/me/addresses/:id`; `POST /api/uploads` (image)
Customer orders: `POST /api/orders`; `GET /api/orders`; `GET /api/orders/changes?since=`; `GET /api/orders/:code`; `POST /api/orders/:code/quotation {quotationId, decision: APPROVE|REJECT, reason?}`
Customer payments: `POST /api/payments/create-advance-order|create-balance-order {order}`; `POST /api/payments/verify-advance-payment|verify-balance-payment {razorpay_*}`; `GET /api/payments/:id/receipt`
Webhook: `POST /api/payments/webhook`
Admin: `POST /api/admin/auth/login`; `GET /api/admin/orders?status=&paymentStatus=&q=&from=&to=`; `GET /api/admin/orders/changes`; `GET /api/admin/orders/:code`; `POST /api/admin/orders/:code/quotation {totalAmount(paise), advancePercentage?, balanceMilestone?, balanceDueDate?, note?}`; `PATCH /api/admin/orders/:code/status`; `GET /api/admin/orders/:code/whatsapp?kind=`
Admin payments: `GET /api/admin/payments`, `/summary`; `POST /api/admin/payments/:id/refund`, `/reconcile`
Admin catalog: `/api/admin/categories`, `/api/admin/products` (CRUD), `/products/:id/images`, `DELETE /images/:id`, `PUT /products/:id/inventory`, `POST /api/admin/uploads`

## Order lifecycle
SUBMITTED → (admin quotation) QUOTED → (customer approves) CONFIRMED → [advance verified] PREPARING → READY_FOR_DISPATCH → [balance verified] DISPATCHED → DELIVERED.
Reject → QUOTE_REJECTED → admin re-quotes (new version). Payment status is separate (see `PaymentStatus`).

## Deploy on Render (simplest: one service serves the site, admin and API)
1. Run locally first: `npx prisma migrate dev --name init` and **commit the generated `prisma/migrations/` folder** (production uses `prisma migrate deploy`, which needs it).
2. Push the project to GitHub (`.env` is git-ignored; never commit secrets).
3. Create a free PostgreSQL database (Neon or Supabase) and copy its connection string into `DATABASE_URL`.
4. Render → New → Blueprint → pick the repo (it reads `render.yaml`) and fill the secret env vars. Set `APP_URL` to your final https URL.
5. Create the first admin ONCE from your computer: put the production `DATABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` in a local `.env` and run `npm run seed`.
6. Razorpay Dashboard → Webhooks → `https://YOUR-URL/api/payments/webhook` (events `payment.captured`, `payment.failed`, `refund.processed`).
7. Google sign-in: add your https URL under *Authorised JavaScript origins*.
8. Custom domain: Render → Settings → Custom Domains, then add the CNAME at your domain registrar. Update `APP_URL` and the Google origin.

## Deploy (other hosts)
1. Managed PostgreSQL → `DATABASE_URL`. 2. Set all `.env` vars. 3. Build `npm ci && npm run build`; release `npm run deploy:db`; start `npm start`. 4. HTTPS only; set `APP_URL`. 5. Seed admin once. 6. Switch Razorpay to Live keys + live webhook only after Test-Mode testing passes. 7. Schedule `POST /api/admin/payments/reconcile` (cron) every ~15 min.
# Artizen — ART I ZEN gifting website

Static site (HTML, CSS, JavaScript). No build step needed.

## Run
Open `index.html` in a browser (needs internet for Google Fonts and Lucide icons).

## Put it online (GitHub Pages)
1. Upload all these files to a GitHub repository (keep the folder structure).
2. Repo Settings → Pages → Source: "Deploy from a branch" → `main` / `(root)` → Save.
3. Your site appears at `https://<username>.github.io/<repo>/`.

## Change photos
- Product photos live in `assets/<category>/`. Paths are set in `js/products.js`.
- Missing photos show a placeholder automatically. Add a file with the same name to replace it.
- Background image: `assets/bg/background.jpg` (optional).
- BEE creator logo: `assets/logo/bee.png` (optional).

## Contact numbers
WhatsApp ordering number is set in `js/whatsapp.js` (`WA_NUM`).
