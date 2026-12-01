const SESSION_KEY = "pipelinepost.authorizedSubmission";
const DIAGNOSTIC_KEY = "pipelinepost.diagnostics";
const MAX_DIAGNOSTICS = 40;

async function appendDiagnostic(stage, detail, submissionId) {
  const stored = await chrome.storage.local.get(DIAGNOSTIC_KEY);
  const entries = Array.isArray(stored[DIAGNOSTIC_KEY]) ? stored[DIAGNOSTIC_KEY] : [];
  entries.unshift({ at: new Date().toISOString(), stage, detail: String(detail ?? "").slice(0, 500), submissionId: submissionId ?? null });
  await chrome.storage.local.set({ [DIAGNOSTIC_KEY]: entries.slice(0, MAX_DIAGNOSTICS) });
}

void appendDiagnostic("SERVICE_WORKER_STARTED", "Service worker da extensao iniciado.");

chrome.runtime.onInstalled.addListener(() => {
  void appendDiagnostic("EXTENSION_RELOADED", "Extensao instalada ou recarregada. Atualize as abas abertas do Dashboard.");
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "PIPELINEPOST_LOG") {
    appendDiagnostic(message.stage ?? "CLIENT_EVENT", message.detail, message.submissionId)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: String(error?.message ?? error) }));
    return true;
  }
  if (message?.type === "PIPELINEPOST_GET_DIAGNOSTICS") {
    chrome.storage.local.get(DIAGNOSTIC_KEY)
      .then((value) => sendResponse({ ok: true, entries: value[DIAGNOSTIC_KEY] ?? [] }))
      .catch((error) => sendResponse({ ok: false, error: String(error?.message ?? error) }));
    return true;
  }
  if (message?.type === "PIPELINEPOST_CLEAR_DIAGNOSTICS") {
    chrome.storage.local.remove(DIAGNOSTIC_KEY)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: String(error?.message ?? error) }));
    return true;
  }
  if (message?.type === "PIPELINEPOST_STORE_AUTHORIZATION") {
    const submissionId = message.payload?.submissionId;
    chrome.storage.session.set({ [SESSION_KEY]: message.payload }).then(async () => {
      await appendDiagnostic("AUTHORIZATION_STORED", "Autorizacao recebida do Dashboard; abrindo portal oficial.", submissionId);
      const tab = await chrome.tabs.create({ url: message.payload.destinationUrl, active: true });
      await appendDiagnostic("PORTAL_TAB_OPENED", `Aba do portal aberta: ${tab.id ?? "sem id"}.`, submissionId);
      sendResponse({ ok: true, tabId: tab.id ?? null });
    }).catch(async (error) => {
      await appendDiagnostic("HANDOFF_FAILED", String(error?.message ?? error), submissionId).catch(() => {});
      sendResponse({ ok: false, error: String(error?.message ?? error) });
    });
    return true;
  }
  if (message?.type === "PIPELINEPOST_GET_AUTHORIZATION") {
    chrome.storage.session.get(SESSION_KEY).then((value) => sendResponse(value[SESSION_KEY] ?? null));
    return true;
  }
  if (message?.type === "PIPELINEPOST_CLEAR_AUTHORIZATION") {
    chrome.storage.session.get(SESSION_KEY).then(async (value) => {
      await chrome.storage.session.remove(SESSION_KEY);
      await appendDiagnostic("AUTHORIZATION_CLEARED", "Autorizacao local removida.", value[SESSION_KEY]?.submissionId).catch(() => {});
      sendResponse({ ok: true });
    }).catch((error) => sendResponse({ ok: false, error: String(error?.message ?? error) }));
    return true;
  }
});
