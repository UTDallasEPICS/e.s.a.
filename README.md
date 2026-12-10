# EPICS Super App (ESA)

ESA helps EPICS staff coordinate student enrollments, partner projects, teams, and semester reporting. The program workspace is the Database page at `/database`; Team Formation is at `/team-formation`. Administrators manage users and access AI reports. Approved users can use the workflows available to their role. New accounts await approval after the first account bootstraps a fresh database as its administrator.

## Development setup

Use Node.js 22 (`better-sqlite3` does not load on newer Node) and an installed pnpm. From the repository root, in PowerShell:

```powershell
pnpm install --frozen-lockfile
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Before starting ESA, set a unique `BETTER_AUTH_SECRET` and keep `BETTER_AUTH_URL` equal to the local origin. To enable sign-in, configure the authorized SMTP account using `EMAIL_HOST`, `EMAIL_USER`, `EMAIL_PASS`, and `EMAIL_FROM`. The From address must be the SMTP account or an authorized alias. For AI Mode, add a server-side `NUXT_OPENROUTER_API_KEY`. Keep real values in the local environment or the deployment secret store.

```powershell
if (!(Test-Path dev.db)) { New-Item -ItemType File dev.db | Out-Null }
pnpm exec prisma generate
pnpm exec prisma migrate deploy
pnpm dev
```

Open [the local workspace](http://localhost:3000/database). Go to [Sign in](http://localhost:3000/auth), enter your email, choose **Email Me a Code**, and enter the six-digit code delivered to your inbox. Password sign-in is disabled. On a fresh database, have the intended administrator sign in first. For subsequent accounts, an existing administrator approves access on the Users page. An SMTP authentication error such as `535` requires valid credentials for the configured sending account.

## Technology and integrations

| Component | Use |
| --- | --- |
| Nuxt, Vue, TypeScript, Nuxt UI | Application routes, interface, and server API |
| SQLite and Prisma | Local relational database, migrations, and generated client |
| Better Auth and Nodemailer | Sessions and SMTP delivery of one-time sign-in codes |
| OpenRouter | Interprets natural-language reporting requests. ESA validates the plan and calculates results from its records. |
| Chart.js, vue-chartjs, jsPDF | Charts and downloadable reports |
| Discord and GitHub (Octokit) | Configured team automation and repository management integrations |
| pnpm and Docker | Dependency management and optional application packaging |

## Pages and workflows

| Page | Required operations |
| --- | --- |
| Dashboard | Select a semester, review enrollment and projects, run administrator AI reports, and open pinned results. |
| Students | Search and filter students, review semester and project history, and manage student records from the workspace. |
| Projects | Browse by semester, review partner and team details, and add or continue projects. |
| Insights | Review semester trends, adjust chart options, and export reports. |
| Settings | Adjust theme and typography, and review recovery or assignment history. |
| Sign in and Inactive | Request and verify an email code, and explain pending approval. |
| Users | Administrators approve accounts and manage user access. |
| Database, Team Formation, and Automation | Use the operational views for database management, team formation, and configured integrations. |

- **Staff reporting** · Sign in → Dashboard → Students or Projects → Insights → export a report.
- **Administrator onboarding** · Sign in → Users → approve an account → the approved user signs in through their own email code.
- **Administrator AI reporting** · Sign in → Dashboard → AI Mode → ask a question → inspect, refine, print, or pin the result.
- **Team coordination** · Sign in → review enrollment and projects → Team Formation → use authorized automation when configured.

## Database and imports

- `prisma/schema.prisma` defines SQLite tables. `prisma/migrations/` contains schema migrations. Use `pnpm exec prisma migrate deploy` to apply them without resetting the database.
- `pnpm exec prisma db seed` runs the verified snapshot import through `scripts/importVerifiedData.ts`. Run it only on an authorized database with the intended dataset. Review `scripts/importFall2026.ts` before running the separate Fall import.
- AI reports also read `app/components/verified-data.json`. It is git-ignored: `pnpm dev` creates it from the empty `verified-data.example.json`, and staff with an approved import place the real file there locally. **Never commit it or any other file with student records** (this repository is public). Keep credentials and local database files out of Git too.
- `pnpm prisma:reset` erases the configured database. Use it only for a disposable local database.

## Deployment and staging

Build with `pnpm exec prisma generate` and `pnpm build`. Start the built server with `node .output/server/index.mjs`. Apply migrations to the intended database before starting the deployment. Provide runtime credentials through the environment, set `BETTER_AUTH_URL` to the deployed origin, and persist the SQLite file and any upload directory across restarts. The root Dockerfile packages the application. SQLite runs in-process, so a separate database container is unnecessary.

The checked-in stage and production workflows are placeholders. A staging URL and the actual deployment procedure still need confirmation from Tushar Wani (`tusharwani` on Discord). Once available, record the URL here and verify sign-in, role access, and the workspace on staging before merging the release into the default branch.

## Handoff files and checks

- `app/` contains the frontend. `server/` contains APIs and integrations.
- `figma/version 1/` and `figma/version 2/` contain the two exported designs.
- `scripts/` contains import, validation, and maintenance commands. The [file walkthrough](docs/code-walkthrough/README.md) provides additional navigation.
- `pnpm check:views` checks Vue templates. `pnpm test` runs the reporting and rendering suite. Data-dependent tests should use a disposable development database and the expected fixture dataset.
