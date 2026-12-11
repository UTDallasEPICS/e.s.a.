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
# pnpm i ran `nuxt prepare` before the source was copied; regenerate .nuxt or type imports
# like `~/composables/useConfirm` fail to resolve during the build.
RUN pnpm nuxt prepare
RUN pnpm prisma generate
RUN pnpm run build


# Deployment container
FROM node:22-bookworm-slim AS deployment
WORKDIR /app

# Team generation runs the CP-SAT solver in Python (server/services/CPSAT/ortools.ts), and project
# PDF import runs server/services/project-pdf/extract.py in its own venv.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-venv \
  && rm -rf /var/lib/apt/lists/* \
  && python3 -m venv /opt/solver \
  && /opt/solver/bin/pip install --no-cache-dir ortools \
  && python3 -m venv /opt/project-pdf
COPY server/services/project-pdf/requirements.txt /tmp/project-pdf-requirements.txt
RUN /opt/project-pdf/bin/pip install --no-cache-dir -r /tmp/project-pdf-requirements.txt
ENV PATH="/opt/solver/bin:$PATH"
ENV PROJECT_PDF_PYTHON=/opt/project-pdf/bin/python

# Prisma CLI + migrations so the container brings its database up to date on every start
# (fresh or existing). Versions match pnpm-lock.yaml.
RUN npm i --no-save --no-audit --no-fund prisma@7.3.0 dotenv@17.2.4
COPY prisma.config.ts ./
COPY prisma/schema.prisma ./prisma/schema.prisma
COPY prisma/migrations ./prisma/migrations

COPY --from=builder /app/.output ./
# ortools.ts looks for the solver at <working dir>/server/services/CPSAT/team_generator.py.
COPY --from=builder /app/server/services/CPSAT/team_generator.py /app/server/services/CPSAT/skill_match.py ./server/services/CPSAT/

# Real student data is never baked into the image (.dockerignore). The Database page reads the
# database (DATABASE_URL). Its Recovery list is saved to ESA_RECOVERY_FILE (default
# local-data/recovery.json); put that on a volume so it survives a new container.
EXPOSE 3000
CMD ["sh", "-c", "npx prisma migrate deploy && exec node ./server/index.mjs"]
