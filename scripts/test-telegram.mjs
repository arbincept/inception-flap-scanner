import { dispatchAlert } from '../src/utils/webhook-dispatcher.js';

const testAlert = {
  token: '0x000000000000000000000000000000000000dEaD',
  name: 'Flap Scanner Connection Test (TEST)',
  isSafe: true,
  score: 100,
  buyTax: 0,
  sellTax: 0,
  taxInnovation: 'Standard ERC20 (Test Signal)',
  devClusterHistory: 'Clean deployer',
  funderText: 'Test',
  webStatus: 'OK',
  flags: ['TEST_PING']
};

await dispatchAlert(testAlert);
console.log('Test alert dispatched. Check your Telegram topic!');
