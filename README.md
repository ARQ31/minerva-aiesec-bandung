# Minerva - AIESEC in Bandung Marketing Buddy

![AIESEC Blue](https://img.shields.io/badge/AIESEC_in_Bandung-037EF3?style=for-the-badge)
![Next.js](https://img.shields.io/badge/Next.js_15-0B1526?style=for-the-badge)
![Knowledge Search](https://img.shields.io/badge/PDF_Search_+_FTS_Backup-0CB9C1?style=for-the-badge)
![Safety Gate](https://img.shields.io/badge/Confirm_Before_Sending-00C16E?style=for-the-badge)
![Reminders](https://img.shields.io/badge/Telegram_+_Gmail_+_Calendar-F48924?style=for-the-badge)

Minerva is an AI brand assistant and daily workflow helper for the Brand & Marketing team of AIESEC in Bandung — built for team members, mentors, Team Leaders, and admins.

In plain terms, Minerva reads all official AIESEC guideline books, checks your colors and captions against brand rules, builds interactive color/logo/product cards, drafts Google Docs Raw Material briefs, and keeps everyone on track with Google Calendar sync plus Telegram and Gmail reminders.

---

## Contents

1. [What Minerva does](#what-minerva-does)
2. [How it works](#how-it-works)
3. [Project structure](#project-structure)
4. [Quick start (local)](#quick-start-local)
5. [Configuration reference](#configuration-reference)
6. [One-time setup](#one-time-setup)
7. [Day-to-day operations](#day-to-day-operations)
8. [Testing](#testing)
9. [Deployment to Vercel](#deployment-to-vercel)
10. [Security and privacy](#security-and-privacy)
11. [Troubleshooting](#troubleshooting)

---

## What Minerva does

### System Overview: Who Uses What

```mermaid
%%{init: {"theme": "base", "themeVariables": {"lineColor": "#00C16E", "edgeLabelBackground": "#0F172A", "tertiaryTextColor": "#F8FAFC"}, "flowchart": {"curve": "linear", "nodeSpacing": 34, "rankSpacing": 68, "padding": 20}}}%%
flowchart LR
  subgraph Roles["Who Uses Minerva"]
    A("Admins")
    M("Team Members")
    L("Team Leaders")
  end

  subgraph Spaces["Where They Go"]
    Admin("Knowledge & Feedback Panel")
    Chat("AI Brand Chat, Brand Kit & Tasks")
    Tasks("Team Leader Portal & Team Tracking")
  end

  subgraph Connected["What Powers It"]
    Docs("Official Brand PDFs & Learning")
    Google("Brand Rules & Google Drive")
    Alerts("Calendar, Telegram & Gmail Alerts")
  end

  A --> Admin --> Docs
  M --> Chat --> Google
  L --> Tasks --> Alerts

  classDef bluePill fill:#037EF3,stroke:#0A369D,stroke-width:2px,color:#FFFFFF,font-weight:bold
  classDef orangePill fill:#F48924,stroke:#BF6612,stroke-width:2px,color:#0B1526,font-weight:bold
  classDef purplePill fill:#7552CC,stroke:#4C2EA6,stroke-width:2px,color:#FFFFFF,font-weight:bold
  classDef creamCard fill:#F9F6EE,stroke:#037EF3,stroke-width:2px,color:#0B1526,font-weight:bold
  classDef cyanBox fill:#0CB9C1,stroke:#077A80,stroke-width:2px,color:#0B1526,font-weight:bold
  classDef greenBox fill:#00C16E,stroke:#057A46,stroke-width:2px,color:#0B1526,font-weight:bold

  class M bluePill
  class L orangePill
  class A purplePill
  class Chat,Tasks,Admin creamCard
  class Docs,Google cyanBox
  class Alerts greenBox

  style Roles fill:#EFF6FF,stroke:#93C5FD,stroke-width:1.5px,color:#0A369D
  style Spaces fill:#FFFDF7,stroke:#CBD5E1,stroke-width:1.5px,color:#0B1526
  style Connected fill:#ECFDF5,stroke:#6EE7B7,stroke-width:1.5px,color:#065F46
```

**For Brand & Marketing members (chat at `/`)**
- Clean centered Home experience with Parahyangan supergraphic edges, WIB time-aware casual Indonesian greeting, and an auto-filtering **Quick Ask** menu tailored to each role.
- **Speaks your language:** replies in casual lively Indonesian when you ask in Indonesian (or mixed Indo-English) and in lively English when you ask in English, with a gentle per-conversation tease if you repeat the same question 3+ times (resets in every new conversation, skips corrections, zero profanity).
- Answers questions from all official guideline books (BlueBook 2022, Brand Policy 2025, AIDN Brand Guidelines 2025, Just Real, Parahyangan Essence v24.1) and always cites the source page.
- Interactive visual cards: 10 official BlueBook/AIDN colors with a live readability checker, logo spacing rules, single-tab Product Naming Glossary (`GV`, `GTa`, `GTe`, `Member`, `AFL`, `LV`) with official color badges, and 3-tier approval steps.
- Automatic checks: real text/background readability scores (`check_contrast`) plus caption/product spelling checks (`lint_copy`).
- **Design review:** backend image review is built in and toggled on/off anytime at `/admin` under **Chat Features > Design image upload** (default OFF; stored in `public.app_settings` and enforced server-side with `403` when disabled).
- **Caption drafting:** every drafted caption is checked against brand rules before it is shown, complete with a copy button and pre-filled approval message.
- **Approval request:** drafts the PIC approval message and opens WhatsApp; nothing is sent until you press Send yourself.
- **Google Docs Raw Material (signed-in users):** creates formatted AIESEC in Bandung Raw Material docs (`lib/templates/raw-material-template.docx`, converted via Drive v3, with confirmation before creating) and reviews pasted Google Docs links against brand rules.
- **Onboarding journey:** 4 self-paced modules (colors, logo, products, approval) with interactive quizzes; progress is saved in the **History** drawer.
- **Chat history:** saved privately in your browser (**History** drawer, **New Chat**); keeps up to 12 recent messages (6 turns) for follow-up context.
- **My Tasks (`/cta`):** view Team Leader-assigned tasks, mark them done (or submit for Team Leader review on Drive-tracked tasks), add extra Google Drive upload emails, and connect Telegram for reminders. With Google Calendar sync on, every task also appears on your calendar (30-minute slot ending at the deadline).
- **Brand Kit (`/brand-kit`):** one-click copy for all 10 BlueBook/AIDN colors, AIDN initiative gradients, Bandung local pairs (`Organizational Branding` & `Loud & Proud / LnP` from `Parahyangan Essence v24.1`), Lato + Raleway font specimen, logo clearspace (`1/7 L, 1 W` / `1/3 L, 1/4 W`) & Do's/Don'ts, product glossary, and 3-tier PIC contacts.

**For Team Leaders (`/mentor`, `/mentor/digest`, and Chat)**:
- **Ask-First Action Assistant:** tell Minerva in plain words what you need (for example, *"Create a Review Booklet CTA for Zabalata due Friday 17:00"* or *"Remind members with open CTAs"*). Minerva prepares a preview card first — nothing is saved or sent until you click **Confirm**.
- Web portal at `/mentor`: register team members, create and edit tasks with deadlines, check Google Drive raw material/output progress, and send manual nudges.
- **Weekly Email Digest (`/mentor` & `/mentor/digest`):** automatic Sunday 19:00 WIB summary email with plain status labels, Team Leader terminology, an opt-out toggle, and one-click preview (**Send preview to me**, max 5 per hour).

**For admins (`/admin`)**: daily question volume, fallback rate, thumbs up/down feedback with comments, CSV export (**Export CSV**), **Chat Features** runtime toggles (e.g., design image upload), Knowledge Base PDF uploads, and **Guided Learning Agent** correction review.

---

## How it works

### How Minerva Answers Your Question

```mermaid
%%{init: {"theme": "base", "themeVariables": {"lineColor": "#00C16E", "edgeLabelBackground": "#0F172A", "tertiaryTextColor": "#F8FAFC"}, "flowchart": {"curve": "linear", "nodeSpacing": 32, "rankSpacing": 52, "padding": 18}}}%%
flowchart TD
  Ask(["You ask a question in Indonesian or English"]) --> Lookup["Search Official AIESEC Guidelines"]

  subgraph Layers["3-Step Answer Safety Net"]
    direction LR
    S1[("1. Smart Search in Uploaded PDFs")] --> S2[("2. Exact Keyword Backup")] --> S3[("3. Built-in Brand & Bandung Palettes")]
  end

  Lookup --> Layers
  Layers --> Style["Match your language & check repeat count"]
  Style --> Helper["Run Brand Checkers"]

  subgraph Checkers["Automatic Checks"]
    direction LR
    C1("Text Readability Check")
    C2("Caption & Product Name Check")
    C3("Interactive Brand Cards")
  end

  Helper --> Checkers
  Checkers --> Reply(["Show clear answer + official page sources"])
  Helper -. "If AI service is busy" .-> Backup("Built-in Offline Answer Engine")
  Backup -.-> Reply

  classDef blueNode fill:#037EF3,stroke:#0A369D,stroke-width:2px,color:#FFFFFF,font-weight:bold
  classDef cyanLayer fill:#0CB9C1,stroke:#077A80,stroke-width:2px,color:#0B1526,font-weight:bold
  classDef purpleAI fill:#7552CC,stroke:#4C2EA6,stroke-width:2px,color:#FFFFFF,font-weight:bold
  classDef orangeTool fill:#F48924,stroke:#BF6612,stroke-width:2px,color:#0B1526,font-weight:bold
  classDef greenDone fill:#00C16E,stroke:#057A46,stroke-width:2px,color:#0B1526,font-weight:bold
  classDef coralAlert fill:#F85A40,stroke:#B82E18,stroke-width:2px,color:#FFFFFF,font-weight:bold

  class Ask,Lookup blueNode
  class S1,S2,S3 cyanLayer
  class Style,Helper purpleAI
  class C1,C2,C3 orangeTool
  class Reply greenDone
  class Backup coralAlert

  style Layers fill:#ECFEFF,stroke:#22D3EE,stroke-width:1.5px,color:#0E7490
  style Checkers fill:#FFF7ED,stroke:#FDBA74,stroke-width:1.5px,color:#9A3412
```

- **3-layer knowledge safety net:** PDFs are split into ~1,000-character sections and stored in **Supabase**. Minerva searches by meaning + exact words first; if the embedding service is ever busy, it automatically falls back to direct **Supabase Full-Text Search** merged with built-in local brand data (including Bandung `Loud & Proud / LnP` and AIDN initiative palettes) so it never goes blank.
- **Fast replies:** Minerva looks up the top 10 guideline matches *before* calling the AI model, so most questions finish in a single round.
- **Verified facts:** official colors, product names, logo rules, and approval steps live in `lib/brand-data.js` and `lib/logo-rules.js`. Widgets, quizzes, and caption checks always read this verified data instead of guessing.
- **Where data is stored:**

  | Data | Where |
  | :--- | :--- |
  | Chat history (up to 12 recent turns sent for context), onboarding progress | The user's browser (`localStorage`), never on the server. Chats unused for 30 days are deleted |
  | Anonymous chat logs + feedback (for `/admin`) | Supabase (`supabase/schema.sql`) |
  | Members, CTAs, Telegram links, digest prefs | Supabase (`supabase/schema-cta.sql`) |
  | Guideline knowledge (PDF chunks) | Supabase (`supabase/schema-kb.sql`, `supabase/schema-kb-upload.sql`) |
  | Correction candidates & approved lessons | Supabase (`supabase/schema-learning.sql`) |
  | Uploaded design images | Nowhere: sent to the AI for review only, not stored |

**Agent tools:**
- **Core brand & onboarding:** `search_guidelines`, `show_widget`, `check_contrast`, `lint_copy`, `get_onboarding_progress`, `start_quiz`, `review_design`, `get_content_brief`, `save_draft`, `prepare_approval_request`, `list_drive_folder`
- **Role-gated workspace & HITL:** `get_my_ctas`, `propose_update_my_cta`, `get_mentor_workspace`, `check_cta_progress`, `propose_create_cta`, `propose_nudge_cta`, `propose_create_raw_material`, `read_raw_material_doc`

### Human-in-the-Loop (HITL) Safety Confirmation

Minerva never edits tasks, creates Google Docs, or sends Telegram/Gmail messages on its own. Every real-world action stops at a preview card first so a human stays in control.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"lineColor": "#00C16E", "edgeLabelBackground": "#0F172A", "tertiaryTextColor": "#F8FAFC"}, "flowchart": {"curve": "linear", "nodeSpacing": 34, "rankSpacing": 46, "padding": 16}}}%%
flowchart TD
  Req(["1. You ask Minerva to create a task, send a reminder, or make a Google Doc"]) --> Card("2. Minerva prepares a Preview Card with exact names, dates, and message")
  Card --> Decision{"3. Do you approve?"}
  Decision -- "Click Confirm" --> Run("4. Saved & Sent: task created, Doc ready, or alert delivered")
  Decision -- "Click Cancel" --> Safe("4. Safely Cancelled: nothing saved and zero messages sent")

  classDef blueStep fill:#037EF3,stroke:#0A369D,stroke-width:2px,color:#FFFFFF,font-weight:bold
  classDef creamCard fill:#FFFBEB,stroke:#F48924,stroke-width:2px,color:#0B1526,font-weight:bold
  classDef yellowGate fill:#FFC845,stroke:#B45309,stroke-width:2px,color:#0B1526,font-weight:bold
  classDef greenGo fill:#00C16E,stroke:#057A46,stroke-width:2px,color:#0B1526,font-weight:bold
  classDef coralStop fill:#F85A40,stroke:#B82E18,stroke-width:2px,color:#FFFFFF,font-weight:bold

  class Req blueStep
  class Card creamCard
  class Decision yellowGate
  class Run greenGo
  class Safe coralStop
```

Under the hood, each preview card carries a signed 15-minute HMAC-SHA256 token (`lib/agent/action-token.js`). Clicking **Confirm** posts that token to `/api/agent/action`, where the server checks the signature, actor, and expiry before running the change. Clicking **Cancel** discards the preview with zero side effects.

### Team Tasks, Drive Uploads & Morning Reminders

```mermaid
%%{init: {"theme": "base", "themeVariables": {"lineColor": "#00C16E", "edgeLabelBackground": "#0F172A", "tertiaryTextColor": "#F8FAFC"}, "flowchart": {"curve": "linear", "nodeSpacing": 34, "rankSpacing": 46, "padding": 16}}}%%
flowchart TD
  NewTask(["1. Team Leader assigns a new task"]) --> Cal("Synced to Google Calendar (plus manual Nudge anytime)")
  Cal --> Upload("2. Member creates Raw Material & uploads work to Google Drive")
  Upload --> Morning(["3. Every morning at 08:00 WIB: Check tasks & Drive folders"])
  Morning --> Done{"Work found on Drive or Done?"}
  Done -- "Yes" --> Review("4. Marked Awaiting Review; Team Leader confirms Done")
  Done -- "Not yet" --> Remind("4. Reminder sent on Telegram & Gmail")
  Review --> Sunday(["Every Sunday 19:00 WIB: Weekly summary emailed to Team Leaders"])
  Remind --> Sunday

  classDef orangeStart fill:#F48924,stroke:#BF6612,stroke-width:2px,color:#0B1526,font-weight:bold
  classDef cyanStep fill:#0CB9C1,stroke:#077A80,stroke-width:2px,color:#0B1526,font-weight:bold
  classDef blueWork fill:#037EF3,stroke:#0A369D,stroke-width:2px,color:#FFFFFF,font-weight:bold
  classDef purpleSched fill:#7552CC,stroke:#4C2EA6,stroke-width:2px,color:#FFFFFF,font-weight:bold
  classDef yellowDec fill:#FFC845,stroke:#B45309,stroke-width:2px,color:#0B1526,font-weight:bold
  classDef greenOk fill:#00C16E,stroke:#057A46,stroke-width:2px,color:#0B1526,font-weight:bold
  classDef coralAlert fill:#F85A40,stroke:#B82E18,stroke-width:2px,color:#FFFFFF,font-weight:bold

  class NewTask orangeStart
  class Cal cyanStep
  class Upload blueWork
  class Morning,Sunday purpleSched
  class Done yellowDec
  class Review greenOk
  class Remind coralAlert
```

---

## Project structure

```text
.
├── .github/workflows/ci.yml       # GitHub Actions CI (npm test + npm run build)
├── app/
│   ├── page.js                    # Chat UI (Quick Ask popover, widgets, history drawer, toggleable uploads, feedback)
│   ├── brand-kit/                 # Brand Kit page (colors, typography, logo rules, glossary, PICs)
│   ├── cta/                       # Member CTA page + server actions
│   ├── mentor/                    # Team Leader workspace (members, CTAs, digest prefs + /mentor/digest)
│   ├── admin/                     # Admin dashboard (analytics, feature toggles, KB uploads, Guided Learning review)
│   │   ├── learning-actions.js    # Guided Learning review & capture toggle server actions
│   │   └── settings-actions.js    # Runtime feature toggle server actions (e.g. image upload)
│   └── api/
│       ├── chat/                  # Agent endpoint (SSE streaming + JSON)
│       ├── agent/action/          # Signed HITL action execution endpoint
│       ├── feedback/              # Thumbs up/down feedback
│       ├── auth/                  # Google sign-in (login, callback, logout, me)
│       ├── admin/                 # CSV export + staged KB upload endpoints (kb/*)
│       ├── mentor/drive-tree/     # Live Drive folder picker for CTA tracking
│       ├── wa/                    # Redirect to WhatsApp with the approval message
│       ├── telegram/              # Bot webhook + "connect Telegram" link
│       └── cron/                  # Daily reminders (/reminders) + learning & Sunday digest (/learning)
├── lib/
│   ├── agent/                     # Agent loop, LLM client, system prompt, tools, retrievers
│   ├── kb/                        # Knowledge base chunking + embeddings + PDF ingest
│   ├── cta/                       # CTA logic, Supabase store, service, weekly digest, notice texts
│   ├── learning/                  # Correction capture, anonymization, worker, lesson retrieval
│   ├── store/                     # Supabase REST client + chat-log store
│   ├── app-settings.js            # Runtime feature flags in public.app_settings (60s TTL cache)
│   ├── templates/                 # raw-material-template.docx for Google Docs conversion
│   ├── brand-data.js, logo-rules.js   # Verified brand data (single source of truth)
│   ├── chat-engine.js             # Widget payloads + built-in fallback answers
│   ├── admin-auth.js              # Google OAuth, sessions, roles (admin/team leader/member)
│   ├── telegram.js, notify.js     # Telegram bot client + multi-channel notifier
│   └── ...                        # Rate limit, history, onboarding, design review, Drive, GCal, GDocs
├── components/                    # Widgets, history drawer, feature-settings toggle, portal workspaces & shells
├── public/
│   ├── supergraphic/              # Parahyangan supergraphic masks (activating, enjoying, striving)
│   └── brand/                     # Optional local Do's & Don'ts assets
├── supabase/                      # SQL to run once in Supabase (schema, schema-kb*, schema-cta, schema-learning)
├── scripts/
│   ├── ingest-knowledge.mjs       # Load/refresh guideline PDFs from local Source Database/ into Supabase
│   ├── telegram-set-webhook.mjs   # Point the bot at the deployed app
│   └── telegram-poll.mjs          # Local bot testing (forwards updates to localhost)
├── tests/                         # Vitest suite (31 test files; npm test)
├── vercel.json                    # Singapore region (sin1) + daily cron schedules
├── .vercelignore                  # Excludes non-runtime/test/doc paths from Vercel builds
└── .env.example                   # All settings, commented
```

---

## Quick start (local)

Requirements: **Node.js 20.6+** (the scripts use `node --env-file`).

```bash
npm install
```
```bash
cp .env.example .env.local
```

Minimum to chat with the agent: set in `.env.local`

```
AGENT_LLM_BASE_URL=https://ai.flaz.id/v1
AGENT_LLM_API_KEY=...
AGENT_MODEL=deepseek-v4-flash
```

```bash
npm run dev
```

Open `http://localhost:3000`. Without any settings, Minerva still answers from the built-in brand data (the header shows why the agent is offline). Everything else (knowledge base, admin, CTA, Telegram, WhatsApp, Drive) is optional: see [One-time setup](#one-time-setup).

> After changing `.env.local`, restart `npm run dev`.

---

## Configuration reference

All variables are in `.env.example` with comments. Secrets stay on the server; none are sent to the browser.

### Agent

| Variable | Description |
| :--- | :--- |
| `AGENT_LLM_BASE_URL` | OpenAI-compatible API base URL, e.g. `https://ai.flaz.id/v1` |
| `AGENT_LLM_API_KEY` | API key for it |
| `AGENT_MODEL` | Default `gpt-4.1-mini`. Recommended: `deepseek-v4-flash` (tested on every feature). Must be good at tool calling |
| `AGENT_LLM_API` | `chat` (`/chat/completions`) or `responses` (`/responses`). `gpt-6*` models use `responses` automatically (they only support tools there) |
| `AGENT_VISION_MODEL` | Model for design review and PDF OCR. Defaults to `AGENT_MODEL` |
| `AGENT_PRESEARCH` | Default on. Search before the first LLM call (faster). `0` = off |
| `AGENT_TIMEOUT_MS` / `AGENT_MAX_STEPS` | Defaults `45000` / `5` |
| `AGENT_CACHE_TTL_MS` | Cache for repeated first questions, default `3600000` (1 h), `0` = off |
| `AGENT_MAX_OUTPUT_TOKENS` | Default `1000` |
| `AGENT_MAX_TOOL_CALLS_PER_TURN` / `AGENT_MAX_SEARCHES` | Defaults `4` / `3` |
| `AGENT_DAILY_REQUEST_LIMIT` / `AGENT_DAILY_TOKEN_LIMIT` | Cost caps per server instance per day, defaults `1000` / `2000000` (`0` = unlimited). Over the limit the built-in engine answers |
| `TRUSTED_PROXY_HOPS` | Proxies in front of the app, default `1` (used for the client IP in rate limits) |

### Knowledge base

| Variable | Description |
| :--- | :--- |
| `RETRIEVER` | `supabase` (recommended), `astra`, or `local` (built-in brand data only) |
| `KB_EMBED_MODEL` | Default `gemini/gemini-embedding-001` |
| `KB_EMBED_BASE_URL` / `KB_EMBED_API_KEY` | Default: the agent's `AGENT_LLM_BASE_URL` / `AGENT_LLM_API_KEY` |
| `KB_OCR_BASE_URL` / `KB_OCR_API_KEY` / `KB_OCR_MODEL` | Optional vision gateway/model for PDF OCR (e.g. OpenRouter `nvidia/nemotron-3.5-super-vl:free` or `openrouter/free`). Defaults to `AGENT_LLM_BASE_URL` / `AGENT_LLM_API_KEY` / `AGENT_VISION_MODEL` |
| `ASTRA_DB_API_ENDPOINT` / `ASTRA_DB_APPLICATION_TOKEN` / `ASTRA_DB_KEYSPACE` / `ASTRA_DB_COLLECTION` | Only for `RETRIEVER=astra` (old setup) |

### Supabase, sign-in and roles

| Variable | Description |
| :--- | :--- |
| `SUPABASE_URL` | Project URL, e.g. `https://xxxx.supabase.co` (without `/rest/v1`). Also injected into browser CSP `connect-src` at build time |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret key (`sb_secret_...`) or legacy `service_role` key. Server only |
| `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` | Google OAuth client (web) |
| `ADMIN_SESSION_SECRET` | Random, 32+ characters |
| `APP_URL` | `http://localhost:3000` locally, `https://your-domain` in production |
| `ADMIN_EMAILS` | Admins (`/admin`). Admins are Team Leaders too |
| `MENTOR_EMAILS` | Team Leaders (`/mentor`) |

Members are not set here: a Team Leader registers them at `/mentor`.

### CTA reminders, WhatsApp, Drive

| Variable | Description |
| :--- | :--- |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_BOT_USERNAME` | From @BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | Random, 16+ characters (letters, digits, `_`, `-`) |
| `TELEGRAM_CHAT_DAILY_LIMIT` | Optional per-member daily Telegram chat limit (default `60`; `0` = unlimited) |
| `TELEGRAM_MAX_OUTPUT_TOKENS` | Optional Telegram LLM output cap (default `900`, clamped to `<= AGENT_MAX_OUTPUT_TOKENS`) |
| `CRON_SECRET` | Random, 16+ characters; protects `/api/cron/reminders` and `/api/cron/learning` |
| `PIC_WHATSAPP_TL` / `PIC_WHATSAPP_LCVP` | PIC numbers, `62...` digits only. Optional: without them WhatsApp opens the contact picker |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` / `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` | Read-only Drive access. Keep the key on one line with `\n` |
| `DRIVE_FOLDER_ID` | Default: the official Brand Assets folder |
| `CTA_DRIVE_ROOT_ID` | ID of the "Integrated" folder for CTA progress tracking (see [setup](#8-cta-progress-tracking-via-google-drive-optional)). Optional |
| `GCAL_ENABLED` / `GCAL_CALENDAR_ID` / `GCAL_SEND_UPDATES` | Google Calendar sync for CTAs (see [setup](#6-google-calendar-sync-for-ctas-optional)). Defaults off / `primary` / `all` |
| `GDOCS_ENABLED` / `GDOCS_FOLDER_ID` / `GDOCS_ANYONE_ROLE` | Google Docs Raw Material Create + Read (see [setup](#7-google-docs-raw-material-optional)). Defaults off / root / `commenter` |

**Generating secrets** (`ADMIN_SESSION_SECRET`, `TELEGRAM_WEBHOOK_SECRET`, `CRON_SECRET`): run this once per secret and use a different value for each.

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
```

---

## One-time setup

### 1. Supabase (logs, feedback, CTAs, knowledge base)

1. Create a free project at supabase.com (region **Southeast Asia (Singapore)**).
2. **SQL Editor → New query**, then run each file once, in this order:
   - `supabase/schema.sql` (chat logs + feedback)
   - `supabase/schema-kb.sql` (knowledge base + hybrid search)
   - `supabase/schema-kb-upload.sql` (private storage bucket + staging tables + atomic publish RPC for `/admin` PDF uploads)
   - `supabase/schema-cta.sql` (members, CTAs, reminders, digest preferences)
   - `supabase/schema-learning.sql` (anonymous correction candidates + admin-reviewed lessons)
   - `supabase/schema-shared-state.sql` (shared serverless state: rate limits, daily LLM budget, answer cache, single-use action replay guard)
   - `supabase/schema-telegram-chat.sql` (Telegram chat memory, pending inline action cards, webhook update deduplication)

   All files are safe to run again.
3. **Project Settings → API**: copy the Project URL into `SUPABASE_URL` and the secret / `service_role` key into `SUPABASE_SERVICE_ROLE_KEY`. Do **not** use the anon/publishable key.
4. Load the knowledge base (see [Updating the AI's knowledge](#updating-the-ais-knowledge)) and set `RETRIEVER=supabase`.

### 2. Google sign-in (admin, Team Leader, member)

1. console.cloud.google.com → create a project.
2. **OAuth consent screen / Google Auth Platform**: app name, support email, audience **External**. While the app is in *Testing*, add every admin, Team Leader **and member** email under **Test users**, or Google blocks their login.
3. **Credentials → Create OAuth client ID → Web application**:
   - Authorized JavaScript origin: `http://localhost:3000`
   - Authorized redirect URI: `http://localhost:3000/api/auth/callback` (must match `APP_URL` exactly)
4. Set `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `ADMIN_SESSION_SECRET`, `APP_URL`, `ADMIN_EMAILS` (and `MENTOR_EMAILS`).

Roles: `ADMIN_EMAILS` → `/admin` (+ Team Leader), `MENTOR_EMAILS` → `/mentor`, members registered at `/mentor` → `/cta`. One account may be Team Leader and member at the same time (handy for testing).

### 3. Telegram bot (CTA reminders)

1. In Telegram chat **@BotFather** → `/newbot` → name and a username ending in `bot` → copy the token.
2. Set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `CRON_SECRET`.
3. Local testing: see [Testing CTA reminders locally](#testing-cta-reminders-locally). After deploying: see [Deployment](#deployment-to-vercel).

A bot can only message people who pressed **Start**, so each member connects once from `/cta` → **Connect Telegram** (one-time link, valid 30 minutes). Bot commands: `/new` or bare `/start` (start a fresh conversation), `/cta` (open CTAs), `/help` (show guide), `/stop` (disconnect). Telegram replies use parallel pre-checks, an early typing indicator, and parallel send + log insertion with a pre-generated UUID for low latency.

### 4. WhatsApp PIC numbers (optional)

Ask the PICs first: their number is visible to whoever opens the WhatsApp link. Format: country code `62`, no leading `0`, digits only (`0812-3456-7890` → `6281234567890`).

### 5. Google Drive, read-only (optional)

1. Same Google Cloud project → **APIs & Services → Library → Google Drive API → Enable**.
2. **IAM & Admin → Service Accounts → Create** (no roles needed) → **Keys → Add key → JSON**.
3. From the JSON: `client_email` → `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `private_key` → `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` (in double quotes, one line, keep `\n`). Do not put the JSON file in the project.
4. Share the Brand Assets folder with the service account email as **Viewer** (needs share rights on that folder; otherwise ask its owner).

Without Drive, Minerva uses the fixed folder map in its instructions.

### 6. Google Calendar sync for CTAs (optional)

Minerva's sender account (the one behind `GMAIL_REFRESH_TOKEN`) creates **one event per CTA** and invites the assigned members as attendees, so the CTA appears in each member's own Google Calendar. Editing the CTA (deadline, text, members) updates the event; deleting the CTA deletes it. Marking a CTA done does not change the calendar: status is only tracked on `/cta`.

1. Same Google Cloud project → **APIs & Services → Library → Google Calendar API → Enable**.
2. Issue a new `GMAIL_REFRESH_TOKEN` for the sender account with **both** scopes: `https://www.googleapis.com/auth/gmail.send` and `https://www.googleapis.com/auth/calendar.events` (e.g. with the OAuth 2.0 Playground using your own client ID/secret). Replace the old token in `.env.local` / Vercel.
3. In Supabase SQL Editor run `alter table public.ctas add column if not exists gcal_event_id text;` (also at the end of `supabase/schema-cta.sql`).
4. Set `GCAL_ENABLED=1`. Optional: `GCAL_CALENDAR_ID` (default `primary`), `GCAL_SEND_UPDATES` (`all` = Google also emails an invite, recommended; `none` = no invite email, but members with strict calendar settings may not get the event).

Calendar errors never block a CTA: the CTA and notifications still go out and the error is logged as `[GCal] ...`. While the OAuth app is in *Testing*, Google expires the refresh token after 7 days; publish the app for long-term use.

### 7. Google Docs Raw Material (optional)

Signed-in members, Team Leaders, and admins can generate formatted AIESEC in Bandung Raw Material Google Docs (`propose_create_raw_material`, via HITL confirmation) and paste existing Google Docs links for Minerva to review (`read_raw_material_doc`).

1. Same Google Cloud project → **APIs & Services → Library**: enable **Google Drive API** and **Google Docs API**.
2. Issue a new `GMAIL_REFRESH_TOKEN` with all 4 scopes: `https://www.googleapis.com/auth/gmail.send`, `https://www.googleapis.com/auth/calendar.events`, `https://www.googleapis.com/auth/drive.file`, and `https://www.googleapis.com/auth/documents.readonly`.
3. Set `GDOCS_ENABLED=1`. Optional: `GDOCS_FOLDER_ID` (target Drive folder ID) and `GDOCS_ANYONE_ROLE` (`commenter` by default, or `reader` / `writer` / `none`).

Generated Docs use `lib/templates/raw-material-template.docx` (top banner, Lato typography, `#1186F6` tables) converted natively to Google Docs, grant Editor (`writer`) directly to the signed-in creator, and enable Commenter link access for team collaboration.

### 8. CTA progress tracking via Google Drive (optional)

Minerva can check a CTA's Drive folder to see whether each member uploaded a **rawmat** (brief) and the **content output**. It uses only file types and names (no AI, no token cost) plus three fields of the rawmat template: `RESPONSIBLE NAME`, `EMAIL` and `TYPE`. The rest of the rawmat is never read.

1. Do [step 5](#5-google-drive-read-only-optional) first (service account + Drive API).
2. Share the **Integrated** folder with the service account email as **Viewer**. Subfolders inherit the access. The Minerva Gmail token (`drive.file`) can't see members' uploads, so the service account is required.
3. Copy the folder ID from its URL (`drive.google.com/drive/folders/<ID>`) into `CTA_DRIVE_ROOT_ID`.
4. Run `supabase/schema-cta.sql` again (it adds the tracking columns and the `review` status; safe to rerun).

**Folder convention:** `Integrated` → sub-functional (`01. EwA`, `02. ELD`, `03. Braman`, ...) → product (`01. LFYI`, `02. LnP`, ...) → **one content folder per CTA**. Subfolders inside the content folder (e.g. `Output`) are also checked. Nothing is hardcoded: the mentor picks the folder from a list read live from Drive (cached 5 minutes), and the CTA stores the folder ID, so renaming or moving folders needs no code change.

**How files are read**

| Kind | Rule |
| :--- | :--- |
| Rawmat | Google Doc / `.docx`, or a PDF or file whose name contains `rawmat`, `raw material` or `brief` |
| Output | Images, videos, Google Slides, other PDFs, or names with `feeds`, `reels`, `story`, `carousel`, `final`, `output`, `design` |
| Design link | Drive shortcuts, `.url` files, or names with `figma` / `canva` (counted as output; the Team Leader opens it) |

**Who a file belongs to** (in this order): only one member on the CTA → theirs; uploaded with the member's login email or one of their extra emails → sure; rawmat `EMAIL` matches → sure, rawmat `RESPONSIBLE NAME` matches → *estimated* (a guess); files uploaded by the same account as that rawmat → same owner; member name in the file or subfolder name → *estimated*. Files nobody matches are listed for the Team Leader.

Members who upload with another Google account (e.g. their AIESEC email) add it under `/cta` → **Google Drive Upload Emails**, or the Team Leader adds it when editing the member (max 5).

**Statuses and when Minerva checks**

- Output found → assignment becomes **`review` (Awaiting Team Leader review)** and the CTA creator gets one email. The Team Leader clicks Done or Return on the member chip at `/mentor`. After returning, only files changed later move it to review again.
- Rawmat but no output → noted; output without rawmat → noted as *freestyle* (never blocks).
- The daily job checks tracked CTAs at **H-1 and on the deadline day**. Without output, the member's reminder includes the folder link and each Team Leader gets **one digest email** listing who isn't done. Each email goes out once per member per day-kind.
- **Check now** on the CTA at `/mentor` checks right away. Team Leaders can also ask in chat ("check CTA progress for Feeds LFYI"): the `check_cta_progress` tool.
- On a tracked CTA, a member's **Mark as done** button becomes **Request Team Leader review** (status `review`).

Team Leader emails need Gmail notifications (`GMAIL_*`). Without Gmail, the results still show at `/mentor`.

### 9. Guided Learning Agent (optional)

Minerva can learn from factual/process corrections made by signed-in users (in chat or via thumbs-down comments) after an admin reviews them at `/admin`.

1. **Setup:** run `supabase/schema-learning.sql` once in Supabase SQL Editor. The daily processing cron (`/api/cron/learning`, `0 12 * * *` / 19:00 WIB) is already configured in `vercel.json` (uses `CRON_SECRET`). Requires `RETRIEVER=supabase` plus embedding config.
2. **Flow:** capture (signed-in Indonesian/English chat correction phrases or thumbs-down comment >= 5 chars, fire-and-forget) -> 30-minute delay -> batch processing (extracts up to 5 distinct lessons per conversation group with matching `sourceIndex` examples, deduplicates at similarity >= 0.9, flags guideline conflicts) -> admin review at `/admin` -> top 3 relevant approved lessons injected into future answers (with lower priority than official guidelines and verified brand data).
3. **Privacy (what is stored vs never stored):**
   - Stored: PII-scrubbed question, answer excerpt, correction text, and a 64-char HMAC-SHA256 hash of the conversation id (`conv_hash`). Candidates are deleted after processing and purged after 30 days.
   - Never stored: email, name, IP address, phone number, or raw conversation id (email is used only as a rate-limit key, 20/day).
4. **Managing lessons & capture toggle:** review, approve, edit & approve, reject, or disable lessons under **Guided Learning Agent** at `/admin` (or click **Process now** when candidates are queued and older than 30 minutes). Admins can pause/resume new correction capture anytime with the **Correction capture** switch (stored in `app_settings`, default ON; pausing stops new rows in `learning_candidates` while thumbs-down analytics and already-approved lessons continue running). To permanently delete a lesson row, remove it from Supabase Table Editor -> `learned_lessons`. Changes invalidate cached answers within 5 minutes.
5. **Testing override:** set `LEARNING_MIN_AGE_MS=0` locally (and restart) to process candidates immediately without waiting 30 minutes. Remove it after testing.

### 10. Weekly Team Leader digest (optional)

Every **Sunday at 19:00 WIB** (12:00 UTC), Minerva sends each Team Leader a single weekly summary email covering their members' progress, items awaiting review, overdue tasks, CTAs due in the next 7 days, items completed this week, and a per-member timeliness breakdown.

1. **Setup:** rerun `supabase/schema-cta.sql` in Supabase SQL Editor (adds `mentor_digest_prefs`, `mentor_digest_log`, and `cta_assignments.review_at`; safe to rerun). Requires Gmail notifications (`GMAIL_*`).
2. **Cron wiring (Option B — 2 crons total):** `/api/cron/learning` runs daily at `0 12 * * *` (19:00 WIB) in `vercel.json`. Every day it processes Guided Learning candidates and purges digest log rows older than 90 days; on Sundays (WIB) it also sends the weekly Team Leader digest. A digest error never fails the learning job, and each recipient is claimed at most once per ISO week.
3. **Scope:** each Team Leader receives CTAs they created (`ctas.created_by`). Admins receive an organization-wide overview plus a compact team-wide member table; an admin who also created CTAs receives one combined email. Team Leaders with nothing to report are skipped.
4. **Opt-out & preview:** enabled by default. Team Leaders can toggle it anytime under **Weekly Email Digest** at `/mentor` or click the signed **Unsubscribe** link in the email footer (POST-confirmed at `/mentor/digest`, no login required, never mutates on GET). Click **Send preview to me** at `/mentor` to send a sample digest immediately (max 5 per hour).
5. **Local testing:** trigger the cron route with `curl.exe -H "Authorization: Bearer <CRON_SECRET>" http://localhost:3000/api/cron/learning`. To bypass the Sunday check during local testing only, set `DIGEST_FORCE_DAY=1` and remove it afterwards.

---

## Day-to-day operations

### Updating the AI's knowledge

```mermaid
%%{init: {"theme": "base", "themeVariables": {"lineColor": "#00C16E", "edgeLabelBackground": "#0F172A", "tertiaryTextColor": "#F8FAFC"}, "flowchart": {"curve": "linear", "nodeSpacing": 34, "rankSpacing": 46, "padding": 16}}}%%
flowchart TD
  Up(["1. Admin uploads a new PDF"]) --> Read("2. Read text from every page")
  Read --> Scanned{"Has scanned images?"}
  Scanned -- "Yes" --> OCR("3. AI reads text inside images")
  Scanned -- "No" --> Split("4. Break book into short sections")
  OCR --> Split
  Split --> Prev{{"5. Admin previews before publishing"}}
  Prev --> Live(["6. Live in Minerva Chat right away"])

  classDef purpleStart fill:#7552CC,stroke:#4C2EA6,stroke-width:2px,color:#FFFFFF,font-weight:bold
  classDef blueProc fill:#037EF3,stroke:#0A369D,stroke-width:2px,color:#FFFFFF,font-weight:bold
  classDef yellowGate fill:#FFC845,stroke:#B45309,stroke-width:2px,color:#0B1526,font-weight:bold
  classDef orangeOCR fill:#F48924,stroke:#BF6612,stroke-width:2px,color:#0B1526,font-weight:bold
  classDef greenPub fill:#00C16E,stroke:#057A46,stroke-width:2px,color:#0B1526,font-weight:bold

  class Up purpleStart
  class Read,Split blueProc
  class Scanned,Prev yellowGate
  class OCR orangeOCR
  class Live greenPub
```

#### Option A: upload at `/admin` (recommended)

Requires `supabase/schema-kb-upload.sql` applied once in Supabase SQL Editor.

1. Open `/admin` → **Knowledge Base** and click **Upload PDF** (max **50 MB**, max **300 pages**).
   - Files over 50 MB are rejected with a tip to compress first (e.g. `ilovepdf.com/compress_pdf`, Adobe Acrobat → *Reduce File Size*, or *Print to PDF* at lower image quality), or use Option B below.
2. Watch the staged processing progress (text extraction, OCR for image-only slides, chunking, embeddings). You can leave and return to resume, or click **Cancel**.
3. Inspect the **Preview** (page count, OCR count, any unreadable pages, chunk stats, and sample chunks). Nothing is live until you click **Publish**.
4. **Replacing a document:** upload a PDF with the same file name. The UI warns before uploading, and **Publish** swaps the old and new chunks atomically in one transaction.
5. **Deleting a document:** click **Delete** on a row and type the exact document name to confirm. Published and deleted changes expire cached answers automatically.

#### Option B: terminal script (for PDFs over 50 MB or batch runs)

The local knowledge base reads PDFs from the local `Source Database/` folder (which is gitignored and excluded from GitHub/Vercel).

1. Add or replace PDFs in local `Source Database/`. Keep the same file name when replacing a document (the name identifies it).
2. Run:
   ```bash
   node --env-file=.env.local scripts/ingest-knowledge.mjs
   ```
   Unchanged PDFs are skipped automatically, so this is cheap to rerun.

Useful options:

| Command | What it does |
| :--- | :--- |
| `... ingest-knowledge.mjs --dry-run` | Read and chunk only, write nothing (check a new PDF first) |
| `... ingest-knowledge.mjs "Brand Policy"` | Only files whose name contains this text |
| `... ingest-knowledge.mjs --force` | Re-ingest everything, even unchanged files |
| `... ingest-knowledge.mjs --no-ocr` | Skip reading image-only pages with the vision model |

Notes:
- **Image-only pages** (slides, posters) are read by the vision model (OCR + visual notes). Set `KB_OCR_BASE_URL`, `KB_OCR_API_KEY`, and `KB_OCR_MODEL` to route OCR to a dedicated vision provider (such as OpenRouter).
- **Only PDFs** are read. For Google Slides/HTML, export to PDF first.
- **Removing a document:** delete it at `/admin` → **Knowledge Base** (or in Supabase → **Table Editor → `kb_documents`**).

### Editing verified brand data

Colors, product names, logo rules, the approval flow and PIC roles are in `lib/brand-data.js` and `lib/logo-rules.js`. Widgets, quizzes and `lint_copy` use them directly. After editing, run `npm test`: a test checks that the stored contrast numbers match the real WCAG calculation.

### Managing people

| Task | How |
| :--- | :--- |
| Add/remove an admin | Edit `ADMIN_EMAILS`, restart. Removal takes effect immediately |
| Add/remove a Team Leader | Edit `MENTOR_EMAILS`, restart |
| Add/remove a member | `/mentor` → **Members** (also add the email as Google *Test user* while the OAuth app is in Testing) |
| Give a CTA | `/mentor` → **Create CTA**: title, deadline (WIB), members. Connected members get a Telegram message immediately |
| Track a CTA in Drive | In the CTA form → select the Drive folder under Sub-functional → Product → content folder (see [setup](#8-cta-progress-tracking-via-google-drive-optional)) |
| Member uploads with another account | Edit the member → **Other Google Drive upload emails**, or the member adds it under **Google Drive Upload Emails** at `/cta` |

### Changing the AI model

Set `AGENT_MODEL` and restart. Check that your API key may use the model: a `403 key not allowed to access model` error means it may not. `deepseek-v4-flash` is the tested default; `gpt-6*` models work through the `/responses` API automatically.

### Reading feedback

`/admin` shows the last 30 days: questions per day, fallback answers, thumbs up/down with comments, most asked questions. **Export CSV** downloads everything for deeper analysis.

---

## Testing

```bash
npm test
```

Covers 28 Vitest suites: the agent loop and tools, retrievers, knowledge-base chunking and embeddings, the chat route (validation, rate limits, streaming, caching, fallbacks), auth and roles, CTA logic, reminders and weekly digest, self-learning, Telegram, security fixes and UI stores. CI (`.github/workflows/ci.yml`) runs `npm test` and `npm run build` on pushes to `main`/`master` and on pull requests.

### Testing CTA reminders locally

Telegram cannot reach `localhost`, so run the bot in polling mode in a second terminal:

```bash
npm run dev
```
```bash
node --env-file=.env.local scripts/telegram-poll.mjs
```

Then: `/mentor` → add yourself as a member → `/cta` → **Connect Telegram** → **Start** in the bot → create a CTA. To run the daily reminders on demand (deadline in 3 days → H-3, tomorrow → H-1, today → day-of):

```bash
curl.exe -H "Authorization: Bearer <CRON_SECRET>" http://localhost:3000/api/cron/reminders
```

Running it twice never sends the same reminder twice. If polling fails with a webhook error, run the poll script with `--reset`.

---

## Deployment to Vercel

1. Push the repository to GitHub and import it in Vercel (`.vercelignore` excludes local test, doc, and archive files automatically).
2. **Project Settings → Environment Variables**: add every variable you use from `.env.local`.
   - Set `APP_URL=https://<your-domain>` and `TRUSTED_PROXY_HOPS=1`.
   - Make sure `SUPABASE_URL` is set **before** the first production build (it is injected into the browser CSP `connect-src` header in `next.config.mjs` for `/admin` PDF uploads; if added later, redeploy).
3. **Project Settings → Functions**: ensure **Fluid Compute** is enabled so `maxDuration = 60` routes (`/api/chat`, `/api/agent/action`, `/api/admin/kb/*`, `/api/cron/*`) run reliably on the Hobby tier. Function region is locked to `sin1` (Singapore) in `vercel.json` to stay close to Bandung users and Supabase Singapore.
4. Google Cloud OAuth client: add `https://<your-domain>` as origin and `https://<your-domain>/api/auth/callback` as redirect URI.
5. Deploy.
6. Point the Telegram bot at the deployed app (once, and again whenever `TELEGRAM_WEBHOOK_SECRET` changes):
   ```bash
   node --env-file=.env.local scripts/telegram-set-webhook.mjs https://<your-domain>
   ```
7. Crons (`vercel.json`): runs within the Vercel Hobby limit (2 daily crons) — `/api/cron/reminders` at 01:00 UTC (08:00 WIB) and `/api/cron/learning` at 12:00 UTC (19:00 WIB, including Sunday weekly digests). Vercel sends `Authorization: Bearer <CRON_SECRET>` automatically when `CRON_SECRET` is configured.

Notes: `/api/chat` allows up to 60 s per request (`maxDuration`); the agent stops at 45 s and the built-in engine answers instead.

### Shared state on Vercel
In production (`NODE_ENV=production`) with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` set, Minerva stores rate limits, daily LLM budgets (WIB-dated buckets), the anonymous answer cache (behind a small 5-minute in-process L1), and single-use action replay claims in Supabase (`supabase/schema-shared-state.sql`).
- Keys stored in `rate_counters` and `answer_cache` are SHA-256 hashed so raw emails and IPs are never written to those tables.
- Rate limits, daily budgets, and the cache fail open to in-memory storage on Supabase errors (throttled log once per minute) so chat stays available; single-use action replay claims fail closed with HTTP `503` so an action cannot execute twice across instances.
- Runs in `sin1` (Singapore, next to Supabase Singapore). Expired rows are purged daily by `/api/cron/learning`. Override locally with `SHARED_STATE=memory` or `SHARED_STATE=supabase`.

### Chat with Minerva in Telegram
Linked team members can chat with Minerva directly inside Telegram using the same agent, knowledge base, safety checks, and Human-in-the-Loop confirmation flow as the web app.
- **Who can use it:** members whose Telegram account is linked through `/cta` (**Connect Telegram**). Unlinked accounts and group chats receive only the help guide with zero LLM calls.
- **Commands:** `/new` (or `/baru`) resets the conversation, `/cta` lists open CTAs, `/stop` unlinks Telegram, and `/help` (or `/bantuan`) displays the guide.
- **Memory & privacy:** keeps up to 6 messages (3 turns) for 30 minutes idle, keyed by HMAC-SHA256 of the chat id. Logs remain anonymous (`source = "telegram"`). Photos and documents are not downloaded; members are directed to upload designs on the web app.
- **Inline buttons & limits:** action proposals render **Confirm** / **Cancel** cards backed by `tg_pending_actions` and single-use action claims (with **Undo** where supported); answers carry **Helpful** / **Not helpful** feedback buttons validated against the chat's recent log ids. Per-member daily cap is configured via `TELEGRAM_CHAT_DAILY_LIMIT` (default `60`).
- **Setup after deploying:** run `supabase/schema-telegram-chat.sql` once in Supabase SQL Editor, then re-run `node --env-file=.env.local scripts/telegram-set-webhook.mjs https://<your-domain>` so `allowed_updates` includes `callback_query`.

---

## Security and privacy

- **Secrets:** API keys, Supabase service key, OAuth secret, bot token and PIC numbers are only read in server code, never in browser code. After a build you can double-check: `grep -rlE "SERVICE_ROLE|BOT_TOKEN|SESSION_SECRET" .next/static` should print nothing.
- **Supabase:** every table has Row Level Security with no policies, so the public anon key cannot read anything. The knowledge-base search function is executable by the server role only.
- **Sign-in:** Google OAuth with PKCE and state, verified emails only, allowlists checked on every request, signed `HttpOnly` session cookie (8 h).
- **Abuse limits:** 20 chat requests/min per IP, 5 image reviews/min, daily request and token caps, body size limits, tool-call caps.
- **Prompt injection:** tool results, search results, uploaded images and chat history are treated as data; this was tested live with forged history and an image containing fake instructions.
- **Browser:** strict Content-Security-Policy and security headers (`next.config.mjs`).
- **Privacy:** chat history stays in the user's browser. Logs for `/admin` contain no IP or chat history (free-text questions may still contain what users type). Design images are not stored. The disclaimer under the chat input tells users that questions and feedback may be stored anonymously.

---

## Troubleshooting

| Symptom | Cause / fix |
| :--- | :--- |
| Header shows *Agent ...* and answers are generic | The agent failed; the built-in engine answered. Check the terminal for `[Agent] Failed (...)` |
| `403 key not allowed to access model` | `AGENT_MODEL` isn't enabled for your key. Pick an allowed model |
| `Function tools with reasoning_effort are not supported` | A `gpt-6*` model on `/chat/completions`. Leave `AGENT_LLM_API` empty or set `responses` |
| Chat logs not saved / `Supabase 404 ... Invalid path` | `SUPABASE_URL` must be the project URL without `/rest/v1` (the code also strips it) |
| `Could not find the table ...` | The matching `supabase/*.sql` file hasn't been run |
| Minerva doesn't know something that is in a PDF | Run the ingest script; check with `--dry-run` that the PDF yields text |
| `/cta` or `/mentor`: *Failed to load data* | Run `supabase/schema-cta.sql` |
| Google: `redirect_uri_mismatch` | Redirect URI must equal `APP_URL` + `/api/auth/callback` exactly |
| Google: *Access blocked* | Add the email as a Test user on the OAuth consent screen |
| *Account ... is not authorized / not listed* | Email not in `ADMIN_EMAILS` / `MENTOR_EMAILS`, or member not registered at `/mentor` |
| Bot doesn't reply locally | `telegram-poll.mjs` not running, or `TELEGRAM_WEBHOOK_SECRET` differs; with a webhook set, use `--reset` |
| Telegram link expired | Links are valid 30 minutes; click **Connect Telegram** again |
| Cron returns 401 | Missing `Authorization: Bearer <CRON_SECRET>` or secret shorter than 16 characters |
| Google Cloud: *key creation is disabled by organization policy* | The project is under an organization. Use a project with "No organization" (personal Gmail, incognito window) |
| Changes in `.env.local` have no effect | Restart `npm run dev` |
