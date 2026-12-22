// Signs the user in with their ECC account and asks the assistant for a draft.
const ASSISTANT_CLIENT_ID = '973c1011-84a1-4065-ad92-c5d68b7adbd9';
const ASSISTANT_TENANT_ID = '7c7620a7-3457-48e7-80d9-24300c4b1b28';
const ASSISTANT_URL = 'https://eccp-email-assistant-fn.azurewebsites.net/api/draft';
// TRIAL ONLY: removed in Task 6, once Gem's drafts are proven on the new address.
const OLD_URL = 'https://ecc-api-1379.azurewebsites.net/api/anthropic';

let assistantSignIn = null;

async function getAssistantToken() {
  if (!Office.context.requirements.isSetSupported('NestedAppAuth', '1.1')) {
    throw new Error('This version of Outlook is too old for the assistant. Update Outlook, then try again.');
  }
  if (!assistantSignIn) {
    assistantSignIn = await msal.createNestablePublicClientApplication({
      auth: {
        clientId: ASSISTANT_CLIENT_ID,
        authority: `https://login.microsoftonline.com/${ASSISTANT_TENANT_ID}`,
      },
      cache: { cacheLocation: 'localStorage' },
    });
  }
  const request = { scopes: [`api://${ASSISTANT_CLIENT_ID}/access_as_user`] };
  try {
    return (await assistantSignIn.acquireTokenSilent(request)).accessToken;
  } catch (err) {
    if (!(err instanceof msal.InteractionRequiredAuthError)) throw err;
    return (await assistantSignIn.acquireTokenPopup(request)).accessToken;
  }
}

async function post(url, payload, headers = {}) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(data.error?.message || 'Something went wrong. Please try again.');
  return data;
}

async function askAssistant(payload) {
  try {
    const token = await getAssistantToken();
    return { data: await post(ASSISTANT_URL, payload, { Authorization: `Bearer ${token}` }), route: 'new' };
  } catch (err) {
    console.warn('New assistant address failed, using the old one:', err.message);
    return { data: await post(OLD_URL, payload), route: 'old' };
  }
}
