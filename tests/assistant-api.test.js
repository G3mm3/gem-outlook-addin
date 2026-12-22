const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'assistant-api.js'), 'utf8');

class InteractionRequiredAuthError extends Error {}
function load({ supported = true, silent, newOk = true } = {}) {
  const calls = [];
  let popups = 0;
  const sandbox = {
    console: { warn() {} },
    Office: { context: { requirements: { isSetSupported: () => supported } } },
    msal: {
      InteractionRequiredAuthError,
      createNestablePublicClientApplication: async () => ({
        acquireTokenSilent: silent || (async () => ({ accessToken: 'quiet' })),
        acquireTokenPopup: async () => { popups += 1; return { accessToken: 'popup' }; },
      }),
    },
    fetch: async (url, options) => {
      calls.push({ url, auth: options.headers.Authorization });
      const ok = url.includes('ecc-api-1379') || newOk;
      return { ok, json: async () => (ok ? { content: [] } : { error: { message: 'no' } }) };
    },
  };
  vm.runInNewContext(source, sandbox);
  return { ask: sandbox.askAssistant, calls, popups: () => popups };
}

test('uses the quiet sign-in, with no pop-up', async () => {
  const page = load();
  assert.deepEqual(JSON.parse(JSON.stringify(await page.ask({}))), { content: [] });
  assert.equal(page.calls[0].auth, 'Bearer quiet');
  assert.equal(page.popups(), 0);
});
test('shows one pop-up when Microsoft asks for it', async () => {
  const page = load({ silent: async () => { throw new InteractionRequiredAuthError('consent'); } });
  assert.deepEqual(JSON.parse(JSON.stringify(await page.ask({}))), { content: [] });
  assert.equal(page.popups(), 1);
});
test('a failure shows a message and never uses the old address', async () => {
  for (const options of [{ supported: false }, { newOk: false }, { silent: async () => { throw new Error('x'); } }]) {
    const page = load(options);
    await assert.rejects(page.ask({}));
    assert.ok(!page.calls.some((call) => call.url.includes('ecc-api-1379')));
  }
});
