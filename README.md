# Dr Sirine Soussi Website and CMS

Astro website and Cloudflare-hosted CMS for Dr Sirine Soussi. The public site covers the practice profile, interventions, medical content, appointment requests, and a consent-gated Avant/Apres gallery. The CMS stores structured data in Cloudflare D1 and media in a private R2 bucket.

## Start Here

- `docs/next-session-handoff.md`: current worktree state, risks, decisions, and ordered next steps
- `docs/site-edits-checklist.md`: requested site changes and completion status
- `PRODUCT.md`: audience, product purpose, voice, and compliance principles
- `DESIGN.md`: current public design tokens and component rules
- `docs/agentic-workflow.md`: broader delivery and quality workflow

## Local Development

Requirements: Node.js and npm. Cloudflare bindings are used by the app; Supabase credentials are only needed by the legacy Avant/Apres import scripts.

```bash
npm ci
cp .dev.vars.example .dev.vars
npm run db:local
npm run dev -- --host 0.0.0.0
```

The local URL is normally `http://localhost:4321/`. Set a local `CMS_PASSWORD` and `CMS_ACTOR_ID` in `.dev.vars`. Create the corresponding local actor in D1 before using CMS write features:

```bash
npx wrangler d1 execute aesthetic-medicine-cms-db --local --command "INSERT INTO cms_actors (id, display_name, role, active, created_at) VALUES ('replace-with-uuid', 'Local Admin', 'admin', 1, datetime('now'))"
```

Use the same UUID as `CMS_ACTOR_ID`. The local D1 database and R2 bucket are separate from the remote resources.

## Cloudflare Deployment

The Cloudflare resources are configured in `wrangler.jsonc`. Before deploying, review and apply the D1 migration, seed an active CMS actor in remote D1, and configure `CMS_PASSWORD` and `CMS_ACTOR_ID` as Pages production secrets. The Pages project uses `main` as its Direct Upload production branch. Pass the same `SITE_URL` to Astro at build time as the runtime value in `wrangler.jsonc` so canonical URLs, the sitemap, and CMS notification links use the deployed origin.

```bash
npx wrangler pages project list
# Run only if the project is missing:
npx wrangler pages project create aesthetic-medicine-surgery-website-cms-cloudflare --production-branch main --force
npm run db:remote
# Seed the actor and set production secrets before this build and deploy:
SITE_URL=https://aesthetic-medicine-surgery-website-cms-cloudflare.pages.dev npm run build
npm run deploy -- --branch main
```

`npm run db:remote` applies the checked-in D1 schema migrations. Supabase records and media require a separate migration after the source, authorization, retention requirements, and applicable healthcare compliance requirements have been confirmed. Astro excludes the local clinical review directories from deployable builds. The private R2 bucket is bound through `MEDIA`.

Use the configured `pages.dev` origin with an authenticated CMS session to smoke-test booking submission with synthetic data. Booking emails are skipped on Pages URLs. Connect the production domain after smoke testing, then update `SITE_URL` in Wrangler and rebuild for the new origin.

Authenticate Wrangler with `npx wrangler login` before running remote D1 commands or deploying.

### Booking notifications

Configure `RESEND_API_KEY`, `BOOKING_NOTIFICATION_EMAIL`, and `BOOKING_NOTIFICATION_FROM` as local `.dev.vars` values or Cloudflare Pages production secrets. For initial testing, the recipient can be `brahem.dali.9@gmail.com` and the sender `onboarding@resend.dev`; Resend restricts its test sender to the account owner's email. For production, verify a sending domain and use its address. Configure `SITE_URL` to the deployed site origin so the CMS link works for staff.

The notification contains a generic message and CMS link, without patient information. A request is saved even if sending fails. The app logs failures without patient data. There is currently no automatic retry or delivery guarantee, so staff must monitor the CMS inbox and server/provider logs.

## Verification

```bash
npm run check
npm run build
bash scripts/verify_placeholders.sh
```

## Sources Of Truth

- Shared practice contact details: `src/lib/site.ts`
- Public design tokens: `src/styles/global.css` and `tailwind.config.mjs`
- Local intervention content: `src/content/interventions/`
- D1 schema history: `migrations/`
- Legacy Supabase schema history and import scripts: `supabase/migrations/` and `scripts/import-*.mjs`
- Runtime CMS access: `src/lib/cms/`

## Safety Rules

- Do not delete or rewrite existing Supabase content without explicit approval.
- Do not remove tracked clinical preview media until consent, retention, and replacement status are confirmed.
- Preserve existing paired Avant/Apres cases while the proposed one-image CMS flow is being decided.
- Do not publish placeholders, unsupported outcome claims, or guaranteed-result language.
- Keep generated intervention photography until the final visual pass, as requested.
