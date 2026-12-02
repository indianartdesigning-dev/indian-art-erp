This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## JARVIS Boss Assistant

JARVIS is a boss-only conversational assistant available from the main dashboard. Configure `GEMINI_API_KEY` in the server environment. Optionally set `GEMINI_JARVIS_MODEL` to override the preferred Gemini model and `GEMINI_JARVIS_FALLBACK_MODEL` to override its fast fallback.

For local development, copy `.env.example` to `.env.local`, add the Gemini API key obtained from Google AI Studio, and restart the Next.js server. `.env.local` is ignored by Git; `.env.example` contains no credentials.

JARVIS supports browser speech recognition where available and text chat in Hindi, Hinglish, English, and other languages supported by the configured Gemini model. Read-only queries can return summaries directly. Create, update, delete, and generate requests always produce an in-chat preview that must be explicitly approved before execution.
Quotation previews calculate area and line subtotals from dimensions and per-area rates. When the Boss explicitly requests creating a missing client or product, JARVIS includes that prerequisite in the same approval, rechecks for an existing record at approval time, and only then submits the quotation. A quotation preview flags the ERP's default GST when the Boss did not specify a rate.
JARVIS tries the configured primary and fallback models first, then the supported Gemini Flash models in order. Models unavailable to the configured API key are skipped; temporary overload and timeout errors trigger a retry or the next model. Conversation turns are passed through to preserve details across follow-up questions. If all models remain busy, JARVIS returns a brief message matching the Boss's language; no ERP action is executed.

JARVIS loads bounded context only for modules relevant to the current message. During development, the server logs `[JARVIS timing]` with auth, context, Gemini, audit, and total durations; it does not log the message or API key.

JARVIS routes are restricted to administrator/PIN sessions on the server. Its pending approvals and audit entries are stored under the configured trust-core data directory in `jarvis-pending.json` and `jarvis-audit.json`. Never commit API keys, PINs, passwords, or Aadhaar data.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

## Final Work Record Documents

Final Work Record documents are uploaded, previewed, and downloaded through authenticated routes, with access governed by the active ERP account, role, and worker record scope.

Files are stored under `data/private-work-record-documents`, outside the public asset directory. Back up that directory together with `data/final-work-records.json`.

For isolated verification, `TRUST_CORE_DATA_DIR` and `TRUST_CORE_PRIVATE_DOCUMENT_DIR` can redirect JSON and private-document storage to separate directories. Leave these unset in normal deployments to use the project `data` directory.

## Quotation & Invoice Templates

Quotations and invoices share nine independently composed templates, including Classic Corporate, Modern Professional, Premium Dark, Clean Minimal, Indian Business, Bold Header, Elegant Gold, Simple GST Quote, and Tally Classic / Prime. Template previews reflect their different document structures. PDF downloads and print output use A4 pages with fitted item tables and no item-level Discount column. Tally uses a landscape accounting voucher with ruled item rows, item-level GST columns, and a compact totals block.

## Installation PIN Access

The ERP now requires a PIN session for page and API access. Configure these server-only variables before starting the application:

- `INSTALLATION_SESSION_SECRET`: at least 32 random characters. Generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
- `INSTALLATION_ADMIN_PIN`: the administrator's 8–20 digit PIN. Do not commit or share this value.
- `INSTALLATION_ADMIN_NAME` (optional): display name for the administrator.

Add the variables to the deployment's private environment settings or local `.env.local`, then restart the server. The administrator account is bootstrapped on first PIN sign-in. Administrators can generate and deactivate field technician PINs from **New Screen Installations**; each generated PIN is shown once. Technician sessions can view and export installation and site-survey records. Installation account management requires an administrator session.

The installation and account stores are `data/new-installations.json` and `data/installation-users.json`; uploaded media is in `data/new-installations-media`. Back up these together and use persistent server storage in deployments. PINs and worker passwords are stored as salted scrypt hashes. Session cookies are HttpOnly, SameSite Strict, and expire after eight hours. Deactivating an account invalidates its active session. GSB PIN-worker accounts remain managed in **GSB Sign Board AMC**.

## Worker ID & Password Access

Administrators can create and manage username/password workers from **Worker ID & Permissions** on the main dashboard. Worker passwords must be at least 12 characters. The worker portal at `/worker` lists only authorized modules. The module registry in `lib/worker-modules.ts` drives the dashboard navigation and the permission panel; the initial worker-enabled modules are GSB AMC, Site Survey & Rekky, New Screen Installations, and Final Work Records. New protected modules must also be wired to the server-side API scope checks before worker access is enabled.

For each enabled module, administrators can grant access to the worker's own records or to selected existing branches. Legacy records without worker ownership remain hidden unless their branch is explicitly assigned. Worker edits and deletes are restricted to that scope. Deleting a worker permanently disables login and clears module grants but keeps an inactive account tombstone; submitted work records are not deleted. Account changes invalidate existing sessions immediately.

There is intentionally no shared default PIN or default signing secret: either would let anyone who knows the public default bypass ERP access control. Set a unique admin PIN and a randomly generated session secret before deployment.

## Site Survey & Rekky

The Stage 1 field module is available at `/site-survey/new` to administrators and signed-in field technicians. It captures surveyor and firm details, an optional 12-digit Aadhaar number and Aadhaar card photo, selfie, branch information, repeatable GSB, branding, and digital-screen items; measurements; per-item photos; resizable box/arrow annotations; and GPS/time stamps. GSB items capture measured available size, maximum possible size, and scaffolding dimensions when needed. Aadhaar numbers are omitted from API responses and PDF certificates. If `SITE_SURVEY_AADHAAR_KEY` is configured as a private 64-character hexadecimal (32-byte) key, Aadhaar numbers are AES-256-GCM encrypted in `data/site-surveys.json`; without it, they are saved as plain text and no key configuration is required. Aadhaar card photos and other survey media are stored in private `data/site-survey-media` and served only through authenticated, survey-authorized media requests; card images are not embedded in PDF certificates. Serve the application over HTTPS and protect the survey data file and media directory accordingly. Back up the JSON file and media directory; back up the encryption key securely too if configured.

Survey PDFs omit empty survey sections, preserve the aspect ratio of attached photos, and show each photo's pixel resolution plus the linked item's measured width and height when available. Administrators can upload a signed PDF or image beside the one-click export; its pages are appended to the exported and archived survey certificate. The register's **Archive** action retains a record and its evidence, while **Delete** permanently removes the record and its referenced media.

The GSB AMC worker portal is available at `/gsb-amc`. Administrators manage branch codes/addresses, assignments, worker PIN access, monthly cleaning tasks, and quarterly maintenance. Workers see only assigned branches and must submit GPS coordinates, stamped photo evidence, and a signed certificate to complete field tasks. GSB contract data is stored in `data/gsb-amc-records.json`; private field evidence is stored in `data/gsb-amc-media`. Back up both locations together. `TRUST_CORE_DATA_DIR` can redirect these JSON and media stores for isolated deployments.

The survey and GSB modules currently use local JSON files and filesystem media storage. Deploy them only with persistent writable storage and a single application instance; this storage design does not provide database transactions or safe multi-instance writes. Browser GPS and photo stamps are field evidence metadata and are not cryptographic proof of device location or capture time.

**Forgot PIN recovery** sends a single-use, 30-minute PIN reset link to both `indianart.admin@gmail.com` and `indianart.designing@gmail.com`; the current PIN is never emailed. Configure `INSTALLATION_SMTP_HOST`, `INSTALLATION_SMTP_PORT`, `INSTALLATION_SMTP_USER`, `INSTALLATION_SMTP_PASSWORD`, `INSTALLATION_RECOVERY_FROM`, and `INSTALLATION_PUBLIC_URL` in the server environment. Use an HTTPS public URL outside local development. The email link is sent to both fixed recovery addresses and reset tokens are stored only as hashes. Without SMTP configuration, PIN recovery remains unavailable and returns an explicit configuration error.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
