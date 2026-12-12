# EPICS Super App (ESA)

ESA helps EPICS staff coordinate student enrollments, partner projects, teams, and semester reporting. The program workspace is the Database page at `/database`; Team Formation is at `/team-formation`. Administrators manage users and access AI reports. Approved users can use the workflows available to their role. New accounts await approval after the first account bootstraps a fresh database as its administrator.

## Development setup

You need:

- **Node.js 22** (`better-sqlite3` does not load on newer Node) and pnpm.
- **Python 3.8+ with OR-Tools** for Team Formation: `pip install ortools`. Generate fails without it. Nothing else needs Python.
- **Optional, for reading project PDFs:** a small virtual environment with `pypdf`. ESA uses `.venv-project-pdf/bin/python` when it exists, otherwise `python3` (or set `PROJECT_PDF_PYTHON`):

  ```bash
  python3 -m venv .venv-project-pdf && .venv-project-pdf/bin/pip install pypdf
  ```

From the repository root, in PowerShell:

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

On macOS or Linux, the same steps are:

```bash
pnpm install --frozen-lockfile
[ -f .env ] || cp .env.example .env
touch dev.db
pnpm exec prisma generate
pnpm exec prisma migrate deploy
pnpm dev
```

Open [the local workspace](http://localhost:3000/database). Go to [Sign in](http://localhost:3000/auth), enter your email, choose **Email Me a Code**, and enter the six-digit code delivered to your inbox. Password sign-in is disabled. On a fresh database, have the intended administrator sign in first. For subsequent accounts, an existing administrator approves access on the Users page. An SMTP authentication error such as `535` requires valid credentials for the configured sending account. Staff can also choose **Sign in with UTD SSO** when `UTD_SSO_URL` and `UTD_SSO_CLIENT_ID` point at the EPICS auth broker (see `.env.example`). Someone who signs in before an administrator approves them lands on the **Account Inactive** page, which has a **Sign out** button so they can try another email.

### Environment keys at a glance

| Key | What it turns on |
| --- | --- |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | Sessions. The URL must match the address in the browser, port included. |
| `EMAIL_HOST`, `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_FROM` | Emailed sign-in codes. |
| `UTD_SSO_URL`, `UTD_SSO_CLIENT_ID` | The **Sign in with UTD SSO** button. |
| `NUXT_OPENROUTER_API_KEY` | AI Mode (natural-language reports on the Dashboard). |
| `OPENROUTER_API_KEY` | JEV skill scoring in Team Formation. A separate key name from the one above; both can hold the same OpenRouter key. |
| `DISCORD_BOT_TOKEN`, `GUILD_ID`, `GITHUB_TOKEN` | The Automation page (Discord channels and roles, GitHub repositories). |

OpenRouter calls are billed to whoever owns the key. Every AI report and every JEV-scored Generate makes paid requests, so use a key with a spending limit and never commit it.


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
| Database (All records) | Edit any record directly. Changes are staged and saved together with **Confirm**. |
| Team Formation | Build each semester's teams in four steps. See [Team Formation](#team-formation). |
| Automation | Create Discord channels and roles and GitHub repositories for finished teams, when configured. |

- **Staff reporting** · Sign in → Dashboard → Students or Projects → Insights → export a report.
- **Administrator onboarding** · Sign in → Users → approve an account → the approved user signs in through their own email code.
- **Administrator AI reporting** · Sign in → Dashboard → AI Mode → ask a question → inspect, refine, print, or pin the result.
- **Team coordination** · Sign in → review enrollment and projects → Team Formation → use authorized automation when configured.

## Team Formation

Team Formation (`/team-formation`) runs one semester at a time, for each meeting day (Wednesday and Thursday). It has four steps:

1. **Semester.** Pick or create the semester. The table shows where each day stands (no bids yet, bids in, teams built, final).
2. **Bid Files.** Upload each day's student bid CSV. This creates the students, their ranked picks and that day's project teams. Click a day's row to view the bid file again. Then use **Import project PDFs** to read the project descriptions out of that day's projects PDF, review them and save them. Skill matching needs these descriptions; a warning lists any project still missing one.
3. **Manage Teams.** **Generate** (later **Regenerate**) runs the CP-SAT solver, which places every student so as many as possible get a top pick while keeping team sizes and EPCS 3200 coverage within the rules. Team settings hold the size limits and other rules. Then adjust by hand on the **Workbench**: drag to move or swap students, lock someone so Regenerate keeps them in place, and undo. The header shows how many students landed on a top-3 pick. **Tie-breaks** explains who competed for each crowded project and why each student was placed. **Export** downloads the teams as a CSV. Every Generate is saved under **Version history**, so an earlier version can be brought back.
4. **Finalize.** A summary page for each day: the numbers, how students did on their picks, and who is on each team. **Make final** marks the chosen version as the semester's teams. Nothing else on this page changes a team.

**Skill tie-breaks.** When more students pick a project than it can take, ESA compares each student's skills with the project description. By default it uses a built-in text match (TF-IDF). Turn on **Score skills with JEV** in Team settings to have the JEV model on OpenRouter score them instead (`OPENROUTER_API_KEY`), and use **Test JEV** to check the connection. Only skill text and project descriptions are sent, never names or emails. Each Generate caps how many JEV requests it makes; past that cap, the remaining projects fall back to the built-in match, and the result says which ones did.

The solver design is in [docs/design/team_generation.md](docs/design/team_generation.md), skill scoring in [docs/design/description-scoring.md](docs/design/description-scoring.md), and the screen-by-screen behavior in [docs/design/ui.md](docs/design/ui.md).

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
- `pnpm check:views` checks Vue templates.
- `pnpm test` runs the unit tests (Vitest, `tests/unit`).
- `pnpm test:ai` runs the AI reporting tests. Tests that need the private `verified-data.json` records skip themselves when the file is the empty example. The rest need a migrated `dev.db`.
- `pnpm test:e2e` builds the app and drives it in Chrome with Playwright (`tests/e2e`, port 3100). `ESA_SKIP_BUILD=1` reuses the last build.
- `pnpm test:all` runs all three. Run it before opening a pull request, especially after changing Team Formation. The unit and browser tests use made-up students in throwaway databases under `tests/.tmp`, never `dev.db`.

## Contributing

Work on a branch and open a pull request into `dev`. Describe what changed in plain words and say how you checked it. Never commit `.env`, `dev.db`, `verified-data.json` or anything else with student records or keys.
