# Lexicon — Personal Trilingual AI Dictionary & Adaptive Vocabulary Coach

**Lexicon** is a private, single-user, zero-cost (₹0) AI-powered dictionary and spaced-repetition quiz web app for **English**, **Hindi/Urdu**, and **Sanskrit**.

Built with **Next.js 15 (App Router)**, **TypeScript**, **Tailwind CSS v4**, **Drizzle ORM**, **Neon Serverless PostgreSQL**, and the **Google Gemini API**, it runs seamlessly on desktop and mobile browsers and is installable as a **Progressive Web App (PWA)**.

> **Core Script Rule:** Every input and every AI-generated meaning, pronunciation guide, synonym, antonym, contextual nuance, example sentence, quiz question, transcript, and feedback note is written strictly in **English (Latin/Roman) script** — no Devanagari or Arabic/Nastaliq reading required.

---

## Table of Contents

- [Key Capabilities & Features](#key-capabilities--features)
  - [1. Database-First Word & Context Lookup](#1-database-first-word--context-lookup)
  - [2. Fast Live Suggestions & Opt-In Spelling Corrections](#2-fast-live-suggestions--opt-in-spelling-corrections)
  - [3. Structured Rich Word Detail Card](#3-structured-rich-word-detail-card)
  - [4. Three Dedicated Dictionaries & Smart Management](#4-three-dedicated-dictionaries--smart-management)
  - [5. Adaptive SM-2 Quiz Studio (Voice & Written)](#5-adaptive-sm-2-quiz-studio-voice--written)
  - [6. Editorial UI, Mobile Ergonomics & PWA](#6-editorial-ui-mobile-ergonomics--pwa)
- [Security & Privacy Architecture](#security--privacy-architecture)
- [Zero-Cost Tech Stack](#zero-cost-tech-stack)
- [Project Structure](#project-structure)
- [Quick Start (Local Setup)](#quick-start-local-setup)
- [Environment Variables](#environment-variables)
- [Zero-Cost Deployment (Vercel + Neon + Gemini)](#zero-cost-deployment-vercel--neon--gemini)
- [Installing as a Mobile PWA](#installing-as-a-mobile-pwa)
- [Available Scripts](#available-scripts)
- [API Overview](#api-overview)
- [Limitations & Trade-Offs](#limitations--trade-offs)
- [Documentation Maintenance](#documentation-maintenance)

---

## Key Capabilities & Features

### 1. Database-First Word & Context Lookup
- **Two Homepage Tabs** (`Word` and `Context`) with a YouTube-style bottom navigation bar and smooth **60fps left/right swipe transitions** (works even when the swipe starts directly on top of an input or textarea).
- **Language Selector Pill:** `Auto-detect` (default), `English`, `Hindi/Urdu`, or `Sanskrit`.
- **Zero-Waste Caching:**
  - Normalizes every query (trim, lowercase, collapse whitespace) and checks PostgreSQL first.
  - Saved entries load instantly with **0 AI API calls**, incrementing `search_count` and updating `last_searched_at`.
  - Gemini is called **only** for new lookups (or when you explicitly click **Refresh with AI**).
- **Context-Aware Search (`Context` tab):**
  - Enter a full sentence or phrase (e.g., *"mar mar ke bukani banadunga"*) and a target word (*"bukani"*).
  - Interprets regional, colloquial, idiomatic, poetic, or slang meanings **specifically for that sentence**.
  - Stored separately via a composite unique index on `(normalized_word, language, normalized_context)` so context entries never overwrite standard (`NULL`-context) word definitions.
- **Auto-Clear Inputs:** Inputs clear and blur automatically after a valid search so the result card is immediately readable (preserved only if validation fails).

### 2. Fast Live Suggestions & Opt-In Spelling Corrections
- **Multi-Source Autocomplete (`/api/suggest`)** debounced at ~130ms with `AbortController` cancellation, client `Map` cache, and server-side LRU cache:
  1. Instant saved words from your database (exact, prefix, and fuzzy match — badged **"Saved"**).
  2. Real-time prefix & spelling suggestions via **Datamuse API** (English/Auto) and **Google Suggest** (English, Romanized Hindi/Urdu, Romanized Sanskrit), stripped of web-search noise.
- **Strict No-Auto-Correct Rule:** Suggestions are strictly opt-in. Clicking/tapping a suggestion searches that suggested word; pressing Enter or clicking Search submits the **exact raw term you typed**.
- **Top-Level Portal Dropdown:** Rendered via `createPortal` to `document.body` (`z-[9999]`) so suggestions are never clipped behind swipe containers or Recent Words.

### 3. Structured Rich Word Detail Card
Every word entry renders cleanly with:
- **Word & Language Badge** (English: Indigo, Hindi/Urdu: Terracotta/Amber, Sanskrit: Saffron Gold) plus **"Cached • Instant"** vs. **"AI Lookup"** badge.
- **Pronunciation Guide:** Easy phonetic respelling (e.g., `suh-KOON`), syllable breakdown, IPA, and a one-tap **Listen** button powered by the browser's free Web Speech API (`window.speechSynthesis`).
- **Context Quote Callout** (shown only when a word was saved with a `context_sentence`).
- **Core Meaning** in crisp, readable English.
- **Parts of Speech & Grammatical Usage** notes.
- **Contextual Meanings** (everyday vs. literary/poetic/formal/philosophical nuances).
- **Same-Language Synonyms & Antonyms** rendered as clickable chips (kept in the word's own language in Roman script; tapping looks up that word immediately).
- **2–3 Example Sentences** in the word's own language (with English translations for Hindi/Urdu and Sanskrit).
- **Smart Word Editing & Duplicate Merging:**
  - Inline **Edit** button on any card to update the word spelling, language dictionary, or context sentence.
  - **Save Changes (Instant, 0 AI calls)** or **Save & Re-fetch AI Meaning**.
  - **Proactive 1-Tap Rename Chip** when Gemini flags a likely typo (`suggested_correction`), with safe conflict detection and 1-tap **Merge & remove misspelled entry** if the corrected word already exists.

### 4. Three Dedicated Dictionaries & Smart Management
- **Separate A–Z Dictionaries:** `English`, `Hindi/Urdu`, and `Sanskrit`, reachable from the refined slide-over navigation drawer with **live word-count badges** and **Quiz due counts**.
- **Instant Client-Side Caching (SWR):** Background prefetching after unlock makes switching between Home, Quiz, and all 3 dictionaries feel instantaneous.
- **In-Dictionary Search & Sorting:** Toggle `A–Z`, `Z–A`, or `Recent`; filter instantaneously across words, meanings, and synonyms.
- **True Origin Back Navigation:** Opening a word from any dictionary or the Home `Context` tab preserves origin state across both the in-app **Back** button and the browser/phone hardware **Back** button.
- **Long-Press Multi-Select & Floating Delete Bar:** Hold any word card on Home or inside any dictionary to select multiple items; a portalized **fixed floating bar** offers selected count, Select All / Clear, and optimistic bulk deletion.
- **Safe Backups:** One-click **Export CSV / JSON** (per dictionary or entire database) routed through authenticated fetch downloads with CSV formula-injection protection for Google Sheets.

### 5. Adaptive SM-2 Quiz Studio (Voice & Written)
- **SM-2 Spaced Repetition (`word_mastery`):** Tracks `mastery_score` (0–100), `ease_factor`, `interval_days` (`1 → 3 → 7 → 14 → 30+`), `streak`, and `weak_areas`.
- **Adaptive Word Selection:** Mixes ~60% due/weak words, ~25% untested/new words, and ~15% mastered words for long-term retention.
- **Adaptive Difficulty Questions** generated strictly from your saved dictionary in Roman script:
  - Low mastery (`0–39`): Core meaning & synonym/antonym recall.
  - Medium mastery (`40–74`): Context/scenario & grammatical usage.
  - High mastery (`75+`): Active sentence creation.
- **Mode 1 — Talk with Quiz Master (Hands-Free Universal Voice):**
  - Uses **`MediaRecorder` + `AudioContext` Voice Activity Detection (VAD) + Gemini Multimodal Audio** (zero reliance on `SpeechRecognition` / `webkitSpeechRecognition`), so it works reliably on **Brave PC, Brave Mobile, Chrome, Edge, and Safari**.
  - **Media/Music Volume Friendly:** Uses `{ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }` with a strict **half-duplex mic lifecycle** — all microphone tracks and `AudioContext` are closed before grading and during TTS playback so phone volume buttons control **Media/Music volume** instead of Call volume.
  - Live RMS volume ring & level bars, ~2.0s silence auto-submit after speech, ~7s no-speech gentle retry, 20s max answer cap, and fallback **Done Speaking / Pause / Skip / Stop Quiz** buttons.
  - Hands-free voice commands: `"repeat"`, `"hint"`, `"skip"`, `"stop quiz"`.
- **Mode 2 — Written Test (Type or Mic):**
  - Clean multiline input with a per-question **Mic button** powered by `MediaRecorder` + `/api/quiz/transcribe`.
  - Optional hint toggle, Previous/Next navigation, and batch grading.
- **Isolated Multi-Scope Analytics (`Overall`, `English`, `Hindi/Urdu`, `Sanskrit`):**
  - Independent score trend SVG chart, average score, recent-5 vs. previous-5 delta, mastery breakdown bar, weak words, strongest skills, and a **3-Language Snapshot** on Overall view.
  - Scorecard compares each quiz strictly against the **matching language scope's** historical average.
- **Past Quiz Review & Re-attempt:**
  - Tap any entry in **Recent Quizzes** to inspect the full Q&A breakdown (question, your answer, score `/10`, AI feedback, reference example).
  - **Re-attempt (Talk)** or **Re-attempt (Written)** to generate a fresh quiz on those exact same words.
- **Storage-Saving Quiz Deletion:**
  - Delete Q&A details for an individual quiz or **Clear All Details** to hard-delete heavy `quiz_attempts` rows while preserving lightweight `quiz_sessions` score rows and compact `language_scores` maps — **progress graphs, averages, and word mastery stay permanently intact**.

### 6. Editorial UI, Mobile Ergonomics & PWA
- **Warm Paper-Ivory Light Mode** (`#FAF9F6`) and **Sleek Charcoal Dark Mode** (`#121212`) with Newsreader (editorial serif) + Inter (UI sans-serif) typography.
- **Adaptive Responsive Layout:** Overflow-safe single-column mobile layout (`360px–430px+`, 44px–48px+ tap targets) and spacious centered multi-column desktop layout (`max-w-4xl` on Quiz Studio, `max-w-3xl` reading column elsewhere).
- **Keyboard Shortcuts:** `/` to focus search, `Esc` to close drawers/modals/dropdowns, arrow keys to navigate suggestions.
- **Suppressed Browser Autofill Icons:** Dictionary inputs use `type="search"`, neutral field names, `autoComplete="off"`, `data-lpignore="true"`, and `data-1p-ignore="true"`, and the password login form is completely unmounted once unlocked.
- **Installable PWA:** Web manifest, vector & PNG icons, and service worker registration.

---

## Security & Privacy Architecture

Lexicon is built with defense-in-depth for a private single-user deployment:

1. **Dual-Layer Session Binding (`HttpOnly` Session Cookie + `sessionStorage` Tab Nonce):**
   - Passwords are stored strictly as salted `scrypt` hashes (`APP_PASSWORD_HASH`) and verified with `crypto.timingSafeEqual`.
   - Login issues a random 32-byte hex `tabNonce` embedded inside an HS256 JWT (12h server-side ceiling) placed in an `HttpOnly`, `Secure` (prod), `SameSite=Strict`, `Path=/` **session cookie (no `maxAge` or `expires`)**, and returns `tabNonce` to be stored **only in `window.sessionStorage`**.
   - Every authenticated API call attaches `X-Session-Tab-Token`. The server requires **both** the valid cookie and a timing-safe match to the JWT's `tabNonce` — failing closed with `401 Unauthorized` if either is missing or forged.
   - **Result:** Refreshing an unlocked page stays logged in; opening a new tab, closing the browser, or swiping the app out of Recent Apps on mobile wipes `sessionStorage`, clears any stale cookie, and **strictly requires the password again**.
2. **Fail-Closed Client Auth Gate:** Private routes (`/`, `/dictionary/[language]`, `/quiz`) render only a minimal spinner inside `<AuthGate>` until `GET /api/auth/session` confirms both layers. Zero private UI or data leaks before unlock.
3. **Rate Limiting & Quota Protection:**
   - Login brute-force lockout: **5 failed attempts per 15 minutes per IP** (`429 Too Many Requests` + `Retry-After`).
   - Uncached AI word searches & quiz AI endpoints are rate-limited to protect your Gemini free-tier quota.
4. **Injection, XSS & CSRF Defenses:**
   - Parameterized Drizzle ORM queries everywhere (zero raw interpolated SQL).
   - Strict `Zod` validation on all inputs (English-script rules, length caps, UUID checks).
   - Hardened prompt-injection delimiters (`<target_word>`, `<context_sentence>`, `<user_answer>`, `<question_meta>`) instructing Gemini to treat user text/audio strictly as data.
   - `Origin`/`Host` CSRF validation on state-changing routes.
   - Security headers in `next.config.ts`: `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `Permissions-Policy: camera=(), geolocation=(), microphone=(self)`.
   - Zero `dangerouslySetInnerHTML`. CSV exports neutralize formula-injection prefixes (`=`, `+`, `-`, `@`).

---

## Zero-Cost Tech Stack

| Layer | Technology | Cost / Free Tier |
| :--- | :--- | :--- |
| Framework & API | Next.js 15 (App Router) + React 19 + TypeScript | Open source (₹0) |
| Styling & Icons | Tailwind CSS v4 + Lucide React | Open source (₹0) |
| Database & ORM | Neon Serverless PostgreSQL + Drizzle ORM | 512 MB free, no 7-day pause (₹0) |
| AI & Multimodal Audio | Google Gemini (`gemini-3.5-flash-lite` default via `@google/genai`) | Google AI Studio free tier (₹0) |
| Autocomplete Helpers | Datamuse API + Google Suggest (server-proxied) | Free public endpoints (₹0) |
| Text-to-Speech | Browser Web Speech API (`window.speechSynthesis`) | Built-in, free (₹0) |
| Hosting & HTTPS | Vercel Hobby Tier | Free tier, auto-HTTPS (₹0) |
| Testing | Vitest | Open source (₹0) |

---

## Project Structure

```text
├── drizzle.config.ts              # Drizzle Kit config (auto-loads .env.local)
├── next.config.ts                 # Security headers, CSP & microphone=(self)
├── scripts/
│   └── hash-password.mjs          # CLI helper to generate APP_PASSWORD_HASH & AUTH_SECRET
├── src/
│   ├── app/
│   │   ├── page.tsx               # Home (Word & Context search, wrapped in AuthGate)
│   │   ├── dictionary/[language]/ # English, Hindi/Urdu, Sanskrit A–Z dictionaries
│   │   ├── quiz/                  # Adaptive Quiz Studio (Voice, Written, Review, Analytics)
│   │   ├── manifest.webmanifest/  # PWA web manifest
│   │   └── api/
│   │       ├── auth/              # login, logout, session
│   │       ├── search/            # DB-first Word & Context lookup + Gemini fallback
│   │       ├── suggest/           # Fast DB + Datamuse + Google Suggest autocomplete
│   │       ├── words/             # CRUD, counts, bulk-delete, merge
│   │       ├── export/            # Authenticated CSV & JSON backup exports
│   │       └── quiz/              # stats, generate, evaluate, evaluate-audio, transcribe, complete, sessions/[id], sessions/prune-all
│   ├── components/                # UI shell, AuthGate, PasswordGate, HomeWorkspace, DictionaryView, WordCard, EditWordModal, QuizWorkspace, TalkQuizMode, WrittenQuizMode, QuizReviewView, QuizScorecard, QuizScoreChart, LexiconCacheProvider
│   ├── db/
│   │   ├── index.ts               # Neon + Drizzle singleton connection
│   │   └── schema.ts              # words, word_mastery, quiz_sessions, quiz_attempts
│   └── lib/
│       ├── auth.ts                # scrypt hashing, JWT + tabNonce verification, session cookies
│       ├── client-auth.ts         # sessionStorage token, authFetch(), authenticated export download
│       ├── audio-recorder.ts      # Half-duplex MediaRecorder + AudioContext VAD + media-volume constraints
│       ├── gemini.ts              # Structured dictionary lookup & resilient schema coercion
│       ├── quiz-ai.ts             # Quiz generation, text grading, multimodal audio grading & transcription
│       ├── quiz-engine.ts         # SM-2 spaced repetition, adaptive selection, trend math
│       ├── quiz-repository.ts     # DB queries, isolated per-language stats, storage-saving pruning
│       ├── spelling.ts / fuzzy.ts # Multi-source autocomplete & edit-distance helpers
│       ├── rate-limit.ts / csrf.ts / validation.ts / export.ts
└── tests/                         # Vitest suite (security, auth, quiz SM-2, validation, API guards)
```

---

## Quick Start (Local Setup)

### Prerequisites
- **Node.js** `20+` (tested on Node `24.11.0`) and `npm`
- A free [Google AI Studio API key](https://aistudio.google.com/apikey)
- A free [Neon PostgreSQL](https://neon.tech) database connection string

### 1. Clone & Install Dependencies

```bash
git clone https://github.com/vikas494/My_Dictionary.git
cd My_Dictionary
npm install
```

### 2. Generate Your Password Hash & Session Secret

```bash
npm run hash-password
```

Enter a strong master password (minimum 8 characters) and copy the printed `APP_PASSWORD_HASH` and `AUTH_SECRET` values.

### 3. Configure `.env.local`

Copy `.env.example` to `.env.local` and fill in your credentials (**never commit `.env.local`**):

```bash
cp .env.example .env.local
```

```env
GEMINI_API_KEY="your_google_ai_studio_api_key"
DATABASE_URL="postgresql://user:pass@ep-example.region.aws.neon.tech/neondb?sslmode=require"
APP_PASSWORD_HASH="scrypt$..."
AUTH_SECRET="your_64_char_random_hex_secret"
# Optional model override (default: gemini-3.5-flash-lite)
# GEMINI_MODEL="gemini-3.5-flash-lite"
```

### 4. Push the Database Schema to Neon

```bash
npm run db:push
```

This creates `words`, `word_mastery`, `quiz_sessions`, `quiz_attempts`, the `language` enum, and all required indexes.

### 5. Run Locally

```bash
npm run dev
```

Open `http://localhost:3000`, enter your master password, and start saving words!

---

## Environment Variables

| Variable | Required | Description |
| :--- | :---: | :--- |
| `GEMINI_API_KEY` | Yes | Google AI Studio API key used strictly server-side for lookups, quiz generation, text/audio grading, and transcription. |
| `DATABASE_URL` | Yes | Neon PostgreSQL pooled or direct URI (`sslmode=require`). |
| `APP_PASSWORD_HASH` | Yes | Salted `scrypt` password hash generated via `npm run hash-password`. |
| `AUTH_SECRET` | Yes | Random secret (minimum 32 characters) used to sign HS256 session JWTs. |
| `GEMINI_MODEL` | No | Overrides the default Gemini model (`gemini-3.5-flash-lite`). |

---

## Zero-Cost Deployment (Vercel + Neon + Gemini)

See [DEPLOY.md](./DEPLOY.md) for the condensed checklist:

1. Push your fork/copy to a **private** GitHub repository (confirm `.env.local` is ignored by Git).
2. Import the repository in [Vercel](https://vercel.com/new).
3. Add `GEMINI_API_KEY`, `DATABASE_URL`, `APP_PASSWORD_HASH`, and `AUTH_SECRET` (plus optional `GEMINI_MODEL`) under **Environment Variables**.
4. Click **Deploy** — Vercel provisions HTTPS automatically on the Hobby free tier.

---

## Installing as a Mobile PWA

- **Android (Chrome / Brave):** Open your deployed URL → tap **⋮** → **Install app** / **Add to Home screen**.
- **iPhone (Safari):** Open your deployed URL → tap **Share** → **Add to Home Screen**.

---

## Available Scripts

```bash
npm run dev            # Start local Next.js development server
npm run build          # Create optimized production build
npm run start          # Run production server locally
npm run typecheck      # Strict TypeScript check (tsc --noEmit)
npm run lint           # ESLint check across repository
npm test               # Run Vitest unit, quiz & security test suite
npm run hash-password  # Generate APP_PASSWORD_HASH and AUTH_SECRET
npm run db:push        # Push Drizzle schema changes to Neon PostgreSQL
npm run db:generate    # Generate Drizzle migration files
npm run db:studio      # Open Drizzle Studio database inspector
```

---

## API Overview

All routes below (except `/api/auth/login`, `/api/auth/logout`, `/api/auth/session`) require **both** a valid `HttpOnly` session cookie **and** matching `X-Session-Tab-Token` header, plus CSRF origin validation on state-changing requests.

| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/api/auth/login` | `POST` | Verifies password (`scrypt` + `timingSafeEqual`), enforces 5/15m IP lockout, sets session cookie & returns `tabNonce`. |
| `/api/auth/logout` | `POST` | Clears the `HttpOnly` session cookie (`maxAge: 0`). |
| `/api/auth/session` | `GET` | Validates cookie + `X-Session-Tab-Token` pair. |
| `/api/suggest` | `GET` | Fast DB + Datamuse + Google Suggest autocomplete & spelling suggestions. |
| `/api/search` | `POST` | DB-first `word` or `context` lookup with Gemini fallback (`refresh: true` to regenerate). |
| `/api/words` | `GET` | Lists saved words with filtering, sorting (`az`/`za`/`recent`), and counts. |
| `/api/words/counts` | `GET` | Single-query per-language word counts for drawer badges. |
| `/api/words/[id]` | `GET` / `PATCH` / `DELETE` | Fetch, edit/re-fetch (with duplicate conflict detection), or delete a word. |
| `/api/words/bulk-delete` | `POST` | Bulk deletes multiple selected word IDs. |
| `/api/words/merge` | `POST` | Safely merges a misspelled duplicate entry into an existing target word. |
| `/api/export` | `GET` | Streams formula-safe CSV or JSON backup (`?language=all|english|hindi_urdu|sanskrit&format=csv|json`). |
| `/api/quiz/stats` | `GET` | Isolated analytics for `all`, `english`, `hindi_urdu`, and `sanskrit` plus 3-language snapshot. |
| `/api/quiz/generate` | `POST` | Adaptive SM-2 quiz generation (or targeted `wordIds` re-attempt). |
| `/api/quiz/evaluate` | `POST` | Grades one or more written quiz answers via Gemini. |
| `/api/quiz/evaluate-audio` | `POST` | Single-call multimodal audio transcription, voice command detection, and grading (`<= 2 MB`). |
| `/api/quiz/transcribe` | `POST` | Transcribes Written Mode mic dictation into Roman script (`<= 2 MB`). |
| `/api/quiz/complete` | `POST` | Saves session, attempts, compact `language_scores`, and updates SM-2 `word_mastery`. |
| `/api/quiz/sessions/[id]` | `GET` / `DELETE` | Reads full past quiz Q&A or prunes Q&A details while preserving scores & graphs. |
| `/api/quiz/sessions/prune-all` | `DELETE` | Prunes Q&A details across all past quizzes while keeping scores, graphs & mastery intact. |

---

## Limitations & Trade-Offs

To keep Lexicon **100% free (₹0)**, fast, and minimal, the following intentional limitations apply:

1. **Single-User Architecture:** Designed for one owner with one shared master password — there are no multi-user accounts, OAuth logins, or shared/public dictionary feeds.
2. **Roman/English Script Only:** By design, Devanagari and Arabic/Nastaliq inputs and outputs are rejected/filtered. Words are displayed strictly in transliterated English script.
3. **Free-Tier AI Rate Limits & Latency:** New uncached word lookups, quiz generation, voice grading, and dictation depend on Google AI Studio's free-tier quota (which can occasionally return `429` or `503` during peak load). Default model is `gemini-3.5-flash-lite` (override with `GEMINI_MODEL` if your key supports another model).
4. **In-Memory Rate Limiters & Suggestion Cache:** Serverless instances on Vercel do not share RAM, so brute-force login counters, AI rate limits, and `/api/suggest` LRU caches reset across cold starts/instances. For distributed enforcement, swap `src/lib/rate-limit.ts` for an external store like Upstash Redis.
5. **Voice Recording & TTS Constraints:**
   - Talking Quiz & Written Mode mic require microphone permission and internet access (audio clips are graded/transcribed via Gemini).
   - Each spoken audio clip is capped at **20 seconds / 2 MB** to stay fast and safe on free tiers.
   - Text-to-speech (`window.speechSynthesis`) voice quality and accent vary by OS and browser, especially for Romanized Hindi/Urdu and Sanskrit terms.
   - Because recording is half-duplex (to keep Android/iOS on Media/Music volume), you cannot interrupt the AI mid-sentence by speaking.
6. **Strict Session Behavior:** Because authentication binds to `sessionStorage`, opening a second tab, closing the browser, or swiping the app out of Recent Apps on mobile **intentionally** signs you out and prompts for your password again.
7. **Dictionary List Cache Cap:** Client-side dictionary prefetch fetches up to 500 entries per language for instant switching. Very large personal dictionaries (thousands of words per language) may benefit from server-side pagination in the future.
8. **Online Required for New Lookups & Quizzes:** Although Lexicon is installable as a PWA with instant client caching during a session, an internet connection is required for authentication, Neon DB sync, autocomplete APIs, and AI calls.
9. **Quiz Unlock Requirement:** At least **3 saved words** are required in the selected language scope before launching a quiz.

---

## Documentation Maintenance

Keep this `README.md` synchronized with every feature, schema, API, environment variable, or behavior update so any user cloning the repository always has accurate setup instructions, capabilities, and limitations.

---

## License

Personal project by **Vikas** — feel free to fork and self-host your own private instance.
