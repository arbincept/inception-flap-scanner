import fs from 'fs';
import path from 'path';

const SUBSCRIBERS_PATH = path.resolve(process.cwd(), 'subscribers.json');
const ENV_PATH = path.resolve(process.cwd(), '.env');

function readLocalEnv() {
  const vars = {};
  try {
    if (!fs.existsSync(ENV_PATH)) return vars;
    const raw = fs.readFileSync(ENV_PATH, 'utf-8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx <= 0) continue;
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      vars[key] = val;
    }
  } catch (_) {}
  return vars;
}

function getEnvVar(name, localEnv) {
  return process.env[name] || localEnv?.[name] || '';
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function isValidSubscriber(sub, localEnv) {
  if (!sub || !sub.active) return false;
  if (sub.type === 'telegram') {
    const token = sub.botToken || getEnvVar('TELEGRAM_BOT_TOKEN', localEnv);
    return Boolean(token && sub.chatId);
  }
  return Boolean(sub.url);
}

function loadSubscribers() {
  const localEnv = readLocalEnv();
  const subs = [];
  try {
    if (fs.existsSync(SUBSCRIBERS_PATH)) {
      const raw = fs.readFileSync(SUBSCRIBERS_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        subs.push(...parsed.filter((s) => isValidSubscriber(s, localEnv)));
      }
    }
  } catch (err) {
    console.error('[Webhook] Errore lettura subscribers.json:', err.message);
  }

  // Optional zero-file env fallback for a Telegram channel/group
  const envToken = getEnvVar('TELEGRAM_BOT_TOKEN', localEnv);
  const envChatId = getEnvVar('TELEGRAM_CHAT_ID', localEnv);
  if (envToken && envChatId) {
    const alreadyConfigured = subs.some(
      (s) => s.type === 'telegram' && String(s.chatId) === String(envChatId)
    );
    if (!alreadyConfigured) {
      const threadRaw = getEnvVar('TELEGRAM_THREAD_ID', localEnv);
      subs.push({
        id: 'env-telegram',
        type: 'telegram',
        chatId: envChatId,
        botToken: envToken,
        messageThreadId: threadRaw ? Number(threadRaw) : undefined,
        minScore: Number(getEnvVar('TELEGRAM_MIN_SCORE', localEnv) || 0),
        delayMs: Number(getEnvVar('TELEGRAM_DELAY_MS', localEnv) || 0),
        onlySafe: getEnvVar('TELEGRAM_ONLY_SAFE', localEnv) === 'true',
        active: true
      });
    }
  }

  return subs;
}

export function resolveTargetUrl(sub, localEnv) {
  if (sub.type === 'telegram') {
    const token = sub.botToken || getEnvVar('TELEGRAM_BOT_TOKEN', localEnv);
    if (!token) return null;
    return `https://api.telegram.org/bot${token}/sendMessage`;
  }
  return sub.url || null;
}

export function buildPayload(sub, alertData) {
  if (sub.type === 'telegram') {
    const tokenAddr = alertData.token || 'N/A';
    const isHexAddr = /^0x[a-fA-F0-9]{40}$/.test(tokenAddr);
    const statusBadge = alertData.isSafe ? '🟢 SAFE' : '🚨 HIGH RISK';
    const devInfo = `${alertData.devClusterHistory || 'N/A'} ${alertData.funderText ? `(${alertData.funderText})` : ''}`.trim();
    const flagsText = alertData.flags?.length ? alertData.flags.join(', ') : 'None';

    const lines = [
      `${statusBadge} | <b>Flap Full Audit</b>`,
      `<b>Token:</b> ${escapeHtml(alertData.name || 'New Token Detected')}`,
      `<b>Contract:</b> <code>${escapeHtml(tokenAddr)}</code>`,
      `<b>Score:</b> ${escapeHtml(alertData.score ?? 'N/A')}/100 | <b>Tax:</b> ${escapeHtml(alertData.buyTax ?? '?')}% / ${escapeHtml(alertData.sellTax ?? '?')}%`,
      `<b>Proxy:</b> ${escapeHtml(alertData.taxInnovation || 'N/A')}`,
      `<b>Dev Cluster:</b> ${escapeHtml(devInfo)}`,
      `<b>Social Audit:</b> ${escapeHtml(alertData.webStatus || 'N/A')}`,
      `<b>Flags:</b> ${escapeHtml(flagsText)}`
    ];

    const swapParams = new URLSearchParams();
    if (isHexAddr) swapParams.set('tokenOut', tokenAddr);
    if (alertData.symbol) swapParams.set('symbol', alertData.symbol);
    if (alertData.logo && /^https:\/\//i.test(alertData.logo)) swapParams.set('logo', alertData.logo);
    const swapUrl = isHexAddr
      ? `https://arbitrage-inc.exchange/swap-all?${swapParams.toString()}`
      : 'https://arbitrage-inc.exchange/swap-all';

    const chartUrl = `https://dexscreener.com/bsc/${tokenAddr}`;

    if (isHexAddr) {
      lines.push(
        '',
        `<a href="${chartUrl}">DexScreener</a> · <a href="https://flap.sh/bnb/${tokenAddr}">Flap.sh</a> · <a href="${swapUrl}">Swap on Arb-Inc</a>`
      );
    }

    if ((sub.delayMs ?? 0) > 0) {
      const delaySec = Math.round(sub.delayMs / 1000);
      lines.push(`<i>Delayed public preview (${delaySec}s) · Instant feed: @ArbitrageInception</i>`);
    }

    const payload = {
      chat_id: sub.chatId,
      text: lines.join('\n'),
      parse_mode: 'HTML',
      disable_web_page_preview: true
    };
    if (isHexAddr) {
      payload.reply_markup = {
        inline_keyboard: [
          [{ text: '⚡ Swap on Arb-Inc', url: swapUrl }],
          [
            { text: '📈 DexScreener Chart', url: chartUrl },
            { text: '🦋 Flap.sh', url: `https://flap.sh/bnb/${tokenAddr}` }
          ]
        ]
      };
    }
    if (sub.messageThreadId !== undefined && sub.messageThreadId !== null && sub.messageThreadId !== '') {
      payload.message_thread_id = Number(sub.messageThreadId);
    }
    return payload;
  }

  if (sub.type === 'discord') {
    return {
      content: `${alertData.isSafe ? '🟢' : '🚨'} **Flap Full Audit** | \`${alertData.token || 'N/A'}\``,
      embeds: [
        {
          title: alertData.name || 'Nuovo Token Rilevato',
          color: alertData.isSafe ? 0x00ff88 : 0xff3355,
          fields: [
            { name: 'Contract', value: `\`${alertData.token || 'N/A'}\``, inline: false },
            { name: 'Score', value: `${alertData.score ?? 'N/A'}/100`, inline: true },
            { name: 'Tax (Buy/Sell)', value: `${alertData.buyTax ?? '?'}% / ${alertData.sellTax ?? '?'}%`, inline: true },
            { name: 'Proxy / Contract', value: alertData.taxInnovation || 'N/A', inline: false },
            { name: 'Dev Cluster', value: `${alertData.devClusterHistory || 'N/A'} ${alertData.funderText ? `(${alertData.funderText})` : ''}`.trim(), inline: false },
            { name: 'Social Audit', value: alertData.webStatus || 'N/A', inline: false },
            { name: 'Flags', value: (alertData.flags?.length ? alertData.flags.join(', ') : 'None'), inline: false }
          ],
          timestamp: new Date().toISOString()
        }
      ]
    };
  }

  return {
    event: 'flap_token_full_audit',
    timestamp: Date.now(),
    data: alertData
  };
}

async function sendToSubscriber(sub, alertData, fetchImpl = fetch, localEnv = undefined) {
  const targetUrl = resolveTargetUrl(sub, localEnv);
  if (!targetUrl) return;

  const payload = buildPayload(sub, alertData);
  try {
    const res = await fetchImpl(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) {
      console.warn(`[Webhook] Fallito per ${sub.id}: HTTP ${res.status}`);
    }
  } catch (err) {
    console.warn(`[Webhook] Errore invio a ${sub.id}: ${err.message}`);
  }
}

export async function dispatchAlert(alertData, options = {}) {
  const localEnv = options.subscribers ? undefined : readLocalEnv();
  const subscribers = options.subscribers ?? loadSubscribers();
  if (subscribers.length === 0) return;

  const fetchImpl = options.fetchImpl ?? fetch;
  const eligible = subscribers.filter((sub) => {
    if (!isValidSubscriber(sub, localEnv)) return false;
    if ((alertData.score ?? 100) < (sub.minScore ?? 0)) return false;
    if (sub.onlySafe && !alertData.isSafe) return false;
    return true;
  });

  const immediateJobs = [];
  for (const sub of eligible) {
    const delayMs = Number(sub.delayMs || 0);
    if (delayMs > 0) {
      const timer = setTimeout(() => {
        void sendToSubscriber(sub, alertData, fetchImpl, localEnv);
      }, delayMs);
      if (typeof timer.unref === 'function') timer.unref();
    } else {
      immediateJobs.push(sendToSubscriber(sub, alertData, fetchImpl, localEnv));
    }
  }

  await Promise.allSettled(immediateJobs);
}
