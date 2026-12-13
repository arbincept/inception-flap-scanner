import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  buildPayload,
  resolveTargetUrl,
  dispatchAlert
} from '../src/utils/webhook-dispatcher.js';

const sampleAlert = {
  token: '0x1234567890abcdef1234567890abcdef12345678',
  name: 'Test <Token> & Co',
  isSafe: true,
  score: 88,
  buyTax: 1,
  sellTax: 1,
  taxInnovation: 'Standard ERC20',
  devClusterHistory: 'Clean deployer',
  funderText: 'Binance Hot Wallet',
  webStatus: 'Unique domain',
  flags: ['Verified']
};

test('escapeHtml escapes HTML special characters', () => {
  assert.equal(escapeHtml('<script>&"test"</script>'), '&lt;script&gt;&amp;"test"&lt;/script&gt;');
});

test('buildPayload formats Telegram HTML alert with safe escaping and links', () => {
  const sub = {
    id: 'tg-public',
    type: 'telegram',
    chatId: '@ArbitrageInception',
    messageThreadId: 42,
    botToken: '123:ABC',
    delayMs: 120000,
    active: true
  };
  const payload = buildPayload(sub, sampleAlert);
  assert.equal(payload.chat_id, '@ArbitrageInception');
  assert.equal(payload.message_thread_id, 42);
  assert.equal(payload.parse_mode, 'HTML');
  assert.equal(payload.disable_web_page_preview, true);
  assert.match(payload.text, /🟢 SAFE/);
  assert.match(payload.text, /Test &lt;Token&gt; &amp; Co/);
  assert.match(payload.text, /dexscreener\.com\/bsc\/0x1234567890abcdef1234567890abcdef12345678/);
  assert.match(payload.text, /arbitrage-inc\.exchange\/swap-all\?tokenOut=0x1234567890abcdef1234567890abcdef12345678/);
  assert.equal(payload.reply_markup.inline_keyboard[0][0].text, '⚡ Swap on Arb-Inc');
  assert.equal(payload.reply_markup.inline_keyboard[1][0].text, '📈 DexScreener Chart');
  assert.match(payload.reply_markup.inline_keyboard[0][0].url, /swap-all\?tokenOut=0x1234567890abcdef1234567890abcdef12345678/);
  assert.match(payload.text, /Delayed public preview \(120s\)/);
});

test('resolveTargetUrl builds Telegram sendMessage URL from subscriber or env token', () => {
  const prev = process.env.TELEGRAM_BOT_TOKEN;
  try {
    process.env.TELEGRAM_BOT_TOKEN = 'env-token-999';
    assert.equal(
      resolveTargetUrl({ type: 'telegram', chatId: '@test' }),
      'https://api.telegram.org/botenv-token-999/sendMessage'
    );
    assert.equal(
      resolveTargetUrl({ type: 'telegram', chatId: '@test', botToken: 'sub-token-111' }),
      'https://api.telegram.org/botsub-token-111/sendMessage'
    );
  } finally {
    if (prev === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = prev;
  }
});

test('dispatchAlert delivers to Telegram and respects minScore and onlySafe filters', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, status: 200 };
  };

  const subs = [
    {
      id: 'tg-instant',
      type: 'telegram',
      chatId: '-1001234567890',
      botToken: 'tok1',
      minScore: 80,
      onlySafe: true,
      active: true
    },
    {
      id: 'tg-high-threshold',
      type: 'telegram',
      chatId: '-1009999999999',
      botToken: 'tok2',
      minScore: 95,
      active: true
    },
    {
      id: 'json-hook',
      type: 'webhook',
      url: 'https://example.com/hook',
      minScore: 50,
      active: true
    }
  ];

  await dispatchAlert(sampleAlert, { subscribers: subs, fetchImpl: fakeFetch });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://api.telegram.org/bottok1/sendMessage');
  assert.equal(calls[0].body.chat_id, '-1001234567890');
  assert.equal(calls[1].url, 'https://example.com/hook');
  assert.equal(calls[1].body.event, 'flap_token_full_audit');

  // Unsafe alert should be skipped by onlySafe subscriber
  calls.length = 0;
  await dispatchAlert({ ...sampleAlert, isSafe: false }, { subscribers: subs, fetchImpl: fakeFetch });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://example.com/hook');
});
