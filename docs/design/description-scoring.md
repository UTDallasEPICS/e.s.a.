# Project descriptions and skill scoring

Staff enters descriptions through **Database → Projects → expand a project →
Description → Confirm**. The existing input remains in place, with help text asking
for what students will build, technical tasks, and known technologies/equipment.
No separate project skills entry is needed. Existing legacy `Project.skills` data
is retained but is no longer used for live matching.

## Save and scoring workflow

1. `app/pages/database.vue` mounts `ProjectsTab.vue`, which loads `/api/projects`.
2. `DataTable.vue` registers fetched project records in `useStagedChanges`.
3. `ProjectRowExpansion.vue` reads and stages the `description` field. Typing does
   not save or run scoring.
4. **Confirm** emits the staged changes. `useStagedSave` calls `ProjectsTab`'s
   update function, which sends `PUT /api/projects/:id` with the changed fields.
   New projects use `POST /api/projects`, including `description`.
5. `server/utils/schemas.ts` validates the request; `projectService.ts` writes
   `Project.description` through Prisma and reloads projects after the save.
6. Team generation and 3200 suggestions load the stored description alongside
   student enrollment skills. With JEV enabled, `skillFitService.ts` sends skills
   and descriptions only for students competing for an oversubscribed project
   among their top three picks. Names, email addresses, and demographics are not
   included in the model request. The tie-break report can use a staff-selected
   pick depth.
7. JEV returns a typed 0–3 rubric score. The server validates score, confidence,
   probability bounds/sum, and consistency with the weighted rubric, then divides
   by three. The cache fingerprint includes model, rubric, and both input texts;
   editing a description invalidates its old score. Cache is bounded and in-memory;
   restarting the server clears it.
8. If any model request fails for a project (timeout, HTTP error, malformed result,
   request-size limit, or budget limit), all candidates for that project use the
   local TF-IDF cosine. Requests are not automatically retried, and failed pairs
   have a one-minute cooldown. There are at most 100 new pair requests per scoring
   invocation, with concurrency four and a 12-second timeout per call. The request
   limit is not a monetary cap.
9. `ortools.ts` passes descriptions and any successful model scores to Python.
   `skill_match.py` computes TF-IDF from the run's student skill strings and project
   descriptions for all pairs without a provided model score. The existing solver
   requires ranked teams for bidders. It maximizes top-three coverage first, then
   weighted preferences and team fit, then experience, and uses skills last. Skills cannot trade away the score of an earlier objective.
10. The tie-break report reads the same descriptions, shows each project's method,
    and displays missing input as unscored. Generation reports missing descriptions
    and model fallback. A blank description contributes zero skill points in the
    solver, rather than blocking team generation.

Descriptions do not automatically regenerate teams. Staff must regenerate or run
3200 suggestions to apply updated descriptions. The report is recomputed when
opened. Its ordering explains tie-break criteria; other choices, locks, and capacity
can still cause final team assignments to differ.

## Configuration and local verification

- `OPENROUTER_API_KEY` enables JEV. The default provider is JEV if configured,
  otherwise TF-IDF. `SKILL_TIEBREAK_PROVIDER=tfidf` forces local-only scoring.
- Team settings expose **Score skills with JEV** and **Test JEV**. The test button
  makes a real, billable synthetic request only when clicked. Launching the server,
  loading Database, typing descriptions, or saving them makes no model call.
- Opening Manage Teams can generate an empty day's initial teams automatically, as
  in the existing dev workflow. With JEV enabled and populated descriptions, this
  can trigger scoring. Switch JEV off to explore generation without API calls.
- The optional Gemini backend remains available to existing API consumers, also
  using descriptions. Staff controls use JEV or TF-IDF.
- Descriptions must be populated first: the local database inspected during this
  change had 41 projects and zero nonempty descriptions. Bid imports still create
  new projects with an empty description; staff fills it in through Database.
- Automated tests use fabricated provider responses. The isolated Fall 2026
  experiment scored all 29 contested projects after temporarily raising the
  request cap. API reference: <https://openrouter.ai/docs/guides/community/jev>.

Offline checks:

```sh
node --experimental-strip-types --test server/services/skillFitService.test.mts
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s server/services/CPSAT -p 'test_*.py'
PYTHONDONTWRITEBYTECODE=1 sh scripts/skills-baseline/check_parity.sh
python3 -m unittest discover -s scripts/skills-baseline -p 'test_*.py'
npm run build
```

A separate test on an isolated copy of the local database verified description
update validation, persistence, readback, and its use in local scoring. Browser
verification of the signed-in save flow requires completing local sign-in.

## Branch status checked for this change

`origin/dev` at `2f8ea51` includes the integrated team board, 3200 locking/forced
placement, no-bid handling, version history/finalization, and staged tie-break
algorithm. It was merged locally into `skills-tiebreaker-benchmark` at `f73cb5a`.

`origin/database-ui-redesign` is not an ancestor of dev. Its separate redesigned
project editor uses `contentStore.ts` and browser local storage; its student intake
form is not a partner proposal endpoint. That overhaul was not merged as part of
this scoring change. The working database-backed staff editor remains in use.


## Local database redesign and bulk description flow

The database team's visual design is now adapted into `/database`, backed by the
existing authenticated APIs. Dashboard counts, project and student directories,
partner contacts, and enrollment insights come from database records. Record
editing uses the existing staged editors; descriptions can also be saved directly
in the expanded Projects view. Only appearance and pin preferences use browser
storage. There is no browser-only store of project or student records.

Student bids remain collected outside the website in the unchanged CSV format.
After upload, Team Builder points out missing project descriptions and links to
Database → Projects → Import descriptions. Staff can download a prefilled project
list, fill descriptions together, and upload the CSV, or paste spreadsheet rows.
The preview matches exact project IDs or unique exact names, rejects duplicates
and unknown/ambiguous projects, and skips blank descriptions. The bulk API updates
all descriptions in one transaction; an invalid project rolls back the entire
import. It never creates projects or makes a model call. Descriptions remain on
Project across semesters and are not overwritten by student bid imports.

The partner source is now confirmed: the Wednesday and Thursday EPICS project
PDFs contain objectives, semester goals, and explicitly requested skills. Staff
can import those through Team Building as described below; the existing spreadsheet
import remains available for record maintenance.

The team-builder skin changes colors, fonts, and surfaces without changing its
stages, board interactions, or solver. The database redesign's sample AI assistant,
fictional race data, and browser-only deletion/recovery actions were not carried
into the live views. Student intake reuses the existing bid-file import instead
of replacing the external bid collection process.

For a preview without external model calls, start the server with
`SKILL_SCORING_OFFLINE=true`. The override blocks provider resolution, model scoring,
and the synthetic provider test buttons even when API keys are configured.


## Lowest-priority skill points and mentor storage

Skill fit remains the third and last solve stage for both full generation and 3200
suggestions: primary assignment objective → experience → skills. Each stage holds
its predecessor's best found objective value fixed. Raw points are also explicitly
ordered: smallest positive primary increment 250,000; maximum per-pair experience
114,000 (minimum positive experience 1,000); maximum per-pair skill fit 594. Primary
scores returned to the UI are divided by the scale, preserving their reported units.
Regression tests cover point bounds, preference priority, and experience priority.

Mentors use the same `Student` person table, with `Student.isMentor = true` marking
eligibility for the mentor picker. Assignment is a separate `Membership` linking
`studentId` to `teamId` with `isMentor = true`; `Team` supplies project and semester.
There is no separate Mentor table and no automatic mentor assignment in the solver.
These are separate from authentication User roles and partner Contact records.
Generation selects non-mentors and replaces only non-mentor, unlocked memberships,
so mentor assignments survive regeneration and do not consume student team seats.

Staff creates or edits the person under Database → Students → Manage student records
and enables Is Mentor. Then Database → Projects → Manage project records → expand
project → semester team → Add Mentor → picker Confirm → table Confirm saves the
assignment. A local browser walkthrough verified creation, assignment, persistence,
and preservation after regeneration with synthetic records in Spring 2027.

The right navigation rail now has two equally sized hit targets: Next above Previous.
The bottom mobile rail uses the same two controls side by side. Existing blockers,
step navigation, and disabled final/first-step states remain intact.

## PDF briefs in the bid upload step

On **Team Building → Bid Files**, each day accepts its unchanged bid CSV plus up
to five optional project PDFs (10 MB each). **Upload bids and review PDFs** first
imports the bids using the existing endpoint, then refreshes project identities and
opens the PDF review dialog. Bids remain saved if reading a PDF fails or staff
closes the review without saving. An uploaded day also has **Import project PDFs**
for adding briefs later. No trip to Database is needed.

The authenticated `POST /api/projects/pdf-preview` endpoint pipes uploaded bytes to
the local `pypdf` reader. The reader recognizes the supplied EPICS slide layout by
title/status, objectives and requested/useful-skills headings. It uses visual text
positions to handle slides whose organization text is serialized before the project
title. Organization overviews and contact pages are excluded. Source filename, page
range, term, day and organization are shown as review context, not persisted as new
project or semester records. This is a reader for this slide format, not a general
PDF-to-database inference system. There are no model calls or network requests.

Unique exact project names and verified title aliases are matched only within the selected semester/day.
Unknown or ambiguous names require manual mapping; staff can skip them. A PDF for
another known lab day is rejected. Staff reviews the source term and partner because
project descriptions are shared across semesters. Warnings start unchecked, text is
editable, duplicate target IDs block saving, and replacing existing text requires
an explicit acknowledgement. Reading alone never saves or creates projects.

Saving uses the existing all-or-nothing descriptions transaction. It writes explicit
requested text to the existing `Project.skills` field and combines objectives and
requested skills in `Project.description`, which the scorer already consumes. CSV
imports omit `skills` and therefore preserve that field. No schema migration is
needed. Saving does not regenerate teams or enable a scoring provider.

### Reader installation and limits

```sh
python3 -m venv .venv-project-pdf
.venv-project-pdf/bin/pip install -r server/services/project-pdf/requirements.txt
```

The server uses `PROJECT_PDF_PYTHON` if supplied, then the local environment above,
then `python3`. On Windows the local interpreter is `Scripts/python.exe`.
The Python script is a Nitro server asset, included in production builds. The Docker
runtime installs Python and this requirements file in `/opt/project-pdf`.
It adds one pinned dependency, `pypdf==6.21.4`, isolated from system Python.

The reader rejects encrypted, malformed and image-only PDFs and caps page count,
content-stream size, output size and execution time. Scans need a separate OCR step;
no OCR or LLM fallback runs silently. Unrecognized pages are flagged for review rather
than guessed. Live scoring stays independently controlled by `SKILL_SCORING_OFFLINE`.

### Local verification

```sh
node --experimental-strip-types --test app/utils/descriptionImport.test.mts app/utils/projectPdfImport.test.mts server/services/skillFitService.test.mts
PYTHONDONTWRITEBYTECODE=1 .venv-project-pdf/bin/python -m unittest discover -s server/services/project-pdf -p 'test_*.py'
```

`scripts/test-project-pdf-flow.mts` is an HTTP integration harness for a separately
seeded, isolated test server on port 3102, never the regular development database.
It uses synthetic students, the two local source PDFs, and disabled live scoring.
It verifies bid creation, preview-only reads, extraction of 16 and 14 briefs,
description/skills persistence, transaction rollback, CSV compatibility, malformed
PDF rejection, and team generation with each student assigned exactly once.
The test session and local login fixture are not application routes or production
authentication changes.

Verified locally on December 2, 2026: 19 JavaScript import/scoring tests, 5 Python
PDF-reader tests, and 35 solver tests passed. The Node 22 production build succeeded.
The HTTP flow extracted all 30 briefs, saved two selected test projects, and placed
eight synthetic students into two teams with four students and one 3200 each.
The browser verified choosing a CSV and PDF together, automatic review handoff,
semester/day-scoped matching, replacement acknowledgement, saving, and the team
board. A comparison of all 1,869 pre-existing rows found no changes; every test
write was made to an isolated database copy. No live model calls or pushes occurred.
The Dockerfile was updated for the dependency but a Docker image was not built in
this local verification.

### Corrected F26 source-file check

The actual `Downloads/F26/Project_Bid_Response_Wed_Lab.csv` and
`Project_Bid_Response_Th_Lab.csv` were subsequently tested against a fresh isolated
database copy. All 76 Wednesday and 85 Thursday rows import without SSO IDs or
emails; repeated uploads preserve the same people, descriptions and skills.
The earlier Spring 2026 CSVs are not appropriate for these Fall 2026 PDFs.

One legacy partial-name match incorrectly collapsed Caregiver Compassion Bot's
explicit Hardware Team and Software Team bid choices. Explicit team suffixes now
require exact titles and are created as separate projects (HARDWARE/SOFTWARE).
The single PDF brief maps to both explicit variants, displaying separate review
rows and preserving the shared source text and skills. No inferred per-team skill
partition is made; staff may edit each team's description in the preview.

The real inputs produce 16 Wednesday projects and 15 Thursday team variants from
30 PDF briefs. All 31 target mappings are automatic, including these five verified
source-title aliases:

| PDF title | Bid-created project |
| --- | --- |
| Participant and Intern Attendance Tracking System | Participant and Intern Attendance Tracking |
| EPICS Alumni Tracker | Alumni Tracker |
| BeyondNeuro – Cognitive Wellness Platform | Free Cognitive Wellness Platform |
| Website Calendar/Event Application | Website Calendar/Event App |
| Inventory Tracking Application | Inventory Tracking |

These directional aliases apply only to unique targets within the selected semester/day.
Unknown or ambiguous titles remain unselected; substring and fuzzy matching are not used.
The real-file audit requires zero unmatched rows and saves only in the isolated test database. All 31 saved descriptions and skill fields were checked
against their source text, including after repeated bid uploads. No working records
were imported by this audit. Public project-only results are in
`outputs/pdf-upload/f26-real-file-verification.json`; the report contains no student
identities. The real-file save check, 25 JavaScript tests, 5 PDF reader tests, and the
Node 22 build passed with live scoring disabled. A legacy CSV's separate `Last Name`
column is also now recognized, in addition to the older unnamed last-name column.
