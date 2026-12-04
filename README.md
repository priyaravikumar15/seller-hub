# Seller Hub

A mobile-first business app for small resellers who sell through stalls, Instagram and WhatsApp.
Built for **Cheapokart** by Mirvado. Works for many sellers, each with their own private data.

- **Frontend:** React 18 + Vite, installable on phones as an app (PWA)
- **Backend:** Python, FastAPI
- **Database:** PostgreSQL

## What it does

| Screen | Features |
|---|---|
| Home | Sales this month, new order alerts with Accept / Decline, in transit, payments due, low stock |
| Stock (Inventory) | Stock per location (Online, Store / stall, more later), reserved pieces, receive, transfer, adjust, **bulk upload (CSV / Excel)** with preview, export, full movement history |
| Products | Add product with photos, auto caption, **publish to Shop page + Instagram + WhatsApp catalogue**, share to WhatsApp groups / status |
| Orders | Manual orders (Instagram DMs, WhatsApp, calls), filters, search, accept reserves stock |
| Order details | Timeline **New → Confirmed → Packed → Shipped → Out for delivery → Delivered**, courier + tracking ID, cancel / return (stock goes back), payment, **WhatsApp update button** |
| Stall | Events, tap-to-bill, UPI QR for the total, **bill sent on WhatsApp**, works offline (bills sync later), event summary |
| QR | Shop QR poster with scan counting per event, download PNG, print / save as PDF |
| Reports | Sales by month (online vs stall), profit, by source, best sellers, best events, CSV exports |
| Settings | Business profile, UPI, hashtags, demo mode, Instagram / WhatsApp connection, staff accounts, stock locations |
| Shop page | Public page for customers (`/#/shop/your-slug`): browse, cart, order. New orders alert the seller |

**Demo logins** (created automatically on first start):
- Owner: `demo@cheapokart.in` / `demo1234`
- Staff: `staff@cheapokart.in` / `demo1234`

---

## Run it on your computer

### Option A: Docker (easiest, one command)

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/).
2. In this folder run:
   ```bash
   docker compose up --build
   ```
3. Open **http://localhost:8000** and tap "Use demo account".

Stop with `Ctrl + C`. Data is kept in a Docker volume. To start fresh: `docker compose down -v`.

### Option B: Run each part yourself (best while developing)

You need **Python 3.10+**, **Node.js 18+** and **PostgreSQL 14+**.

**1. Create the database** (once)
```bash
# macOS / Linux
psql -U postgres -c "CREATE USER sellerhub WITH PASSWORD 'sellerhub';"
psql -U postgres -c "CREATE DATABASE sellerhub OWNER sellerhub;"
```
On Windows, run the same two SQL lines in pgAdmin or "SQL Shell (psql)".
Or just start Postgres with Docker: `docker compose up db`

**2. Start the backend** (terminal 1)
```bash
cd backend
python -m venv .venv
# macOS / Linux:
source .venv/bin/activate
# Windows (PowerShell):
.venv\Scripts\Activate.ps1

pip install -r requirements.txt
cp .env.example .env          # Windows: copy .env.example .env
uvicorn app.main:app --reload --port 8000
```
Tables and demo data are created automatically. API docs: http://localhost:8000/docs

**3. Start the frontend** (terminal 2)
```bash
cd frontend
npm install
npm run dev
```
Open **http://localhost:5173**. To try it on your phone on the same Wi-Fi, open `http://YOUR-COMPUTER-IP:5173`.

---

## Deploy online to show clients (free)

The Dockerfile builds the React app and serves it from FastAPI, so you deploy **one service + one database**.

### Render (recommended, free tier)

1. Put this folder in a GitHub repository:
   ```bash
   git init
   git add .
   git commit -m "Seller Hub"
   git branch -M main
   git remote add origin https://github.com/YOUR-USERNAME/seller-hub.git
   git push -u origin main
   ```
2. Sign in at [render.com](https://render.com) with GitHub.
3. Click **New + → Blueprint**, pick the repository. Render reads `render.yaml` and creates the web service and the Postgres database.
4. When it asks for `PUBLIC_BASE_URL`, enter the service address (for example `https://seller-hub.onrender.com`). You can fill it in later under the service's **Environment** tab.
5. Wait for the first build (5–10 minutes), then open the URL and log in with the demo account.

Things to know about free plans (check Render's current pricing page, they change):
- The free web service **sleeps when unused**, so the first visit after a while can take about a minute. Open it a few minutes before a client meeting.
- Free Postgres databases **expire after a limited time**. Fine for demos. Use a paid plan for real clients.
- Uploaded product photos are stored on the server's disk, which **resets on every deploy** on Render. For real use, move photos to cloud storage (Supabase Storage, Cloudinary or S3).

### Other options
- **Railway / Fly.io / any VPS:** deploy with the same `Dockerfile`, add a Postgres database, set `DATABASE_URL`, `JWT_SECRET`, `PUBLIC_BASE_URL`.
- **Split hosting:** frontend on Vercel / Netlify (`npm run build`, set `VITE_API_URL` to the API URL), backend on Render. Add the frontend URL to `CORS_ORIGINS`.

### Install it on a phone
Open the deployed link in Chrome (Android) → menu → **Add to Home screen / Install app**. On iPhone, open in Safari → Share → **Add to Home Screen**. It opens full screen like an app.

---

## Showing it to a client (5-minute script)

1. **Home:** "This is your whole business on one screen." Accept a new order.
2. **Products → Add product:** take a photo, enter name and price, tap **Save and publish**. Show the shop page, Instagram and WhatsApp statuses.
3. **Open the shop page** on your phone, add to cart and order. Within 20 seconds the bell rings on the owner's app.
4. **Orders:** pack → ship (enter a tracking ID) → **Send update on WhatsApp**.
5. **Stall:** tap two products, enter a number, **Save and send on WhatsApp**. Show the UPI QR and the event summary.
6. **Stock:** show online vs stall stock, transfer for an event, and **Bulk upload** with the template.
7. **QR** poster and **Reports**.

---

## What is real and what is simulated

- **Real:** everything stored in the database: stock, orders, bills, customers, reports, alerts, shop page orders.
- **WhatsApp messages** (bills, order updates, decline messages) open WhatsApp with the message typed in; the seller taps Send. This is free and needs no approval. Sending automatically needs the WhatsApp Business Cloud API with approved templates, which costs per message.
- **Instagram and WhatsApp catalogue publishing:** with **Demo mode** on (Settings), posting is **simulated** so you can demo without Meta accounts. For real posting, turn demo mode off and enter the account ID / catalogue ID and access token in Settings. You need a Meta developer app, an Instagram Business or Creator account and a commerce catalogue linked to WhatsApp Business. The code is in `backend/app/integrations.py`. It follows Meta's Graph API, but test it with your accounts before promising it to clients, since Meta changes these APIs and their approval steps.
- **WhatsApp groups and status** cannot be posted to automatically. The **Share to WhatsApp** button opens the phone's share sheet with the photo and caption.
- **New order alerts** appear while the app is open (checks every 20 seconds, with sound and a phone notification if allowed). Alerts with the app fully closed need web push, which is a good next step.

## Project structure

```
seller-hub/
├── backend/
│   ├── app/
│   │   ├── main.py            FastAPI app, serves the built React app too
│   │   ├── schema.sql         All tables (created automatically)
│   │   ├── seed.sql           Cheapokart demo data (only when the database is empty)
│   │   ├── stock.py           Stock rules: reserve, release, ship, low-stock alerts
│   │   ├── orders_core.py     Order numbers, lifecycle and status rules
│   │   ├── integrations.py    Instagram / WhatsApp catalogue publishing
│   │   ├── security.py        Passwords (PBKDF2) and login tokens (JWT)
│   │   └── routers/           auth, settings, products, inventory, orders, stall, dashboard, public
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── App.jsx            Layout, tabs, routing, notifications
│   │   ├── api.js, util.js
│   │   ├── components/ui.jsx  Sheet, Pill, Toast, Field…
│   │   └── pages/             Home, Inventory, Products, Orders, OrderDetail, Stall, QR, Reports, Settings, Shop…
│   └── public/                PWA manifest, service worker, icons
├── Dockerfile, docker-compose.yml, render.yaml
```

## How stock works

Each product has stock **per location**. `available = quantity − reserved`.
- **Online stock** is used by shop page, Instagram and WhatsApp orders. Accepting an order **reserves** pieces; shipping removes them; cancelling releases them; a return adds them back. When online stock is 0, the product hides from the shop page.
- **Store / stall stock** is used by stall bills.
- Every change is logged in `stock_movements` with reason, reference and user.

## Settings (environment variables)

| Name | Meaning |
|---|---|
| `DATABASE_URL` | Postgres connection, e.g. `postgresql://user:pass@host:5432/db` |
| `JWT_SECRET` | Long random text used to sign logins. **Change it in production.** |
| `SEED_DEMO` | `true` loads Cheapokart demo data into an empty database |
| `PUBLIC_BASE_URL` | Public address of the app (needed for Instagram / WhatsApp image links) |
| `CORS_ORIGINS` | Allowed frontend addresses when hosted separately, comma-separated |
| `VITE_API_URL` | (frontend build) API address when it is on another domain |

## Good next steps for a real client
1. Phone OTP login (MSG91, Twilio or Firebase).
2. Web push notifications for orders when the app is closed.
3. Photo storage in the cloud (Supabase Storage / Cloudinary / S3).
4. Real Instagram + WhatsApp catalogue connection, tested with the client's Meta accounts.
5. Automatic WhatsApp messages through the Cloud API (paid per message).
6. Subscription billing for other resellers (Razorpay).
7. Tamil language option.
