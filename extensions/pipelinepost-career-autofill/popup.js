const key = "pipelinepost.authorizedSubmission";
const state = document.querySelector("#state");
const diagnostics = document.querySelector("#diagnostics");

function renderDiagnostics(entries) {
  diagnostics.textContent = entries.length
    ? entries.slice(0, 8).map((entry) => `${new Date(entry.at).toLocaleString("pt-BR")} | ${entry.stage} | ${entry.detail}`).join("\n")
    : "Sem eventos registrados nesta extensao.";
}

async function load() {
  const value = await chrome.storage.session.get(key);
  const item = value[key];
  state.textContent = item ? `Autorizacao ativa: ${item.submissionId.slice(0, 8)}...` : "Sem candidatura autorizada.";
  const result = await chrome.runtime.sendMessage({ type: "PIPELINEPOST_GET_DIAGNOSTICS" });
  renderDiagnostics(result.entries ?? []);
}

document.querySelector("#clear").addEventListener("click", async () => {
  await chrome.storage.session.remove(key);
  state.textContent = "Autorizacao local removida.";
});
document.querySelector("#clear-logs").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "PIPELINEPOST_CLEAR_DIAGNOSTICS" });
  renderDiagnostics([]);
});
void load().catch((error) => { state.textContent = `Falha de diagnostico: ${error.message}`; });
