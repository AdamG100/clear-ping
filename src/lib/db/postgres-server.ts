import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Client } from 'pg';
import type { Connection } from './connection';

/**
 * The PostgreSQL ClearPing comes with: made, started, watched and stopped here.
 *
 * It runs as a child of the dashboard, keeps its files in a folder beside
 * where the SQLite database was (`/data/postgres` in the image), and answers
 * only to this machine: on a Unix socket in a folder nobody else can open or,
 * on Windows, on the loopback address. Either way it asks for a password,
 * which is made with the database and kept among its files.
 *
 * One that is already running on the same files is used as it is. That is how
 * a separate prober finds the dashboard's, and how a dashboard that was killed
 * finds the one it left behind.
 */

const run = promisify(execFile);
const WINDOWS = process.platform === 'win32';
const USER = 'clearping';
const PASSWORD_FILE = 'clearping.password';
const PID_FILE = 'postmaster.pid';

interface Running {
  dir: string;
  connection: Connection;
  /** The process, when this one started it. */
  child?: ChildProcess;
}

interface State {
  running: Running | null;
  starting: Promise<Running> | null;
  stopping: boolean;
  /** Use a server that is running, and never start or stop one: a separate prober. */
  guest: boolean;
}

/** On globalThis: Next.js bundles route handlers apart, and they share one server. */
const KEY = Symbol.for('clearping.postgres');
function state(): State {
  const store = globalThis as typeof globalThis & { [KEY]?: State };
  return (store[KEY] ??= { running: null, starting: null, stopping: false, guest: false });
}

/** Use the server the dashboard runs, waiting for it if need be: for the separate prober. */
export function joinDashboardPostgres(): void {
  state().guest = true;
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const program = (bin: string, name: string) => path.join(/* turbopackIgnore: true */ bin, WINDOWS ? `${name}.exe` : name);

// ─── Finding the programs ───────────────────────────────────────────────────

/** The major version a folder's files were made by, or null for a folder with no database in it. */
function versionOf(dir: string): string | null {
  try {
    return fs.readFileSync(path.join(/* turbopackIgnore: true */ dir, 'PG_VERSION'), 'utf8').trim();
  } catch {
    return null;
  }
}

/**
 * The folder PostgreSQL's programs are in: CLEARPING_POSTGRES_BIN, where
 * Debian puts them, or the PATH. Of several versions, the one the files were
 * made by, since no other can read them; for a new database, the newest.
 */
function findPrograms(dir: string): string {
  const has = (bin: string) => ['postgres', 'initdb'].every(name => fs.existsSync(program(bin, name)));
  const given = process.env.CLEARPING_POSTGRES_BIN?.trim();
  if (given) {
    if (has(given)) return given;
    throw new Error(`CLEARPING_POSTGRES_BIN is ${given}, which has no PostgreSQL in it.`);
  }

  const debian = '/usr/lib/postgresql';
  const versions = (fs.existsSync(debian) ? fs.readdirSync(debian) : [])
    .filter(version => has(path.posix.join(debian, version, 'bin')))
    .sort((a, b) => Number(b) - Number(a));
  const wanted = versionOf(dir);
  const version = versions.find(each => each === wanted) ?? versions[0];
  if (version) return path.posix.join(debian, version, 'bin');

  const onPath = (process.env.PATH ?? '').split(path.delimiter).find(entry => entry && has(entry));
  if (onPath) return onPath;
  throw new Error('PostgreSQL is not installed here. Install it (its programs need to be on the PATH, or in the folder CLEARPING_POSTGRES_BIN names), or use a server of your own with CLEARPING_BUILTIN_POSTGRES=false. The Docker image has it already.');
}

async function majorVersion(bin: string): Promise<string> {
  const { stdout } = await run(program(bin, 'postgres'), ['--version'], { windowsHide: true });
  return /(\d+)(?:\.|beta|rc|devel|\s|$)/.exec(stdout.replace(/^\D+/, ''))?.[1] ?? '';
}

// ─── Making the database ────────────────────────────────────────────────────

const permissionAdvice = () => {
  const uid = process.getuid?.();
  return uid === undefined
    ? ''
    : ` It runs as uid ${uid}. For a Docker bind mount, on the host in the directory with the Compose file:\n\n  sudo chown -R ${uid}:${uid} ./data\n\nthen choose Try again, or restart ClearPing.`;
};

/**
 * PostgreSQL will not use a folder others can read, and some places a folder
 * can be mounted from do not keep permissions at all: a Windows or macOS
 * folder shared into Docker Desktop, some network drives. Said here, with what
 * to do instead, rather than as whatever it makes of it.
 */
function checkPermissionsHold(dir: string): void {
  if (WINDOWS) return;
  fs.chmodSync(dir, 0o700);
  const mode = fs.statSync(dir).mode & 0o777;
  if ((mode & 0o077) === 0) return;
  throw new Error(
    `PostgreSQL cannot keep its files in ${dir}: the drive it is on does not keep file permissions (it stays at mode ${mode.toString(8)}). ` +
    'This happens with folders shared from Windows or macOS into Docker, and with some network drives. ' +
    'Use a Docker volume instead of the folder, or your own PostgreSQL server with CLEARPING_BUILTIN_POSTGRES=false. Nothing was changed.'
  );
}

/**
 * initdb looks up who it is running as, and gives up if that user has no name:
 * a container started with `user: "1234:1234"`. The image has a small library
 * that answers for one.
 */
function namedUser(scratch: string): Record<string, string> {
  if (WINDOWS) return {};
  try {
    os.userInfo();
    return {};
  } catch {
    const library = ['/usr/lib/x86_64-linux-gnu', '/usr/lib/aarch64-linux-gnu', '/usr/lib']
      .map(folder => `${folder}/libnss_wrapper.so`)
      .find(file => fs.existsSync(file));
    if (!library) return {};
    const passwd = path.join(/* turbopackIgnore: true */ scratch, 'passwd');
    const group = path.join(/* turbopackIgnore: true */ scratch, 'group');
    fs.writeFileSync(passwd, `clearping:x:${process.getuid?.()}:${process.getgid?.()}:ClearPing:/tmp:/bin/false\n`);
    fs.writeFileSync(group, `clearping:x:${process.getgid?.()}:\n`);
    return { LD_PRELOAD: library, NSS_WRAPPER_PASSWD: passwd, NSS_WRAPPER_GROUP: group };
  }
}

/** Make a new, empty database. Made beside its place and moved there whole, so one that was interrupted is never mistaken for one. */
async function make(bin: string, dir: string): Promise<void> {
  const parent = path.dirname(dir);
  const making = `${dir}.new`;
  try {
    fs.mkdirSync(parent, { recursive: true });
    fs.rmSync(making, { recursive: true, force: true });
    fs.mkdirSync(making, { mode: 0o700 });
  } catch (error) {
    throw new Error(`Cannot make the database in ${parent}: ${(error as Error).message}.${permissionAdvice()}`, { cause: error });
  }

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'clearping-initdb-'));
  try {
    checkPermissionsHold(making);
    console.log(`Database: making a new PostgreSQL database in ${dir}`);
    const password = randomBytes(32).toString('base64url');
    const passwordFile = path.join(/* turbopackIgnore: true */ scratch, 'password');
    fs.writeFileSync(passwordFile, password, { mode: 0o600 });
    await run(
      program(bin, 'initdb'),
      ['-D', making, '-U', USER, '--auth=scram-sha-256', `--pwfile=${passwordFile}`, '-E', 'UTF8', '--locale=C', '--data-checksums', '--no-instructions'],
      { env: { ...process.env, ...namedUser(scratch) }, windowsHide: true, maxBuffer: 10 * 1024 * 1024 }
    ).catch(error => {
      const said = String((error as { stderr?: string }).stderr ?? '').trim();
      throw new Error(`PostgreSQL could not make its database in ${dir}: ${said || (error as Error).message}`, { cause: error });
    });
    fs.writeFileSync(path.join(making, PASSWORD_FILE), password, { mode: 0o600 });
    // A folder with nothing in it, as an empty mount would be, gives way.
    if (fs.existsSync(dir)) fs.rmdirSync(dir);
    fs.renameSync(making, dir);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
    fs.rmSync(making, { recursive: true, force: true });
  }
}

// ─── Finding one that is running ────────────────────────────────────────────

/** What a running server writes about itself. */
function readPidFile(dir: string): { pid: number; port: number; socketDir: string; ready: boolean } | null {
  try {
    const lines = fs.readFileSync(path.join(dir, PID_FILE), 'utf8').split(/\r?\n/);
    const pid = Number(lines[0]);
    const port = Number(lines[3]);
    return Number.isInteger(pid) && pid > 0 ? { pid, port, socketDir: lines[4]?.trim() ?? '', ready: lines[7]?.trim() === 'ready' } : null;
  } catch {
    return null;
  }
}

function connectionTo(dir: string): Connection | null {
  const found = readPidFile(dir);
  if (!found || !found.port) return null;
  let password: string;
  try {
    password = fs.readFileSync(path.join(dir, PASSWORD_FILE), 'utf8').trim();
  } catch {
    return null;
  }
  return { host: WINDOWS || !found.socketDir ? '127.0.0.1' : found.socketDir, port: found.port, database: 'postgres', user: USER, password };
}

async function answers(connection: Connection): Promise<boolean> {
  const client = new Client({ ...connection, connectionTimeoutMillis: 3000 });
  client.on('error', () => {});
  try {
    await client.connect();
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

/** Whether a process is a PostgreSQL. Where that cannot be told (Windows), whether there is one of that number at all. */
function isPostgres(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch (error) {
    if ((error as { code?: string }).code !== 'EPERM') return false;
  }
  if (process.platform !== 'linux') return true;
  try {
    return fs.readFileSync(`/proc/${pid}/comm`, 'utf8').startsWith('postgres');
  } catch {
    return false;
  }
}

/**
 * Whether what is at the place a pid file names can only be the server that
 * wrote it. The file outlives a server that was killed, and its socket was in
 * the temporary folder, where anyone on the machine could put something else by
 * that name since. The password is only for a folder that belongs to whoever
 * the database does and that nobody else can open. On Windows, where it is a
 * port, the process has to be there still.
 */
export function placeIsOurs(dir: string, found: { pid: number; socketDir: string }): boolean {
  if (WINDOWS || !found.socketDir) return isPostgres(found.pid);
  try {
    const place = fs.lstatSync(found.socketDir);
    return place.isDirectory() && place.uid === fs.statSync(dir).uid && (place.mode & 0o077) === 0;
  } catch {
    return false;
  }
}

/** A server already running on these files, once it answers. */
async function alreadyRunning(dir: string, patience: number): Promise<Connection | null> {
  const until = Date.now() + patience;
  for (;;) {
    const file = readPidFile(dir);
    if (!file) return null;
    const connection = placeIsOurs(dir, file) ? connectionTo(dir) : null;
    if (connection && (await answers(connection))) return connection;
    if (!isPostgres(file.pid) || Date.now() >= until) return null;
    await wait(250);
  }
}

// ─── Starting and stopping ──────────────────────────────────────────────────

const MB = 1024 * 1024;

/**
 * How the server is set up: for one dashboard with a handful of connections,
 * on anything from a Raspberry Pi to a server.
 *
 * - Memory by what the machine (or the container's limit) has: an eighth of it
 *   to keep readings in, from 64 MB up to 1 GB.
 * - Everything the charts read is found through an index, so a jump to
 *   another part of the file is priced as an SSD does it, and the planner does
 *   not turn to reading whole tables.
 * - No helpers and no compiling for one query: both cost more than they save
 *   on queries this short, and helpers need more shared memory than Docker
 *   gives a container.
 * - As little written to the disk as will do, for an SD card's sake. Readings
 *   go to the log every ten seconds rather than one at a time, and from there
 *   into the tables every half an hour, by when most of a page has filled and
 *   it is written once. Losing power can lose the last half a minute, and
 *   never damages what is there; stopping ClearPing loses nothing.
 */
export function serverSettings(memory: number): Record<string, string> {
  const available = memory / MB;
  const clamp = (value: number, low: number, high: number) => Math.round(Math.min(high, Math.max(low, value)));
  return {
    shared_buffers: `${clamp(available / 8, 64, 1024)}MB`,
    effective_cache_size: `${clamp(available / 2, 192, 32 * 1024)}MB`,
    work_mem: `${clamp(available / 256, 4, 32)}MB`,
    maintenance_work_mem: `${clamp(available / 16, 64, 512)}MB`,
    max_connections: '100',
    random_page_cost: '1.1',
    jit: 'off',
    max_parallel_workers_per_gather: '0',
    max_parallel_maintenance_workers: '0',
    synchronous_commit: 'off',
    wal_level: 'minimal',
    max_wal_senders: '0',
    max_wal_size: '512MB',
    checkpoint_timeout: '30min',
    checkpoint_completion_target: '0.9',
    wal_compression: 'on',
    wal_writer_delay: '10s',
    log_checkpoints: 'off',
    log_min_messages: 'warning',
    logging_collector: 'off',
    log_destination: 'stderr',
    // Which part of the server is speaking, and no time: whatever keeps ClearPing's log adds that.
    log_line_prefix: '%b: ',
  };
}

/** What there is to use: the container's limit where it has one, and not the whole machine's. */
function memoryToUse(): number {
  const limit = process.constrainedMemory?.() ?? 0;
  return limit > 0 && limit < os.totalmem() ? limit : os.totalmem();
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

function launch(bin: string, dir: string, where: { host: string; port: number }): { child: ChildProcess; said: string[] } {
  const settings = {
    ...serverSettings(memoryToUse()),
    port: String(where.port),
    ...(WINDOWS ? { listen_addresses: '127.0.0.1' } : { listen_addresses: '', unix_socket_directories: where.host, unix_socket_permissions: '0700' }),
  };
  const child = spawn(
    program(bin, 'postgres'),
    ['-D', dir, ...Object.entries(settings).flatMap(([name, value]) => ['-c', `${name}=${value}`])],
    // Apart from the terminal, so Ctrl+C reaches ClearPing alone, which then stops it in order.
    { stdio: ['ignore', 'ignore', 'pipe'], detached: !WINDOWS, windowsHide: true }
  );
  const said: string[] = [];
  child.stderr?.setEncoding('utf8').on('data', (text: string) => {
    for (const line of text.split(/\r?\n/).filter(Boolean)) {
      said.push(line);
      if (said.length > 20) said.shift();
      // A query that failed is told to whoever asked it, and what it says as a
      // matter of course each time it starts and stops is of no use to anyone.
      if (!/\b(WARNING|ERROR|FATAL|PANIC):/.test(line) || /^client backend: (ERROR|FATAL):|the database system is (starting up|shutting down)/.test(line)) continue;
      console.warn(`[PostgreSQL] ${line}`);
    }
  });
  return { child, said };
}

/** Start the server and wait until it answers. After a crash or a power cut it puts its files in order first, which takes as long as it takes. */
async function launchAndWait(bin: string, dir: string, where: { host: string; port: number }): Promise<Running> {
  const { child, said } = launch(bin, dir, where);
  let ended: string | null = null;
  child.once('error', error => { ended = error.message; });
  child.once('exit', code => { ended = said.join('\n') || `it ended with code ${code}`; });

  const started = Date.now();
  let mentioned = false;
  for (;;) {
    if (ended !== null) throw new Error(`PostgreSQL could not start: ${ended}`);
    const file = readPidFile(dir);
    if (file && file.pid === child.pid && file.ready) {
      const connection = connectionTo(dir);
      if (connection && (await answers(connection))) return { dir, connection, child };
    }
    if (!mentioned && Date.now() - started > 10_000) {
      mentioned = true;
      console.log('Database: PostgreSQL is still starting; after an unclean stop it puts its files in order first');
    }
    await wait(50);
  }
}

/** Start it again if it ends without being asked to. Queries fail meanwhile, and work again once it is back. */
function keepRunning(bin: string, running: Running, where: { host: string; port: number }): void {
  running.child?.once('exit', code => {
    const current = state();
    if (current.stopping || current.running !== running) return;
    console.error(`Database: PostgreSQL ended unexpectedly (code ${code}); starting it again`);
    void (async () => {
      for (let pause = 1000; !current.stopping; pause = Math.min(pause * 2, 30_000)) {
        await wait(pause);
        try {
          const back = await launchAndWait(bin, running.dir, where);
          current.running = back;
          keepRunning(bin, back, where);
          console.log('Database: PostgreSQL is back');
          return;
        } catch (error) {
          console.error('Database: PostgreSQL did not start again:', (error as Error).message);
        }
      }
    })();
  });
}

async function start(dir: string): Promise<Running> {
  const current = state();
  if (current.guest) {
    // The dashboard may be starting at the same moment, or bringing over a long history.
    for (const until = Date.now() + 120_000; ; await wait(1000)) {
      const connection = await alreadyRunning(dir, 5000);
      if (connection) return { dir, connection };
      if (Date.now() >= until) throw new Error(`No PostgreSQL is running on ${dir}. The dashboard runs it: start that first, with the same CLEARPING_DB_PATH.`);
    }
  }

  const bin = findPrograms(dir);
  const madeBy = versionOf(dir);
  if (madeBy === null) {
    if (fs.existsSync(dir) && fs.readdirSync(dir).length > 0) {
      throw new Error(`${dir} has files in it that are not a PostgreSQL database. ClearPing keeps its database there: move them somewhere else, then start it again.`);
    }
    await make(bin, dir);
  } else {
    const installed = await majorVersion(bin);
    if (installed !== madeBy) {
      throw new Error(`The database in ${dir} was made by PostgreSQL ${madeBy}, and this has PostgreSQL ${installed}, which cannot read it. Go back to the version of ClearPing you had. Nothing was changed.`);
    }
    checkPermissionsHold(dir);
    const connection = await alreadyRunning(dir, 60_000);
    if (connection) {
      console.log('Database: using the PostgreSQL already running');
      return { dir, connection };
    }
    // Left by a container that was killed. The number in it can by now belong
    // to some other program, and PostgreSQL would then refuse to start.
    const left = readPidFile(dir);
    if (left && process.platform === 'linux' && !isPostgres(left.pid)) fs.rmSync(path.join(dir, PID_FILE), { force: true });
  }

  // A socket's path can be about a hundred characters at most, so it is not kept beside the files.
  const where = WINDOWS
    ? { host: '127.0.0.1', port: await freePort() }
    : { host: fs.mkdtempSync(path.join(os.tmpdir(), 'clearping-pg-')), port: 5432 };
  const running = await launchAndWait(bin, dir, where);
  keepRunning(bin, running, where);
  process.once('exit', leaveInOrder);
  return running;
}

/** The last thing done as this process ends without having stopped it: ask it to stop, which it does by itself. */
function leaveInOrder(): void {
  const child = state().running?.child;
  if (!WINDOWS && child && child.exitCode === null && child.signalCode === null) child.kill('SIGINT');
}

/** The built-in server, started if it is not running. Returns how to connect to it. */
export async function builtInPostgres(dir: string): Promise<Connection> {
  const current = state();
  if (current.running?.dir === dir) return current.running.connection;
  if (!current.starting) {
    current.stopping = false;
    current.starting = start(dir)
      .then(running => (current.running = running))
      .finally(() => { current.starting = null; });
  }
  return (await current.starting).connection;
}

/** Stop the built-in server, in order, if this process started it. */
export async function stopBuiltInPostgres(): Promise<void> {
  const current = state();
  const running = current.running;
  current.stopping = true;
  current.running = null;
  process.off('exit', leaveInOrder);
  if (!running?.child || running.child.exitCode !== null || running.child.signalCode !== null) return;

  const ended = new Promise<void>(resolve => running.child!.once('exit', () => resolve()));
  if (WINDOWS) {
    // Windows has no signal that asks a program to finish what it is doing.
    await run(program(findPrograms(running.dir), 'pg_ctl'), ['stop', '-D', running.dir, '-m', 'fast', '-w'], { windowsHide: true });
  } else {
    running.child.kill('SIGINT');
  }
  await ended;
  if (!WINDOWS && running.connection.host) fs.rmSync(running.connection.host, { recursive: true, force: true });
}
