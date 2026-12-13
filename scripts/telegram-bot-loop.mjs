import { dispatchAlert } from '../src/utils/webhook-dispatcher.js';

const API_BASE = process.env.SCANNER_API_BASE || 'http://127.0.0.1:7860';
const POLL_MS = Number(process.env.POLL_INTERVAL_MS || 15000);
const MAX_AGE_SEC = Number(process.env.MAX_TOKEN_AGE_SEC || 180);
const SEND_GAP_MS = Number(process.env.TELEGRAM_SEND_GAP_MS || 3500);
const MAX_PER_POLL = Number(process.env.MAX_ALERTS_PER_POLL || 3);

const seen = new Set();

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function buildAlertFromLaunch(t) {
  const flags = [];
  if (t.isHoneypot) flags.push('HONEYPOT');
  if ((t.buyTax || 0) > 8 || (t.sellTax || 0) > 8) flags.push('HIGH_TAX');
  if (t.isStealth) flags.push('NO_SOCIALS');

  let score = 100;
  if (t.isHoneypot) score -= 50;
  if ((t.buyTax || 0) > 8 || (t.sellTax || 0) > 8) score -= 30;
  if (t.isStealth) score -= 10;
  score = Math.max(0, score);

  const isSafe = !t.isHoneypot && (t.buyTax || 0) <= 8 && (t.sellTax || 0) <= 8;

  return {
    token: t.tokenAddress,
    name: `${t.tokenName || 'Unknown'} (${t.tokenSymbol || '?'})`,
    symbol: t.tokenSymbol,
    logo: t.realLogo || '',
    isSafe,
    score,
    buyTax: t.buyTax ?? 0,
    sellTax: t.sellTax ?? 0,
    taxInnovation: (t.buyTax || 0) > 0 || (t.sellTax || 0) > 0 ? 'Taxed Flap Launch' : 'Standard (No Tax)',
    devClusterHistory: t.creator ? `Deployer ${t.creator.slice(0, 10)}...` : 'N/A',
    funderText: '',
    webStatus: t.isStealth ? 'No public socials' : 'Socials listed',
    flags
  };
}

async function pollOnce() {
  const res = await fetch(`${API_BASE}/api/gmgn/launches`, {
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) {
    console.warn(`[BotLoop] /api/gmgn/launches HTTP ${res.status}`);
    return;
  }
  const data = await res.json();
  const tokens = Array.isArray(data) ? data : (data.tokens || data.data || []);
  const nowSec = Math.floor(Date.now() / 1000);

  // Pick freshest unseen tokens within MAX_AGE_SEC
  const fresh = tokens
    .filter((t) => {
      const addr = t.tokenAddress?.toLowerCase();
      if (!addr || seen.has(addr)) return false;
      const ts = Number(t.createdTimestamp || 0);
      return ts > 0 && (nowSec - ts) <= MAX_AGE_SEC;
    })
    .sort((a, b) => (b.createdTimestamp || 0) - (a.createdTimestamp || 0));

  // Mark all older tokens seen so we never spam historical backlog
  for (const t of tokens) {
    const addr = t.tokenAddress?.toLowerCase();
    if (!addr) continue;
    const ts = Number(t.createdTimestamp || 0);
    if (!ts || (nowSec - ts) > MAX_AGE_SEC) {
      seen.add(addr);
    }
  }

  let sentCount = 0;
  for (const t of fresh) {
    if (sentCount >= MAX_PER_POLL) break;
    const addr = t.tokenAddress.toLowerCase();
    seen.add(addr);
    const alert = buildAlertFromLaunch(t);
    if (!alert.isSafe || alert.score < 90) {
      console.log(`[BotLoop] Filtered out ${alert.name} (safe=${alert.isSafe}, score=${alert.score}, tax=${alert.buyTax}/${alert.sellTax})`);
      continue;
    }
    await dispatchAlert(alert);
    sentCount += 1;
    console.log(`[BotLoop] Sent CLEAN ${alert.name} (${addr.slice(0, 10)}...) score=${alert.score}`);
    await sleep(SEND_GAP_MS);
  }
}

console.log(`[BotLoop] Live Flap Scanner Telegram loop started (poll=${POLL_MS}ms, maxAge=${MAX_AGE_SEC}s, maxPerPoll=${MAX_PER_POLL})`);
await pollOnce();
setInterval(() => {
  pollOnce().catch((err) => console.warn('[BotLoop] Poll error:', err.message));
}, POLL_MS);
