import { ethers } from 'ethers';
import { dispatchAlert } from '../src/utils/webhook-dispatcher.js';
import {
  auditContractBytecode,
  checkSocialCloning
} from '../src/utils/security-auditor.js';

const API_BASE = process.env.SCANNER_API_BASE || 'http://127.0.0.1:7860';
const POLL_MS = Number(process.env.POLL_INTERVAL_MS || 15000);
const MAX_AGE_SEC = Number(process.env.MAX_TOKEN_AGE_SEC || 180);
const SEND_GAP_MS = Number(process.env.TELEGRAM_SEND_GAP_MS || 3500);
const MAX_PER_POLL = Number(process.env.MAX_ALERTS_PER_POLL || 3);
const MAX_CREATOR_LAUNCHES = Number(process.env.MAX_CREATOR_LAUNCHES || 10);
const MAX_DEV_NONCE = Number(process.env.MAX_DEV_NONCE || 20);
const MIN_VOLUME_USD = Number(process.env.TELEGRAM_MIN_VOLUME_USD || 100);

const bscProvider = new ethers.JsonRpcProvider('https://bsc-rpc.publicnode.com');
const seen = new Set();
const socialRegistry = {};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function withTimeout(promise, ms, fallback = null) {
  try {
    return await Promise.race([
      promise,
      new Promise((resolve) => setTimeout(() => resolve(fallback), ms))
    ]);
  } catch {
    return fallback;
  }
}

async function buildAlertFromLaunch(t) {
  const flags = [];
  let score = 100;

  const addr = t.tokenAddress || '';
  const buyTax = Number(t.buyTax ?? 0);
  const sellTax = Number(t.sellTax ?? 0);
  const creatorLaunches = Number(t.creatorCreatedCount ?? 0);
  const pastScams = Number(t.pastScamsCount ?? 0);
  const top10Rate = Number(t.top10HolderRate ?? 0);
  const creatorHold = Number(t.creatorHoldRate ?? 0);
  const devHistText = String(t.devClusterHistory || '');
  const suspiciousDevText = /suspicious|scam|serial|cluster/i.test(devHistText);

  // Social cloning check (copycat famous projects or reused across tokens)
  let cloneWarning = t.cloneWarning || '';
  let hasSocialClone = Boolean(t.hasSocialClone);
  for (const url of [t.tgUrl, t.xUrl, t.websiteUrl]) {
    if (!url) continue;
    const cloneRes = checkSocialCloning(url, addr, socialRegistry);
    if (cloneRes?.isClone) {
      hasSocialClone = true;
      cloneWarning = cloneRes.warning;
    } else {
      const key = String(url).trim().toLowerCase().split('?')[0];
      if (key.length >= 15 && !socialRegistry[key]) {
        socialRegistry[key] = addr.toLowerCase();
      }
    }
  }

  if (t.isHoneypot) {
    flags.push('HONEYPOT');
    score -= 50;
  }
  if (buyTax > 8 || sellTax > 8) {
    flags.push('HIGH_TAX');
    score -= 30;
  }
  if (hasSocialClone) {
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

  // On-chain RPC checks (dev wallet nonce + bytecode originality audit) for clean candidates
  let devNonce = null;
  let bytecodeAudit = null;
  let isOriginalContract = false;
  let hasSuspiciousProxy = false;

  if (flags.filter((f) => f !== 'NO_SOCIALS').length === 0) {
    const [nonceRes, codeRes] = await Promise.all([
      t.creator && /^0x[a-fA-F0-9]{40}$/.test(t.creator)
        ? withTimeout(bscProvider.getTransactionCount(t.creator), 4000, null)
        : Promise.resolve(null),
      /^0x[a-fA-F0-9]{40}$/.test(addr)
        ? withTimeout(bscProvider.getCode(addr), 4000, null)
        : Promise.resolve(null)
    ]);

    devNonce = nonceRes;
    if (devNonce !== null && devNonce > MAX_DEV_NONCE) {
      flags.push(`SUSPICIOUS_DEV_NONCE (${devNonce} txs)`);
      score -= 35;
    }

    if (codeRes) {
      bytecodeAudit = auditContractBytecode(codeRes);
      if (bytecodeAudit.type === 'CUSTOM_PROXY') {
        hasSuspiciousProxy = true;
        flags.push('CUSTOM_PROXY_SUSPICIOUS');
        score -= 35;
      } else if (bytecodeAudit.type === 'NATIVE_CONTRACT') {
        isOriginalContract = true;
        flags.push('💎 ORIGINAL_NATIVE_CONTRACT');
      }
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
    !hasSocialClone &&
    !hasSuspiciousDevCluster &&
    !hasSuspiciousProxy &&
    top10Rate <= 0.35 &&
    creatorHold <= 0.15;

  const contractTypeLabel = bytecodeAudit
    ? (bytecodeAudit.type === 'NATIVE_CONTRACT'
        ? '💎 Native Original Contract (Rare)'
        : bytecodeAudit.type === 'STANDARD_PROXY'
          ? `🔁 ${bytecodeAudit.description}`
          : `🚨 ${bytecodeAudit.description}`)
    : (buyTax > 0 || sellTax > 0 ? 'Taxed Flap Launch' : 'Standard (No Tax)');

  const devSummary = hasSuspiciousDevCluster
    ? `🚨 Suspicious dev (${creatorLaunches} launches${devNonce !== null ? `, ${devNonce} txs` : ''})`
    : `✅ Clean dev (${creatorLaunches || 1} launch${creatorLaunches > 1 ? 'es' : ''}${devNonce !== null ? `, ${devNonce} txs` : ''})`;

  return {
    token: addr,
    name: `${t.tokenName || 'Unknown'} (${t.tokenSymbol || '?'})`,
    symbol: t.tokenSymbol,
    logo: t.realLogo || '',
    isSafe,
    isOriginalContract,
    score,
    buyTax,
    sellTax,
    taxInnovation: contractTypeLabel,
    devClusterHistory: devSummary,
    funderText: '',
    webStatus: t.isStealth ? 'No public socials' : (cloneWarning || '✅ Socials listed'),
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
    const volumeUsd = Number(t.volumeUsd || 0);
    const liquidityUsd = Number(t.liquidityUsd || 0);
    const effectiveActivityUsd = Math.max(volumeUsd, liquidityUsd);

    // Exclude zero-buy bot spam launches until they reach at least MIN_VOLUME_USD ($100).
    // Keep them out of `seen` while within MAX_AGE_SEC so genuine launches are alerted as soon as real buys arrive.
    if (effectiveActivityUsd < MIN_VOLUME_USD) {
      continue;
    }

    seen.add(addr);
    const alert = await buildAlertFromLaunch(t);
    if (!alert.isSafe || alert.score < 90) {
      console.log(
        `[BotLoop] Filtered out ${alert.name} (safe=${alert.isSafe}, score=${alert.score}, vol=$${effectiveActivityUsd.toFixed(0)}, flags=${alert.flags.join('|') || 'none'})`
      );
      continue;
    }
    await dispatchAlert(alert);
    sentCount += 1;
    console.log(
      `[BotLoop] Sent ${alert.isOriginalContract ? 'ORIGINAL' : 'CLEAN'} ${alert.name} (${addr.slice(0, 10)}...) score=${alert.score} vol=$${effectiveActivityUsd.toFixed(0)} | ${alert.taxInnovation}`
    );
    await sleep(SEND_GAP_MS);
  }
}

console.log(
  `[BotLoop] Live Flap Scanner Telegram loop started (poll=${POLL_MS}ms, maxAge=${MAX_AGE_SEC}s, minVol=$${MIN_VOLUME_USD}, maxLaunches=${MAX_CREATOR_LAUNCHES}, maxDevNonce=${MAX_DEV_NONCE})`
);
await pollOnce();
setInterval(() => {
  pollOnce().catch((err) => console.warn('[BotLoop] Poll error:', err.message));
}, POLL_MS);
