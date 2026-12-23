// Signs the user in with their ECC account and asks the assistant for a draft.
const ASSISTANT_CLIENT_ID = '973c1011-84a1-4065-ad92-c5d68b7adbd9';
const ASSISTANT_TENANT_ID = '7c7620a7-3457-48e7-80d9-24300c4b1b28';
const ASSISTANT_URL = 'https://eccp-email-assistant-fn.azurewebsites.net/api/draft';

let assistantSignIn = null;

async function getAssistantToken() {
  if (!Office.context.requirements.isSetSupported('NestedAppAuth', '1.1')) {
    throw new Error('This version of Outlook is too old for the assistant. Update Outlook, then try again.');
  }
  try {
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
  } catch (err) {
    const code = err.errorCode || err.name;
    if (/^user_cancel/.test(code)) throw new Error('The Microsoft sign-in was closed. Try again, and finish signing in.');
    throw new Error(`Could not sign you in to ECC. Check your internet connection and try again. If it keeps happening, send Harry this code: (${code})`);
  }
}

async function post(url, payload, headers = {}) {
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error('Could not reach the assistant. Check your internet connection, then try again.');
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('The assistant is not available right now. Try again in a minute.');
  }
  if (!response.ok || data.error) throw new Error(data.error?.message || 'Something went wrong. Please try again.');
  if (!data.content?.some((block) => block.text?.trim())) throw new Error('The AI did not return a draft. Try again.');
  return data;
}

async function askAssistant(payload) {
  const token = await getAssistantToken();
  return post(ASSISTANT_URL, payload, { Authorization: `Bearer ${token}` });
}
