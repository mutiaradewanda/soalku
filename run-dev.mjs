import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { loadEnvFile } from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const backend = join(root, "backend");
const frontend = join(root, "frontend");
const jar = join(backend, "web-api", "target", "web-api-0.0.1-SNAPSHOT.jar");
const vite = join(frontend, "node_modules", "vite", "bin", "vite.js");
const processes = [];
const controller = new AbortController();

function start(command, args, options) {
  const child = spawn(command, args, { ...options, stdio: "inherit" });
  const done = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
  processes.push(child);
  return done;
}

function stop() {
  controller.abort();
  for (const child of processes) {
    if (child.exitCode === null && !child.killed) child.kill();
  }
}

function isListening(host, port) {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    socket.setTimeout(1000);
    const finish = (available) => {
      socket.destroy();
      resolve(available);
    };
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.once("timeout", () => finish(false));
  });
}

async function startLocalDatabase() {
  if (!process.env.DB_URL?.startsWith("jdbc:postgresql://")) return;
  const database = new URL(process.env.DB_URL.slice("jdbc:".length));
  const host = database.hostname.replace(/^\[|\]$/g, "");
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) return;

  const port = Number(database.port || 5432);
  if (await isListening(host, port)) return;

  const result = spawnSync("docker", ["start", "soalku-postgres"], { stdio: "ignore", timeout: 5000 });
  if (result.status !== 0) {
    throw new Error("PostgreSQL lokal belum berjalan. Nyalakan server PostgreSQL atau buat container soalku-postgres sesuai README.");
  }
  for (let i = 0; i < 20; i++) {
    if (await isListening(host, port)) return;
    await delay(500, undefined, { signal: controller.signal });
  }
  throw new Error(`PostgreSQL belum siap di ${host}:${port}.`);
}

async function waitForBackend(url) {
  for (let i = 0; i < 45; i++) {
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(1000)]);
      const response = await fetch(url + "/actuator/health", { signal });
      if (response.ok && (await response.json()).status === "UP") return;
    } catch {
      // The process is still starting or health has not responded yet.
    }
    await delay(1000, undefined, { signal: controller.signal });
  }
  throw new Error("Backend belum sehat. Periksa log Spring Boot dan konfigurasi database.");
}

process.once("SIGINT", stop);
process.once("SIGTERM", stop);

try {
  const envFile = join(backend, ".env");
  if (existsSync(envFile)) loadEnvFile(envFile);
  if (!process.env.DB_URL) throw new Error("Isi DB_URL di backend/.env. Gunakan backend/.env.example sebagai template.");
  if (!existsSync(jar)) throw new Error("Bangun backend terlebih dahulu dengan mvn package dari folder backend.");
  if (!existsSync(vite)) throw new Error("Jalankan npm ci dari folder frontend.");
  await startLocalDatabase();
  controller.signal.throwIfAborted();

  const port = Number(process.env.PORT || 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT harus berupa angka antara 1 dan 65535.");

  const api = `http://127.0.0.1:${port}`;
  if (await isListening("127.0.0.1", port)) throw new Error(`Port backend ${port} sudah digunakan.`);
  const java = process.env.JAVA_HOME
    ? join(process.env.JAVA_HOME, "bin", process.platform === "win32" ? "java.exe" : "java")
    : "java";
  console.log(`SoalKu API: ${api}`);
  const apiDone = start(java, ["-jar", jar], { cwd: backend });
  await Promise.race([
    waitForBackend(api),
    apiDone.then(() => { throw new Error("Backend berhenti sebelum siap."); }),
  ]);

  controller.signal.throwIfAborted();
  const webDone = start(process.execPath, [vite, ...process.argv.slice(2)], {
    cwd: frontend,
    env: { ...process.env, SOALKU_DEV_API_URL: api },
  });
  process.exitCode = await Promise.race([webDone, apiDone]);
} catch (error) {
  if (!controller.signal.aborted) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
} finally {
  stop();
}
