import fs from 'fs';
import path from 'path';

const SUBSCRIBERS_PATH = path.resolve(process.cwd(), 'subscribers.json');

function loadSubscribers() {
  try {
    if (!fs.existsSync(SUBSCRIBERS_PATH)) return [];
    const raw = fs.readFileSync(SUBSCRIBERS_PATH, 'utf-8');
    return JSON.parse(raw).filter((sub) => sub.active && sub.url);
  } catch (err) {
    console.error('[Webhook] Errore lettura subscribers.json:', err.message);
    return [];
  }
}

function buildPayload(sub, alertData) {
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

export async function dispatchAlert(alertData) {
  const subscribers = loadSubscribers();
  if (subscribers.length === 0) return;

  const jobs = subscribers
    .filter((sub) => (alertData.score ?? 100) >= (sub.minScore ?? 0))
    .map(async (sub) => {
      const payload = buildPayload(sub, alertData);
      try {
        const res = await fetch(sub.url, {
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
    });

  await Promise.allSettled(jobs);
}
