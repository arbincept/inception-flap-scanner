import { ethers } from 'ethers';
import { dispatchAlert } from '../src/utils/webhook-dispatcher.js';

const API_BASE = process.env.SCANNER_API_BASE || 'http://127.0.0.1:7860';
const POLL_MS = Number(process.env.POLL_INTERVAL_MS || 15000);
const MAX_AGE_SEC = Number(process.env.MAX_TOKEN_AGE_SEC || 180);
const SEND_GAP_MS = Number(process.env.TELEGRAM_SEND_GAP_MS || 3500);
const MAX_PER_POLL = Number(process.env.MAX_ALERTS_PER_POLL || 3);
const MAX_CREATOR_LAUNCHES = Number(process.env.MAX_CREATOR_LAUNCHES || 10);
const MAX_DEV_NONCE = Number(process.env.MAX_DEV_NONCE || 20);

const bscProvider = new ethers.JsonRpcProvider('https://bsc-dataseed.binance.org/');
const seen = new Set();

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function getDevTxCount(creator) {
  if (!creator || !/^0x[a-fA-F0-9]{40}$/.test(creator)) return null;
  try {
    return await Promise.race([
      bscProvider.getTransactionCount(creator),
      new Promise((resolve) => setTimeout(() => resolve(null), 4000))
    ]);
  } catch {
    return null;
  }
}

async function buildAlertFromLaunch(t) {
  const flags = [];
  let score = 100;

  const buyTax = Number(t.buyTax ?? 0);
  const sellTax = Number(t.sellTax ?? 0);
  const creatorLaunches = Number(t.creatorCreatedCount ?? 0);
  const pastScams = Number(t.pastScamsCount ?? 0);
  const top10Rate = Number(t.top10HolderRate ?? 0);
  const creatorHold = Number(t.creatorHoldRate ?? 0);
  const devHistText = String(t.devClusterHistory || '');
  const suspiciousDevText = /suspicious|scam|serial|cluster/i.test(devHistText);

  if (t.isHoneypot) {
    flags.push('HONEYPOT');
    score -= 50;
  }
  if (buyTax > 8 || sellTax > 8) {
    flags.push('HIGH_TAX');
    score -= 30;
  }
  if (t.hasSocialClone) {
    flags.push('SOCIAL_CLONE');
    score -= 35;
  }
  if (creatorLaunches > MAX_CREATOR_LAUNCHES) {
    flags.push(`SERIAL_DEPLOYER (${creatorLaunches} launches)`);
    score -= 40;
  }
  if (pastScams > 0 || suspiciousDevText) {
    flags.push('SUSPICIOUS_DEV_CLUSTER');
    score -= 40;
  }
  if (top10Rate > 0.35 || creatorHold > 0.15) {
    flags.push('HIGH_INSIDER_HOLDING');
    score -= 25;
  }
  if (t.isStealth) {
    flags.push('NO_SOCIALS');
    score -= 10;
  }

  // Only run on-chain RPC nonce check if token passed all fast checks so far
  let devNonce = null;
  if (flags.filter((f) => f !== 'NO_SOCIALS').length === 0) {
    devNonce = await getDevTxCount(t.creator);
    if (devNonce !== null && devNonce > MAX_DEV_NONCE) {
      flags.push(`SUSPICIOUS_DEV_NONCE (${devNonce} txs)`);
      score -= 35;
    }
  }

  score = Math.max(0, score);

  const hasSuspiciousDevCluster =
    creatorLaunches > MAX_CREATOR_LAUNCHES ||
    pastScams > 0 ||
    suspiciousDevText ||
    (devNonce !== null && devNonce > MAX_DEV_NONCE);

  const isSafe =
    !t.isHoneypot &&
    buyTax <= 8 &&
    sellTax <= 8 &&
    !t.hasSocialClone &&
    !hasSuspiciousDevCluster &&
    top10Rate <= 0.35 &&
    creatorHold <= 0.15;

  const devSummary = hasSuspiciousDevCluster
    ? `🚨 Suspicious dev (${creatorLaunches} launches${devNonce !== null ? `, ${devNonce} txs` : ''})`
    : `✅ Clean dev (${creatorLaunches || 1} launch${creatorLaunches > 1 ? 'es' : ''}${devNonce !== null ? `, ${devNonce} txs` : ''})`;

  return {
    token: t.tokenAddress,
    name: `${t.tokenName || 'Unknown'} (${t.tokenSymbol || '?'})`,
    symbol: t.tokenSymbol,
    logo: t.realLogo || '',
    isSafe,
    score,
    buyTax,
    sellTax,
    taxInnovation: buyTax > 0 || sellTax > 0 ? 'Taxed Flap Launch' : 'Standard (No Tax)',
    devClusterHistory: devSummary,
    funderText: '',
    webStatus: t.isStealth ? 'No public socials' : (t.cloneWarning || '✅ Socials listed'),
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

  const fresh = tokens
    .filter((t) => {
      const addr = t.tokenAddress?.toLowerCase();
      if (!addr || seen.has(addr)) return false;
      const ts = Number(t.createdTimestamp || 0);
      return ts > 0 && (nowSec - ts) <= MAX_AGE_SEC;
    })
    .sort((a, b) => (b.createdTimestamp || 0) - (a.createdTimestamp || 0));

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
    const alert = await buildAlertFromLaunch(t);
    if (!alert.isSafe || alert.score < 90) {
      console.log(
        `[BotLoop] Filtered out ${alert.name} (safe=${alert.isSafe}, score=${alert.score}, flags=${alert.flags.join('|') || 'none'})`
      );
      continue;
    }
    await dispatchAlert(alert);
    sentCount += 1;
    console.log(`[BotLoop] Sent CLEAN ${alert.name} (${addr.slice(0, 10)}...) score=${alert.score} | ${alert.devClusterHistory}`);
    await sleep(SEND_GAP_MS);
  }
}

console.log(
  `[BotLoop] Live Flap Scanner Telegram loop started (poll=${POLL_MS}ms, maxAge=${MAX_AGE_SEC}s, maxLaunches=${MAX_CREATOR_LAUNCHES}, maxDevNonce=${MAX_DEV_NONCE})`
);
await pollOnce();
setInterval(() => {
  pollOnce().catch((err) => console.warn('[BotLoop] Poll error:', err.message));
}, POLL_MS);
