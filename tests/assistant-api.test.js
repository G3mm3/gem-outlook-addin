const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'assistant-api.js'), 'utf8');

class InteractionRequiredAuthError extends Error {}
const DRAFT = { content: [{ type: 'text', text: 'Cheers' }] };
function load({ supported = true, silent, newOk = true, respond } = {}) {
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
      if (respond) return respond();
      return { ok: newOk, json: async () => (newOk ? DRAFT : { error: { message: 'no' } }) };
    },
  };
  vm.runInNewContext(source, sandbox);
  return { ask: sandbox.askAssistant, calls, popups: () => popups };
}

test('uses the quiet sign-in, with no pop-up', async () => {
  const page = load();
  assert.deepEqual(JSON.parse(JSON.stringify(await page.ask({}))), DRAFT);
  assert.equal(page.calls[0].auth, 'Bearer quiet');
  assert.equal(page.popups(), 0);
});
test('shows one pop-up when Microsoft asks for it', async () => {
  const page = load({ silent: async () => { throw new InteractionRequiredAuthError('consent'); } });
  assert.deepEqual(JSON.parse(JSON.stringify(await page.ask({}))), DRAFT);
  assert.equal(page.popups(), 1);
});
test('a failure shows a message and never uses the old address', async () => {
  for (const options of [{ supported: false }, { newOk: false }, { silent: async () => { throw new Error('x'); } }]) {
    const page = load(options);
    await assert.rejects(page.ask({}));
    assert.ok(!page.calls.some((call) => call.url.includes('ecc-api-1379')));
  }
});

const failWith = (code) => async () => { throw Object.assign(new Error(`${code}: technical text`), { errorCode: code }); };
test('failures show a plain message, never technical text', async () => {
  const cases = [
    [{ silent: failWith('user_canceled') }, /sign-in was closed.*try again/i],
    [{ silent: failWith('no_network_connectivity') }, /could not sign you in.*\(no_network_connectivity\)/i],
    [{ supported: false }, /too old/i],
    [{ respond: async () => { throw new TypeError('Failed to fetch'); } }, /could not reach the assistant.*internet/i],
    [{ respond: async () => ({ ok: false, json: async () => JSON.parse('<html>') }) }, /not available right now/i],
    [{ respond: async () => ({ ok: true, json: async () => ({ content: [] }) }) }, /did not return a draft/i],
    [{ newOk: false }, /^no$/],
  ];
  for (const [options, expected] of cases) {
    await assert.rejects(load(options).ask({}), (err) => {
      assert.match(err.message, expected);
      assert.doesNotMatch(err.message, /technical text|Failed to fetch|Unexpected token/);
      return true;
    });
  }
});
