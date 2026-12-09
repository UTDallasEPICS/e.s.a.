# Local TF-IDF skills baseline

No API keys, network calls, paid services, or additional Python packages are needed.
Run from the repository root:

```sh
python3 scripts/skills-baseline/tfidf.py scripts/skills-baseline/example.json --output data/skills-baseline/example-scores.csv
python3 -m unittest discover -s scripts/skills-baseline -p 'test_*.py'
```

For real inputs, copy the example structure into `data/skills-baseline/input.json`
and replace the input path in the command. `data/` is ignored by Git. Keep real
student data and generated results there; use opaque IDs and skills only.
The original benchmark below uses manually reviewed project skills strings.
For matching directly against the existing database `Project.description`, use
the description scorer below; it requires no project skills field. Keep these
two evaluation protocols separate when comparing results.

The input has `students` and `projects` arrays. Each record has a unique string
`id` and `skills` as a string or string array. Missing skills become empty text.
The output has one row per student-project pair, a cosine score, shared terms,
and a missing-skills flag. Empty inputs score zero, but are flagged separately
from observed skills with no overlap. Scores are similarities, not probabilities.

The scorer lowercases and tokenizes technical terms, uses raw term frequency,
smoothed IDF `log((1 + document_count) / (1 + document_frequency)) + 1`, and
L2-normalized vectors. IDF is fitted jointly on all supplied student and project
documents. Freeze that corpus for reproducible comparisons; changing it can
change scores. C, C++, and C# remain distinct. Synonyms such as JS/JavaScript
are not expanded. Multiword skills are split into words, so shared generic
words can inflate similarity. Repeated terms also influence the score.

This is a scoring baseline, not yet an accuracy benchmark or a solver change.
Next, have reviewers rate a fixed sample of pairs from 0–3 without seeing the
model scores. Reserve separate students for tuning and evaluation, then compare
rankings and inspect false matches and missing-data cases. Do not interpret
TF-IDF as evidence of proficiency or use it to override project preferences.

## Shared benchmark harness

Run every currently supported method (no network calls or model downloads):

```sh
python3 scripts/skills-baseline/benchmark.py scripts/skills-baseline/example.json --output-dir data/skills-baseline/benchmark --methods tfidf coverage jaccard char-tfidf minilm mpnet bge e5 qwen gemini jev
```

Outputs:
- `scores.csv`: comparable pair IDs and scores for methods that ran.
- `report.json`: per-method status, wall time, and human-label ranking agreement.
- `requests.json`: skill-only inputs, rubric, and fingerprints for future API work.

The included labels are synthetic sanity checks, not evidence of real-world
accuracy. Optional input `labels` contain `student_id`, `project_id`, and a
human `rating` from 0 to 3. Ranking agreement compares differently rated students
for the same project; predicted ties count as half a win. Missing inputs are
excluded. Use a held-out evaluation file once tuning starts. Raw scores across
models are not calibrated or directly comparable. No labels means no quality
metric. Coverage and Jaccard split string skills on commas, semicolons, or
newlines; prefer arrays to preserve multiword skills. Aliases are explicit in
`benchmark.py`; they do not equate C, C++, and C#.

### Optional local models

Install `requirements-local.txt` in a separate virtual environment if desired.
Download model snapshots separately, then provide `--model-paths paths.json`,
where the JSON maps aliases (`minilm`, `mpnet`, `bge`, `e5`, `qwen`) to local
snapshot directories. The harness forces offline CPU inference and disables
remote model code. It never installs packages or fetches weights. Record the
snapshot revision alongside your paths for reproducibility. Timings include
model loading and encoding, not just cosine calculations. Hardware, peak RAM,
and warm-run timing still need separate deployment measurements.

The embedding protocol uses whole skill strings, normalized embeddings and dot
products. E5 gets `query: ` on both sides for symmetric similarity. Other models
use their default encoding without retrieval instructions. This is a fixed
initial protocol, not tuned retrieval performance. Per-requirement embedding
coverage and generative local models are not implemented yet.

### API preparation without keys

There is **no live API mode**. Gemini and Jev only replay real saved responses.
With `--replay responses.json`, supply an array of entries:

```json
[{"method":"jev","student_id":"s1","project_id":"p1",
  "fingerprint":"copy from requests.json","score":2.3,
  "model":"exact-provider-model-version","source":"live"}]
```

Scores must use the shared 0–3 rubric. Each requested pair must have a matching
fingerprint; changed inputs or rubric invalidate replay. Keep provider raw
responses, token usage, probability distributions and confidence alongside
these records for later audits; this initial runner only evaluates the score.
Replay timing measures file processing, not provider latency. Mock predictions
are deliberately rejected as accuracy evidence. This prepares the common data
contract; provider-specific live clients, retries, cost accounting, and
confidence calibration remain future work.

## OpenRouter Haiku adapter

`openrouter_client.py` prepares a dry-run plan by default. It does not read `.env`
without `--live`. Run this offline check:

```sh
python3 scripts/skills-baseline/openrouter_client.py scripts/skills-baseline/example.json --output data/skills-baseline/openrouter-plan.json
```

A future explicitly authorized live run uses `--live`, reading
`OPENROUTER_API_KEY` from the process environment or the specified `--env-file`
(default `.env` in the current working directory). Simple single-line quoted or
unquoted dotenv values are supported; shell expansion is not. Never commit keys.
The model is fixed to `anthropic/claude-haiku-5.5`. Requests use structured score
JSON, reasoning effort `none`, no tools, no provider fallbacks, and providers
that deny data collection. Unsupported routing/parameters cause failure rather
than silently weakening the request.

The default cap is five uncached pairs, with 64 maximum output tokens each and
an 8,000-byte request-size limit. These are workload limits, **not a guaranteed
dollar spending cap**. No tokenizer-based cost guarantee is implemented. Use an
owner-approved dedicated OpenRouter key credit limit for financial protection.
There are no automatic retries. A timeout can already have incurred a charge;
inspect the provider activity before manually trying again. Do not run concurrent
processes against the same cache. Responses (including malformed responses) are
cached using the complete request and adapter version; never cache credentials.
A cache validation failure stops the run. Input data may appear in model output,
so keep cache and results under ignored `data/`.

A successful live run's output is a replay array. Compare it using
`benchmark.py ... --methods tfidf coverage jaccard char-tfidf haiku --replay PATH`.
Missing-skill pairs are skipped by the client; omit them from the replay input
corpus too. Raw responses and usage are saved in cache; replay timing is not API
latency. Offline tests inject fake transports and do not establish real provider
compatibility, model accuracy, or actual cost. No live call has been verified.

## Jev through OpenRouter

`jev_client.py` uses the same local `OPENROUTER_API_KEY`, with the pinned
`typesafe/jev-1.14` model and OpenRouter's `/api/alpha/decisions` endpoint.
It sends one typed Score question using the shared rubric. Test the plan offline:

```sh
python3 scripts/skills-baseline/jev_client.py scripts/skills-baseline/example.json --output data/skills-baseline/jev-plan.json
```

Dry-run is the default and never reads credentials. `--live` explicitly enables
requests; `--env-file`, `--max-requests` (default five), and `--cache-dir` are
supported. Jev uses a separate cache. It has typed output rather than generated
text, so the Haiku output-token setting is not sent. Inputs are capped at 8,000
request bytes. The adapter validates all four probabilities, their sum, score
consistency, and finite confidence; raw answers, usage, confidence, and
probabilities are retained. Confidence is separate from skill-fit score.

Replay live output with `benchmark.py ... --methods jev --replay PATH` (use a
corpus without missing-skills pairs, as described above). Current ranking metrics
use scores only; calibration analysis is not yet implemented. Like the Haiku
adapter, this has no retries or guaranteed dollar cap. Unlike the chat endpoint,
this request does not set provider-routing privacy options; confirm the Jev
provider/account data policy before submitting student information. Tests use
fabricated HTTP responses only. Live endpoint compatibility and actual billing
have not been verified. API contract source:
https://openrouter.ai/docs/guides/community/jev

## Demo comparison report

`demo.py INPUT --output-dir DIRECTORY` builds an offline, self-contained HTML
report plus JSON metrics using all four lexical methods and Haiku/Jev replay.
Open `DIRECTORY/report.html` in a browser. Rankings are initially collapsed so
you can rate up to 60 deterministically sampled pairs before looking at scores.
The page has no external scripts or network requests. Human ratings must be
exported before closing; they are not saved automatically. Rebuild with
`--labels human-labels.json` to evaluate rankings against those ratings.

For API results, concatenate the two client output arrays into one JSON array,
then supply `--replay combined.json`. Both methods must cover every input pair;
use a corpus with nonempty skills. Run the clients separately only after an
owner-approved budget and permission to send the data have been established.
A small pilot is preferable to the full 2,188-pair-per-provider corpus.

Report selection uses human pairwise ranking agreement (predicted ties receive
half credit). An overall provisional leader requires all six methods, at least
10 labeled pairs and 20 non-tied human comparisons per method, and a unique
highest agreement. These are demo guardrails, not a statistical significance
test. Same-sample ratings support an exploratory leader only. Hold out students
and use multiple independent reviewers before claiming a production winner.
Raw similarities are not calibrated rubric probabilities. Timings mix cold
local runtime and replay processing; they must not be used as API latency or
cost comparisons. API usage/cost remains in client caches and replay records.
Synthetic requirements cannot establish suitability for real project placement.

### Gemini 2.5 Flash-Lite

The shared chat adapter supports `--method gemini` (default remains `haiku`).
It selects `google/gemini-2.5-flash-lite`, disables thinking, and uses the same
rubric, JSON schema, limits, and credential handling. Complete request hashes
keep Gemini cache entries distinct from Haiku even with a shared cache folder.

```sh
python3 scripts/skills-baseline/openrouter_client.py data/skills-baseline/demo-ready/pilot/input.json --method gemini --max-requests 32 --output data/skills-baseline/demo-ready/pilot/gemini-plan.json
```

This is a dry run. Adding `--live` makes paid requests and writes a replay array;
choose a separate output such as `gemini.json` then. Combine Gemini, Haiku, and
Jev replay arrays before rebuilding the demo. The report now includes seven
methods and requires all seven for an overall provisional leader. Gemini live
compatibility has not been verified; tests only exercise fake HTTP responses.


## Student skills against project descriptions

`description_scoring.py` adapts the existing JEV transport and response validation
to compare `students[].skills` directly with `projects[].description`. Project
skills are ignored. No schema migration or separate project skills field is needed.
Example input is in `description-example.json`.

```sh
python3 scripts/skills-baseline/description_scoring.py scripts/skills-baseline/description-example.json --output data/skills-baseline/description-scores.json
```

By default this reads any valid description-specific cached JEV responses and
otherwise computes TF-IDF cosine similarity without credentials or network calls.
`--live` enables JEV requests using `OPENROUTER_API_KEY` from the environment or
`--env-file`. `--max-requests` limits new requests (default five; zero is allowed).
Missing credentials, exhausted request budget, oversized requests, request failures,
invalid responses, and unreadable/invalid cache entries select TF-IDF per pair.
Failures are cached to prevent automatic paid retries; inspect provider activity
before deliberately removing a failure entry. Use a separate cache directory per
concurrent run. The same API compatibility and billing limitations as the existing
JEV adapter apply; this path has only been verified offline with fake responses.

The JEV question evaluates stated skills against technical work explicitly present
in the description, ignores organization background, and treats input text as data.
The rubric and complete request are versioned and hashed for cache invalidation.
TF-IDF fits one corpus containing all student skill lists and project descriptions
for the run, including pairs where JEV succeeds. Full descriptions can dilute lexical
similarity, and synonyms are not expanded. Review real examples before using these
scores for placement.

Output contains `records` with a `method` (`jev`, `tfidf`, or `unscored`), a 0–1
`score`, fingerprint, and fallback reason when applicable. JEV scores are divided
by three and retain raw rubric score, confidence, probabilities, model, and usage.
Equal numeric ranges do not imply calibration between JEV and cosine similarity.
Empty or absent descriptions/skills produce `score: null` with `missing_input: true`,
not a poor-fit score. A nonempty but vague description is still scored; neither method
can recover requirements that the description does not state.

This Python entry point remains separate from the old skills-only benchmark/replay
format. The website now implements the same description-based approach through
`server/services/skillFitService.ts` and the existing solver. See
[`docs/design/description-scoring.md`](../../docs/design/description-scoring.md)
for the staff input and website scoring workflow. Unlike this per-pair baseline,
the website falls back for the entire project competition if any model call fails.
