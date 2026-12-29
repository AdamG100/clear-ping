# syntax=docker/dockerfile:1

# ClearPing: the web app, the probe scheduler, PostgreSQL and Apprise in one
# container.
#
# Build from the repository root, which is the build context:
#
#   docker build -f docker/Dockerfile -t clearping .
#   docker run -d -p 3000:3000 -v clearping-data:/data clearping
#
# It builds for x64 and for 64-bit ARM, and for whichever of the two the
# machine is unless told otherwise:
#
#   docker build --platform linux/arm64 -f docker/Dockerfile -t clearping .
#
# Nothing below names an architecture: the base image, the Debian packages and
# the sqlite3 binary all come in both. 32-bit ARM is the exception, because
# Next.js has no compiler for it.
#
# Debian rather than Alpine on purpose. Probing shells out to `ping` and
# `traceroute` and reads what they print; the parsers are tested against the
# iputils and traceroute builds Debian ships, not BusyBox's.
#
# Debian 13 (trixie) rather than 12, because of sqlite3: its prebuilt binary
# is linked against glibc 2.38, and Debian 12 stops at 2.36. The build and
# runtime stages must stay on the same release for the same reason.
#
# The base image is pinned by digest, so a tag that is moved or replaced cannot
# change what is built. Dependabot proposes the new digest as a pull request;
# the tag in the FROM line says which Node and Debian it is.

# ── Dependencies ─────────────────────────────────────────────────────────────
FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS deps
WORKDIR /app

# sqlite3 is what the data of an install from before PostgreSQL is read with.
# It downloads a prebuilt binary and only compiles when there is none for
# the platform. The toolchain is here for that case and stays in this stage.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# The binary has to load on this image's C library. Checked here, where the
# reason is obvious, rather than surfacing as a stack trace at the end of the
# build; and if the prebuilt one does not fit, it is compiled instead.
RUN node -e "require('sqlite3')" \
 || ( echo "The prebuilt sqlite3 binary does not load on this image; compiling it instead" \
   && npm rebuild sqlite3 --build-from-source \
   && node -e "require('sqlite3')" )

# ── Build ────────────────────────────────────────────────────────────────────
FROM deps AS build

COPY . .

# An image must never be built with somebody's database in it. The ignore file
# beside this Dockerfile keeps them out of the build context, but only BuildKit
# reads that file, so this checks what actually arrived and refuses to go on.
RUN found="$(find . -path ./node_modules -prune -o -type f \
      \( -name '*.db' -o -name '*.db-wal' -o -name '*.db-shm' -o -name '*.db.*' -o -name PG_VERSION \) -print)" \
 && if [ -n "$found" ]; then \
      echo "Refusing to build: database files in the build context:" >&2; \
      echo "$found" >&2; \
      exit 1; \
    fi

# The patch notes the dashboard shows (src/lib/release-notes.ts). CI writes
# them from the commit messages before building; a build without them has
# none to show, and an empty list says so.
RUN test -f release-notes.json || echo '[]' > release-notes.json

# Standalone output: a self-contained server with only the modules it uses,
# instead of the whole of node_modules. See next.config.ts.
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_OUTPUT=standalone
RUN npm run build

# The same check on what the runtime stage is about to copy. The build once
# traced ./data into the standalone output by itself (see the turbopackIgnore
# note in src/lib/db/sqlite/path.ts), so the context being clean is not enough.
RUN found="$(find .next/standalone .next/static public -path '*/node_modules' -prune -o -type f \
      \( -name '*.db' -o -name '*.db-wal' -o -name '*.db-shm' -o -name '*.db.*' -o -name PG_VERSION \) -print)" \
 && if [ -n "$found" ]; then \
      echo "Refusing to build: database files in the build output:" >&2; \
      echo "$found" >&2; \
      exit 1; \
    fi

# ── Runtime ──────────────────────────────────────────────────────────────────
FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS runtime

# The programs the probes run, and Python for Apprise. Nothing else is needed
# at run time.
RUN apt-get update \
 && apt-get install -y --no-install-recommends iputils-ping iputils-arping traceroute python3 python3-venv \
 && rm -rf /var/lib/apt/lists/*

# PostgreSQL, which everything is kept in, and which the dashboard starts and
# stops itself (src/lib/db/postgres-server.ts). Debian's package would make a
# database of its own on installing, which is turned off first. Its major
# version stays the same for as long as the base image's Debian does: another
# one cannot read the files this one makes. libnss-wrapper is for a container
# run as a user the image does not know, whom PostgreSQL would refuse.
RUN mkdir -p /etc/postgresql-common \
 && echo 'create_main_cluster = false' > /etc/postgresql-common/createcluster.conf \
 && apt-get update \
 && apt-get install -y --no-install-recommends postgresql-17 libnss-wrapper \
 && rm -rf /var/lib/apt/lists/* /usr/lib/postgresql/17/lib/bitcode \
 && /usr/lib/postgresql/17/bin/postgres --version

# Apprise, which alerts are sent with (https://github.com/caronc/apprise), in an
# environment of its own: Debian does not let pip install into the system's
# Python, and its own apprise package is a release behind. The list is
# docker/apprise-requirements.txt: Apprise with `all-plugins`, which brings the
# packages that some of its services need on top of the rest (MQTT, XMPP,
# Growl, SMPP, web push and the like), and everything those pull in, each at
# one version and checked against a hash, so that what is installed is what
# was reviewed. All of them come as wheels for both architectures except PGPy,
# which is published as source only and is built here (pure Python).
COPY docker/apprise-requirements.txt /tmp/apprise-requirements.txt
RUN python3 -m venv /opt/apprise \
 && /opt/apprise/bin/pip install --no-cache-dir --require-hashes --only-binary=:all: --no-binary=pgpy -r /tmp/apprise-requirements.txt \
 && rm /tmp/apprise-requirements.txt \
 && ln -s /opt/apprise/bin/apprise /usr/local/bin/apprise \
 && apprise --version

# HOSTNAME is what the server binds to. Docker sets it to the container's id,
# which would leave the app listening where the published port cannot reach.
#
# NEXT_MANUAL_SIG_HANDLE leaves stopping to ClearPing, which stops PostgreSQL
# in order before it goes (src/lib/shutdown.ts).
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_MANUAL_SIG_HANDLE=true \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    CLEARPING_DB_PATH=/data/clearping.db

WORKDIR /app

COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/release-notes.json ./release-notes.json
# PostgreSQL's own programs on the database in the container: backups (docs/database.md).
COPY --chmod=755 docker/clearping-db /usr/local/bin/clearping-db

# The database lives outside the image, so replacing the container keeps the
# measurement history. The directory is created empty here, so a fresh volume
# is writable by `node` and every new install starts with no targets.
RUN mkdir -p /data && chown node:node /data
VOLUME /data

# Which build this is, shown on the dashboard and compared with the newest
# published image to say whether there is an update (src/lib/version.ts). CI
# passes all four; a build without them says it is a development build. Last,
# because they change with every build and anything after them would rebuild.
ARG CLEARPING_VERSION=""
ARG CLEARPING_COMMIT=""
ARG CLEARPING_BUILT_AT=""
ARG CLEARPING_IMAGE=""
ENV CLEARPING_VERSION=${CLEARPING_VERSION} \
    CLEARPING_COMMIT=${CLEARPING_COMMIT} \
    CLEARPING_BUILT_AT=${CLEARPING_BUILT_AT} \
    CLEARPING_IMAGE=${CLEARPING_IMAGE}

USER node
EXPOSE 3000

# Asked with bash rather than node: starting a whole Node every half a minute
# only to ask this is a spike of its own on a small machine.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD bash -c 'exec 3<>/dev/tcp/127.0.0.1/${PORT:-3000} && printf "GET /api/health HTTP/1.0\r\nHost: localhost\r\n\r\n" >&3 && read -r -t 4 status <&3 && [[ $status == *" 200 "* ]]'

CMD ["node", "server.js"]
