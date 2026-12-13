import { spawn } from 'child_process';
import fs from 'fs';
import http from 'http';
import path from 'path';

// Load local .env if present (without overriding existing process.env)
const localEnvPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(localEnvPath)) {
  for (const line of fs.readFileSync(localEnvPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

const PORT = String(process.env.PORT || '7860');
const HOST = '0.0.0.0';
const HEALTH_URL = `http://127.0.0.1:${PORT}/health`;

let shuttingDown = false;
let botProc = null;

console.log(`[RenderLauncher] Starting Vite scanner server on ${HOST}:${PORT}...`);

const viteProc = spawn(
  process.execPath,
  ['./node_modules/vite/bin/vite.js', '--host', HOST, '--port', PORT],
  {
    stdio: 'inherit',
    env: { ...process.env, PORT }
  }
);

function checkHealth() {
  return new Promise((resolve) => {
    const req = http.get(HEALTH_URL, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(2000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForServer(maxAttempts = 40) {
  for (let i = 0; i < maxAttempts; i++) {
    if (shuttingDown) return false;
    if (await checkHealth()) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

function startBotLoop() {
  if (shuttingDown) return;
  if (process.env.DISABLE_TELEGRAM_BOT === 'true') {
    console.log('[RenderLauncher] Telegram bot loop disabled via DISABLE_TELEGRAM_BOT=true');
    return;
  }
  if (!process.env.TELEGRAM_BOT_TOKEN) {
    console.log('[RenderLauncher] TELEGRAM_BOT_TOKEN not set — running web scanner without Telegram bot loop.');
    return;
  }

  console.log(`[RenderLauncher] Starting headless Telegram bot loop against http://127.0.0.1:${PORT}...`);
  botProc = spawn(process.execPath, ['scripts/telegram-bot-loop.mjs'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      SCANNER_API_BASE: `http://127.0.0.1:${PORT}`
    }
  });

  botProc.on('exit', (code, signal) => {
    botProc = null;
    if (shuttingDown) return;
    console.error(`[RenderLauncher] Telegram bot exited (code=${code}, signal=${signal}). Restarting in 10s...`);
    setTimeout(startBotLoop, 10000);
  });
}

(async () => {
  const ready = await waitForServer();
  if (!ready) {
    console.error('[RenderLauncher] Vite server did not become healthy in time.');
    process.exit(1);
  }
  console.log(`[RenderLauncher] Scanner server healthy on ${HEALTH_URL}`);
  startBotLoop();
})();

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[RenderLauncher] Received ${signal}, shutting down...`);
  if (botProc) botProc.kill(signal);
  viteProc.kill(signal);
  setTimeout(() => process.exit(0), 3000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

viteProc.on('exit', (code) => {
  if (shuttingDown) return;
  console.error(`[RenderLauncher] Vite server exited unexpectedly with code ${code}`);
  if (botProc) botProc.kill('SIGTERM');
  process.exit(code ?? 1);
});
