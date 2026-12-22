# Zero-Cost (₹0) Deployment Guide — Lexicon AI Dictionary

Deploy your private English, Hindi/Urdu, and Sanskrit AI dictionary on **Vercel + Neon Postgres + Google Gemini** with **no credit card required**.

---

## Step 1: Get a Free `GEMINI_API_KEY` (Google AI Studio)

1. Go to [Google AI Studio API Keys](https://aistudio.google.com/apikey).
2. Sign in with your Google account.
3. Click **Create API key** and copy the key (`AIza...`).
4. This uses the free tier for `gemini-3.5-flash-lite` (no billing setup required). You can optionally override the model with `GEMINI_MODEL`.

---

## Step 2: Create a Free Neon PostgreSQL Database (`DATABASE_URL`)

1. Sign up at [Neon](https://neon.tech) (free tier: 512 MB storage — enough for 100,000+ rich word entries, no 7-day auto-pause).
2. Click **Create Project** and choose the region closest to you (e.g., Singapore / Mumbai / AWS ap-south-1 if available).
3. Copy the **Connection String** (Pooled or Direct PostgreSQL URI starting with `postgresql://...&sslmode=require`).

---

## Step 3: Generate Your Password Hash & Session Secret

In your project terminal (inside `v:\Projects\5th_Sem\Dictionary app`):

```bash
npm run hash-password
```

Enter a strong master password (min 8 characters). Copy the two printed lines:
- `APP_PASSWORD_HASH="scrypt$..."`
- `AUTH_SECRET="..."`

*(Optional: save them in a local `.env.local` file for local testing — `.env.local` is already in `.gitignore`.)*

---

## Step 4: Push the Database Schema to Neon

Set `DATABASE_URL` in `.env.local` (or your terminal session) and run:

```bash
npm run db:push
```

This creates the `words` table, the `language` enum, and all three indexes (`unique (normalized_word, language)`, B-tree `(language, normalized_word)`, and `last_searched_at DESC`).

---

## Step 5: Deploy to Vercel for ₹0

1. Push this repository to a **private** GitHub repository.
2. Go to [Vercel](https://vercel.com/new) and import that repository.
3. Under **Environment Variables**, add all four secrets:
   - `GEMINI_API_KEY`
   - `DATABASE_URL`
   - `APP_PASSWORD_HASH`
   - `AUTH_SECRET`
4. Click **Deploy**.

Vercel automatically builds Next.js, provisions HTTPS, and serves your app globally for ₹0.

---

## Step 6: Install as a Mobile PWA

- **Android (Chrome)**: Open your Vercel URL → unlock → tap **⋮** → **Add to Home screen / Install app**.
- **iPhone (Safari)**: Open your Vercel URL → unlock → tap **Share** → **Add to Home Screen**.

---

## Quick Local Development Commands

```bash
npm run dev           # Start local dev server
npm run typecheck     # TypeScript strict check
npm run lint          # ESLint check
npm test              # Run Vitest unit & security test suite
npm run build         # Production build verification
npm run hash-password # Generate APP_PASSWORD_HASH and AUTH_SECRET
npm run db:push       # Push Drizzle schema to Neon PostgreSQL
```

---

## Security Notes

- Every API route (except `/api/auth/login`, `/api/auth/logout`, `/api/auth/session`) requires a signed `HttpOnly`, `Secure`, `SameSite=Strict` session cookie.
- Login is rate-limited to **5 failed attempts per 15 minutes per IP**.
- Uncached AI searches are capped at **20 requests per minute** to protect your free-tier Gemini quota.
- CSV exports neutralize formula injection (`=`, `+`, `-`, `@`) so backups open safely in Google Sheets.
- All serverless rate limiters are in-memory (ideal for a zero-cost single-user Vercel app). If you ever want distributed cross-instance limiting, swap `src/lib/rate-limit.ts` for Upstash Redis free tier.
