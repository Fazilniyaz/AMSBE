# AMS Billing - Backend

Express + MongoDB API that saves bills, renders each one as a PNG, and delivers
it over the WhatsApp Cloud API. Deploys to Vercel as a serverless function.

## Quick start

```bash
npm install
cp .env.example .env     # then edit MONGODB_URI
npm run dev:db           # optional: in-memory MongoDB on :27017
npm run dev              # API on http://localhost:4000
```

`npm run dev:db` needs no MongoDB installation, but **its data is wiped when you
stop it**. For data you want to keep, point `MONGODB_URI` at MongoDB Atlas.

Check it is alive: <http://localhost:4000/api/health>

If Mongo will not connect, run `npm run check:db` - it validates the connection
string, proves the user can write, and names the exact cause when it fails.

## API

| Method | Path                       | Purpose                                        |
| ------ | -------------------------- | ---------------------------------------------- |
| GET    | `/api/health`              | Liveness. Works even when Mongo is down.        |
| GET    | `/api/config`              | Shop details + whether WhatsApp is configured.  |
| POST   | `/api/bills`               | Save a bill and reserve its number.             |
| GET    | `/api/bills`               | Paged history. `?search= &status= &page= &limit=` |
| GET    | `/api/bills/:id`           | One bill.                                       |
| GET    | `/api/bills/:id/image.png` | The rendered bill image.                        |
| POST   | `/api/bills/preview`       | Render an unsaved draft. Returns PNG.           |
| POST   | `/api/bills/:id/send`      | Render, upload to Meta, send. `{ phone? }`      |

Amounts are never trusted from the client. The server recomputes each row as
`rate x kg` (unless an explicit `amount` is supplied) and sums the total itself.

Bill numbers come from an atomic `$inc` on a counter document, so two bills
saved at the same moment can never collide. `BILL_START_NO` sets the first one.

## Setting up WhatsApp

**Step-by-step walkthrough: [../WHATSAPP-SETUP.md](../WHATSAPP-SETUP.md)** - start
there if you have not connected Meta yet. Run `npm run check:whatsapp` at any
point to see what is wrong.

What follows is the short reference version.

### 1. Register the sending number

The bill goes out from **9843081895**, so that number must be registered on a
WhatsApp Business Account (WABA).

> **This is one-way.** Once 9843081895 is on the Cloud API it can no longer be
> used in the ordinary WhatsApp or WhatsApp Business app on a phone. You must
> delete its existing WhatsApp account first, or registration fails. If the shop
> still needs it as a normal number, register a different number instead.

1. <https://business.facebook.com> - create a Business account and verify it.
2. <https://developers.facebook.com> - create an app, type **Business**, add the
   **WhatsApp** product.
3. **WhatsApp > API Setup** - note the **Phone number ID** (a long number, *not*
   the phone number). That is `WHATSAPP_PHONE_NUMBER_ID`.
4. **Add phone number**, enter 9843081895, verify by SMS or call.

While testing you can use Meta's free test number, but it only sends to
recipients you add to its allow list on that same screen.

### 2. Get a token that does not expire

The token on the API Setup page dies after 24 hours. For a real shop:

**Business Settings > Users > System Users** - add a user with the Admin role,
**Generate token**, pick your app, tick `whatsapp_business_messaging` and
`whatsapp_business_management`, set expiry **Never**. That is
`WHATSAPP_ACCESS_TOKEN`.

### 3. The 24-hour rule, and the template you need

WhatsApp only lets you send a free-form image to someone who messaged you in the
**last 24 hours**. A bill is business-initiated, so it normally needs an
**approved template**.

Leave `WHATSAPP_USE_TEMPLATE=false` while testing against your own phone (message
the business number first to open the window). For live use, create a template in
**WhatsApp Manager > Message Templates**:

- **Name:** `bill_receipt`  **Category:** Utility  **Language:** English
- **Header:** Media > **Image**
- **Body:**
  ```
  Bill {{1}} dated {{2}}. Total {{3}}. Thank you for your business.
  ```
- **Sample values:** `3455`, `09-12-2026`, `Rs. 23,670`

Approval usually takes minutes to a day. Then set `WHATSAPP_USE_TEMPLATE=true`.
The code sends those three variables in that order, with the bill image as the
header - no code change needed.

## Deploying to Vercel

Import this folder as its own Vercel project with **Root Directory =
`AMSBillingBE`**. `vercel.json` routes every request to `api/index.js`, which
exports the Express app; `app.listen()` only runs locally via `src/server.js`.

Set these environment variables in the Vercel project:

`MONGODB_URI`, `CORS_ORIGINS`, `BILL_START_NO`, `SHOP_*`,
`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, and the `WHATSAPP_USE_TEMPLATE`
group once your template is approved.

Two things that will bite you otherwise:

- **Atlas network access must allow `0.0.0.0/0`.** Vercel functions have no fixed
  outbound IP to whitelist.
- **`CORS_ORIGINS` must list your frontend's Vercel URL**, or the browser blocks
  every call.

The Mongoose connection is cached on `globalThis`, so a warm container reuses its
pool instead of opening a new one per request.

## Fonts

`assets/fonts/NotoSans-{Regular,Bold}.ttf` are committed on purpose: Vercel's
Linux runtime has almost no fonts, and without them the bill renders blank boxes.
`vercel.json` ships them with the function via `includeFiles`. Run `npm run fonts`
to re-download them. Noto Sans is under the SIL Open Font License 1.1.

## Layout

```
api/index.js          Vercel serverless entry (exports the Express app)
src/server.js         Local dev entry (app.listen)
src/app.js            Express wiring, CORS, routes
src/routes/bills.js   All bill endpoints + validation
src/services/
  billImage.js        Canvas renderer -> PNG
  whatsapp.js         Meta Graph API: media upload + send
  billMessage.js      Caption and template variables
src/models/           Mongoose schemas (Bill, Counter)
```
