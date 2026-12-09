# Build container
# Node 22 on purpose: package.json's engines say 22.x, and newer Node (26 is now "lts") breaks the
# better-sqlite3 database driver. Debian (glibc), not Alpine, so better-sqlite3 and OR-Tools both
# install from ready-made binaries.
FROM node:22-bookworm-slim AS builder

# Use Workdir because things like tailwind will scan the entire current dir and can cause issues if it scans root
WORKDIR /app

COPY package.json ./
COPY pnpm-lock.yaml ./
COPY pnpm-workspace.yaml ./

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN npm i -g pnpm

RUN pnpm i --frozen-lockfile

COPY . ./
RUN pnpm prisma generate
RUN pnpm run build


# Deployment container
FROM node:22-bookworm-slim AS deployment
WORKDIR /app

# Team generation runs the CP-SAT solver in Python (server/services/CPSAT/ortools.ts).
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-venv \
  && rm -rf /var/lib/apt/lists/* \
  && python3 -m venv /opt/solver \
  && /opt/solver/bin/pip install --no-cache-dir ortools
ENV PATH="/opt/solver/bin:$PATH"

COPY --from=builder /app/.output ./
# ortools.ts looks for the solver at <working dir>/server/services/CPSAT/team_generator.py.
COPY --from=builder /app/server/services/CPSAT/team_generator.py /app/server/services/CPSAT/skill_match.py ./server/services/CPSAT/

# The Database pages' records file holds real student data and is never baked into the image
# (.dockerignore). Mount it and point ESA_RECORDS_FILE at it, e.g.
#   -v /secure/verified-data.json:/data/verified-data.json -e ESA_RECORDS_FILE=/data/verified-data.json
# Edits made on those pages are saved to ESA_RECORD_EDITS_FILE (default local-data/record-edits.json);
# put that on a volume too so they survive a new container.
EXPOSE 3000
CMD ["node", "./server/index.mjs"]
