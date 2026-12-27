# Bethu Ramesh Lorry Transport — Fleet Management Web Application

A professional, secure, responsive, and bilingual (**English / తెలుగు**) full-stack Fleet Management Web Application for **Bethu Ramesh Lorry Transport** managing lorries **TS25T2139** (Lorry 1) and **TS20T2889** (Lorry 2).

## Architecture Overview

- **Frontend (`client/`)**: React 18, TypeScript, Vite, Tailwind CSS, Recharts, React Router, bilingual EN/TE i18n context.
- **Backend (`server/`)**: Node.js, Express, TypeScript REST APIs, Zod validation, Helmet security headers, rate limiting, JWT + `httpOnly` cookie authentication with token versioning & RBAC.
- **Database (`server/db/schema.sql`)**: Complete **16-table PostgreSQL schema** with foreign keys and indexes.
  - **Local out-of-the-box**: Uses embedded **PostgreSQL (PGlite)** persisted at `server/data/pgdata` when `DATABASE_URL` is blank.
  - **Production**: Connects directly to managed PostgreSQL (Render, Neon, Supabase, AWS RDS) when `DATABASE_URL` is configured.
- **Private Receipt & Document Storage (`server/src/storage/index.ts`)**:
  - **Production**: AWS S3 (or S3-compatible R2/MinIO) private bucket with AES-256 server-side encryption when S3 env vars are set.
  - **Local**: Private non-static directory (`server/private_uploads/`) with magic-byte validation, randomized UUID object keys, and strictly authenticated + role-authorized streaming via `/api/receipts/:id/file`.

## 16 PostgreSQL Tables

1. `users`
2. `vehicles`
3. `drivers`
4. `customers`
5. `trips`
6. `trip_receipts`
7. `expenses`
8. `fastag_transactions`
9. `fuel_records`
10. `salary_records`
11. `salary_payments`
12. `customer_payments`
13. `vehicle_documents`
14. `maintenance_records`
15. `notifications`
16. `audit_logs`

## Demonstration Accounts (Server-Seeded, Hashed with bcryptjs)

No passwords are hardcoded in frontend code. Initial passwords are configured via `server/.env` (see `server/.env.example`):

| Account | Username | Role | Assigned Lorry | Default Dev Password (`server/.env.example`) |
|---|---|---|---|---|
| **Owner** | `owner` | Owner (Admin) | All Lorries | `Owner@2139` *(change immediately in production)* |
| **Driver 1** | `driver1` | Driver (Restricted) | `TS25T2139` | `Driver1@2139` *(change immediately in production)* |
| **Driver 2** | `driver2` | Driver (Restricted) | `TS20T2889` | `Driver2@2889` *(change immediately in production)* |

> **IMPORTANT**: Demonstration sample trips, receipts, FASTag entries, diesel records, and salaries are clearly marked with a `DEMO` badge and `is_demo = TRUE` in the database.

## Quick Start (Local Development)

```bash
# 1. Install dependencies (server & client)
npm run install:all

# 2. Optional: configure environment variables
cp server/.env.example server/.env

# 3. Start backend API (http://localhost:5000)
npm run dev:server

# 4. In a second terminal, start React frontend (http://localhost:5173)
npm run dev:client
```

## Automated Verification & Build

```bash
# Typecheck & build backend and frontend
npm run build

# Run automated API, RBAC, multi-receipt upload, isolation, diesel math & XLSX/PDF/CSV export suite
npm run test:api
```

## Optional Local PostgreSQL via Docker

```bash
docker compose up -d postgres
# Then set DATABASE_URL=postgresql://brlt_admin:change_me_local_dev@localhost:5432/brlt_fleet in server/.env
```

## Production Deployment Guide (Netlify Frontend + Render Backend + PostgreSQL)

> **Why Render instead of Vercel for the backend?**
> Render runs a persistent Node.js server that supports long-lived real-time SSE connections (`/api/realtime/stream`), large multi-receipt file uploads (`multer`), PostgreSQL connection pooling, and PDF/Excel report generation without serverless timeout limits.

### Step 1: Push Your Code to GitHub
Create a **private** GitHub repository and push this entire `lorry/` folder (`client/`, `server/`, `render.yaml`, `README.md`).

### Step 2: Deploy Backend + PostgreSQL on Render (`render.yaml`)
1. Go to https://dashboard.render.com → **New** → **Blueprint** and connect your GitHub repo.
2. Render automatically detects [`render.yaml`](./render.yaml) and provisions:
   - **`brlt-fleet-db`** — Managed PostgreSQL database
   - **`brlt-fleet-api`** — Express TypeScript API service
3. Fill in the prompted environment variables:
   - `INITIAL_OWNER_PASSWORD` — strong password for `owner`
   - `INITIAL_DRIVER1_PASSWORD` — strong password for `driver1` (`TS25T2139`)
   - `INITIAL_DRIVER2_PASSWORD` — strong password for `driver2` (`TS20T2889`)
   - `CORS_ORIGIN` — set after Step 3 (e.g. `https://brlt-transport.netlify.app`)
4. On first boot, the server automatically creates all **16 tables** and bootstraps your clean live `owner`, `driver1` (`TS25T2139`), and `driver2` (`TS20T2889`) accounts with **zero demo data**.
5. Copy your live Render URL (e.g. `https://brlt-fleet-api.onrender.com`).

> **Important for durable receipt uploads on Render:** Render's local disk resets on restarts/redeploys. For permanent receipt storage, configure a private **AWS S3** or **Cloudflare R2** bucket and set `STORAGE_DRIVER=s3`, `S3_BUCKET`, `S3_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (and `S3_ENDPOINT` for R2).

### Step 3: Deploy Frontend on Netlify (`client/netlify.toml`)
1. Go to https://app.netlify.com → **Add new site** → **Import an existing project** → select your GitHub repo.
2. Netlify reads [`client/netlify.toml`](./client/netlify.toml) automatically:
   - **Base directory:** `client`
   - **Build command:** `npm ci && npm run build`
   - **Publish directory:** `dist`
3. Add Environment Variable in Netlify **Site Configuration → Environment Variables**:
   - `VITE_API_URL` = `https://brlt-fleet-api.onrender.com` *(no trailing slash)*
4. Click **Deploy site**. Copy your Netlify URL (e.g. `https://brlt-transport.netlify.app`).
5. Go back to **Render → `brlt-fleet-api` → Environment** and set:
   - `CORS_ORIGIN` = `https://brlt-transport.netlify.app`
   Save and let Render redeploy (~1 min).

### Step 4: Mobile & Live Sync Verification
- Open your Netlify URL on Android / iPhone / Desktop.
- Verify the green **Live** indicator appears after login (uses short-lived single-use SSE tickets so it works reliably across Netlify ↔ Render even when mobile browsers block third-party cookies).

## Security Notes

- Passwords hashed with `bcryptjs` (12 salt rounds).
- Session expiration (`JWT_EXPIRES_IN`, default `12h`) + `token_version` revocation from **Settings & Security**.
- Strict backend RBAC enforced on every endpoint: drivers cannot view owner dashboard, P&L, reports, customers, audit logs, other drivers' trips, other drivers' salaries, or other drivers' receipts.
- Uploaded receipts validated by MIME type + file magic bytes + 10 MB limit, stored under randomized UUID keys outside static folders.
- CSV exports escape spreadsheet formula-injection characters.
- Owner can export full JSON database backups from **Settings & Security**.
