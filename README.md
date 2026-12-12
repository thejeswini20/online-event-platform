# onlineworkshop.in

**Your Free Hour, Well Spent.** An online workshop and webinar discovery platform built on the existing React, Vite, TypeScript, Express, MongoDB, Redis, and BullMQ architecture.

The Phase 1 foundation supports learners, organisers, and administrators; online-only discovery; organiser submissions with mandatory admin review; free, paid, and unverified pricing labels; saved workshops; category preferences; and event management. Public discovery contains only approved, upcoming online workshops. It does not invent or seed fake events.

## Project structure

- `frontend/` contains the React/Vite application, screens, shared UI, assets, frontend tests, and Netlify build.
- `backend/` contains the Express API, MongoDB models and connection lifecycle, authentication, background jobs, integrations, and backend tests.
- The root npm workspace provides shared dependency installation and optional commands to run/build/test both apps together. Each workspace also has its own package manifest and can be run separately.

## Features

- Search and paginate upcoming workshops. Filter by category, country, region, continent, date, price, difficulty, eligibility, and event attributes.
- Show event details, organiser links, speakers, agenda, learning outcomes, prerequisites, certificates, and recording availability when supplied.
- Display verified-free, paid, and price-unverified statuses separately. A description containing “free” is not pricing evidence.
- Save workshops, record user-confirmed external registrations, set learning interests, and view registration history and in-app notifications.
- Sign up as a learner or organiser. Passwords are bcrypt-hashed; sessions use an HttpOnly cookie. The configured `ADMIN_EMAIL` is promoted during database initialization and other admin roles are demoted.
- Let organisers submit online workshops, upload banners, edit pending/rejected submissions, and see approval status. Submissions are private until an admin approves them.
- Let admins moderate submissions, manage users and categories, create drafts, publish or schedule workshops, feature/trend/editor-pick/sponsor approved listings, review and remove potential duplicates, check source and registration links, remove expired listings, and view real MongoDB analytics. Admin views refresh every 30 seconds while visible.
- Seed the eight launch/future category records at MongoDB initialization. No event fixtures are seeded; use genuine organiser sources or reviewed submissions for event content.
- Preserve the configurable RSS/Atom source manager and health reporting. Provider API adapters and outbound newsletter delivery are not claimed as connected unless configured and implemented.

## Requirements and local setup

1. Install Node.js and npm, then install all workspace dependencies from the project root:
   ```bash
   npm install
   ```
2. Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env` only when those files do not already exist. Generate a strong backend `JWT_SECRET` (for example with `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`), and set a valid `MONGODB_URI`. Never commit either `.env` file.
3. Start MongoDB. The default local URI keeps the existing `eventsphere` database name for compatibility:
   ```text
   mongodb://127.0.0.1:27017/eventsphere
   ```
4. Redis is recommended for durable BullMQ scheduling. Without Redis, the API reports the actual degraded worker status and uses the existing in-process fallback. For local Redis:
   ```bash
   docker run --name onlineworkshop-redis -p 6379:6379 -d redis:7-alpine
   ```
5. To start both apps from the root workspace:
   ```bash
   npm run dev
   ```
   To run each app independently, start the backend from `backend/` with `npm run dev`, then start the frontend from `frontend/` with `npm run dev`. The frontend waits for the backend and MongoDB indexes to become ready before starting Vite. Open `http://localhost:5173`; its `/api` proxy uses frontend `BACKEND_URL` (default `http://localhost:3001`), matching backend `PORT`.

### Netlify frontend and separate API deployment

- Configure Netlify using the root `netlify.toml`: it builds the `frontend` workspace and publishes `frontend/dist`. Set the Netlify build variable `VITE_API_URL=https://<public-backend-host>` (origin only: no `/api` suffix). Vite embeds this value at build time; rebuild/redeploy the frontend after changing it. The API client fails explicitly in production if it is missing, invalid, insecure, or points to localhost.
- For a Render Node web service, leave **Root Directory** blank (repository root), use `npm ci` as the install command, `npm run build --workspace backend` as the build command, and `npm start --workspace backend` as the start command. The root `.npmrc` includes development dependencies because the backend type-checks with TypeScript and runs with `tsx`. Provide `NODE_ENV=production`, a platform-provided `PORT`, `MONGODB_URI`, a strong random `JWT_SECRET`, and `ADMIN_EMAIL`. To create the first admin account, set a unique `ADMIN_BOOTSTRAP_PASSWORD` (at least 12 characters); after creation, remove it. To reset an existing account's password, also set `ADMIN_RESET_PASSWORD_ON_START=true` for one startup, then remove both variables and redeploy. Keep these values only in backend environment settings, never in the repository or Netlify frontend variables. For the current Netlify site, set backend `CLIENT_URL=https://stalwart-lamington-02703e.netlify.app` (origin only, no trailing slash) and add any additional exact Netlify/custom-domain origins to comma-separated `CORS_ORIGINS`. Do not include paths in these origins.
- Provide `REDIS_URL` for durable background jobs. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM` if password-reset email is required. Configure database network access to permit connections from the backend host.
- Production authentication uses credentialed HTTPS requests and `SameSite=None; Secure` HttpOnly cookies. Browsers may block third-party cookies when Netlify and the API use unrelated domains; for dependable sessions, use a custom site domain and an API subdomain under the same registrable domain.
- The Netlify SPA fallback serves React routes such as `/admin/login` directly. API calls go to `VITE_API_URL`, not to Netlify's static host.

The app does not bundle feed URLs or fabricate workshop content. Organisers can submit legitimate listings for review. Admins may also configure an authorized HTTPS RSS/Atom feed in **Admin → Sources**. Feed items must identify an upcoming online event with a secure official URL and time zone. Missing or ambiguous pricing stays unverified. Eventbrite and Devpost currently use public listing endpoints; the corresponding token variables are not consumed by those connectors. Meetup and Sessionize remain unimplemented. Newsletter delivery requires a configured provider.

## Roles and administration

### Learner

Create an account at `/signup`, choose **Learner**, then browse workshops, save listings, track confirmed external registrations, set category interests, and manage notification preferences.

### Organiser

Create an account at `/signup`, choose **Organiser**, then open `/organizer`. Submit online workshop details and an official registration URL. Only pending or rejected submissions can be edited; updates return to the review queue. Uploaded images are private to the uploader and administrators until the workshop is approved.

### Admin

1. Set `ADMIN_EMAIL` in the server environment. If its account does not exist yet, set a unique `ADMIN_BOOTSTRAP_PASSWORD`; database initialization creates that account as an admin. To reset an existing admin's password, also set `ADMIN_RESET_PASSWORD_ON_START=true` for one startup. Remove the password and reset flag immediately afterward. Any other admin roles are demoted.
2. Sign in at `/admin/login`; successful administrator authentication opens `/admin/dashboard`. Login email addresses are normalized to lowercase. The admin user-management API only permits granting admin role to the configured email.
3. Review pending organiser submissions and explicitly classify their pricing. To mark admission verified free, provide official evidence. Paid or unverified listings are never labelled free.
4. Manage workshops at `/admin/dashboard`, users and categories at `/admin/users` and `/admin/categories`, and source setup and sync status at `/admin/sources`. `/admin` redirects to the dashboard.

## API overview

- `GET /api/health` — actual API, MongoDB, Redis/worker, feed, and provider health.
- `GET /api/categories` — active categories and counts of upcoming approved workshops.
- `GET /api/events` — paginated public discovery. Optional query filters include `search`, `category`, `country`, `region`, `continent`, `from`, `to`, `price=free|paid|unverified`, `difficulty`, `featured=true`, `editorsPick=true`, and `sort=upcoming|newest`.
- `GET /api/events/:id` — approved, upcoming online workshop details.
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` — authentication and session management.
- `GET /api/users/me`, `PATCH /api/users/me/preferences` — learner profile and notification/category preferences.
- `POST/DELETE /api/users/me/saved/:eventId`, `GET /api/users/me/saved` — saved workshops.
- `GET /api/organizer/workshops`, `PUT /api/organizer/workshops/:id` — organiser-owned submissions.
- `POST /api/events` — submit an online workshop for admin review.
- `/api/admin/events`, `/api/admin/events/pending`, `/api/admin/events/:id/review` — admin workshop management and moderation.
- `/api/admin/users`, `/api/admin/categories`, `/api/admin/stats` — administration, category control, and database-backed metrics.
- `POST /api/newsletter` — stores an email subscription request. It does not claim to send email; newsletter delivery needs a configured provider/worker.
- `/api/admin/sources` and `POST /api/admin/sync` — configured RSS/Atom feed management and synchronization.

## Scripts and validation

- `npm run dev` — run backend and frontend workspaces together; the frontend waits for API readiness
- `npm run dev:backend` / `npm run dev:frontend` — run one workspace from the root
- `npm run build` — type-check the backend and build the frontend
- `npm test` — run unit/service tests in both workspaces
- `npm run test:api` — backend HTTP/auth/event integration test (requires a running API and MongoDB)
- `npm start` — start the backend workspace
- `npm run preview` — preview the frontend production build

SMTP is required for password-reset email. Newsletter delivery is not implemented. Redis is required for durable queue processing; the fallback scheduler is process-local. Public coverage depends on real approved submissions and feeds and must not be interpreted as exhaustive worldwide coverage.
