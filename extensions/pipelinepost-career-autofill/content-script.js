(() => {
  const extensionMessage = (message) => new Promise((resolve, reject) => {
    if (!globalThis.chrome?.runtime?.id) {
      reject(new Error("EXTENSION_CONTEXT_INVALIDATED"));
      return;
    }
    try {
      chrome.runtime.sendMessage(message, (response) => {
        const runtimeError = globalThis.chrome?.runtime?.lastError?.message;
        if (runtimeError) {
          reject(new Error(runtimeError));
          return;
        }
        resolve(response);
      });
    } catch (error) {
      reject(error);
    }
  });
  const handoffResult = (payload) => window.postMessage({ type: "PIPELINEPOST_BROWSER_APPLICATION_HANDOFF_RESULT", payload }, location.origin);
  const extensionProbe = () => window.postMessage({ type: "PIPELINEPOST_EXTENSION_PONG", payload: { ok: true, version: globalThis.chrome?.runtime?.getManifest?.().version ?? "unknown" } }, location.origin);
  const log = (stage, detail, submissionId) => {
    void extensionMessage({ type: "PIPELINEPOST_LOG", stage, detail, submissionId }).catch(() => {});
  };
  const extensionReloadMessage = "A extensao foi recarregada. Atualize esta pagina do painel e tente novamente.";
  const dashboard = location.hostname.endsWith("vercel.app") && location.pathname.startsWith("/career");
  if (dashboard) {
    window.addEventListener("message", (event) => {
      if (event.source !== window || event.origin !== location.origin) return;
      if (event.data?.type === "PIPELINEPOST_EXTENSION_PING") {
        extensionProbe();
        log("DASHBOARD_PROBE_OK", "Dashboard detectou o content script da extensao.");
        return;
      }
      if (event.data?.type !== "PIPELINEPOST_BROWSER_APPLICATION_AUTHORIZED") return;
      log("DASHBOARD_HANDOFF_RECEIVED", "Dashboard enviou uma autorizacao para a extensao.", event.data.payload?.submissionId);
      void extensionMessage({ type: "PIPELINEPOST_STORE_AUTHORIZATION", payload: event.data.payload })
        .then((result) => {
          log("DASHBOARD_HANDOFF_CONFIRMED", "Service worker confirmou a autorizacao.", event.data.payload?.submissionId);
          handoffResult(result ?? { ok: false, error: "A extensao nao confirmou o recebimento." });
        })
        .catch((error) => {
          const message = String(error?.message ?? error).includes("invalidated") || String(error?.message ?? error).includes("EXTENSION_CONTEXT_INVALIDATED")
            ? extensionReloadMessage
            : String(error?.message ?? error);
          log("DASHBOARD_HANDOFF_FAILED", message, event.data.payload?.submissionId);
          handoffResult({ ok: false, error: message });
        });
    });
    log("DASHBOARD_CONTENT_SCRIPT_READY", "Content script carregado na pagina do Dashboard.");
    return;
  }

  const normalized = (url) => { try { const value = new URL(url); return `${value.origin}${value.pathname}`.replace(/\/$/, ""); } catch { return ""; } };
  const key = (value) => String(value ?? "").toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const report = async (session, state, reason, evidence = {}) => {
    const response = await fetch(`${session.apiBase}/api/career/browser-executor`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` }, body: JSON.stringify({ state, reason, evidence }) });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? "Não foi possível registrar a etapa no painel.");
  };
  const questionFor = (element) => {
    const container = element.closest(".application-question, .application-additional, .application-field, fieldset, .form-group");
    const leverLabel = container?.querySelector(".application-label .text, .application-label, legend");
    const byFor = element.id ? document.querySelector(`label[for="${CSS.escape(element.id)}"]`)?.textContent : "";
    return key(leverLabel?.textContent || byFor || element.getAttribute("aria-label") || element.getAttribute("placeholder") || element.closest("label")?.textContent || element.name || "").replace(/^\d+\s+/, "");
  };
  const choiceFor = (element) => key(element.closest("label")?.textContent || element.getAttribute("aria-label") || element.value || "");
  const answerRows = (answers) => Array.isArray(answers) ? answers : Object.entries(answers ?? {}).map(([question, answer]) => ({ question, answer }));
  const candidateAnswer = (candidate, label) => {
    if (/\b(full name|nome completo|nombre completo|your name)\b/.test(label)) return candidate.name;
    if (/\b(e mail|email|correo)\b/.test(label)) return candidate.email;
    if (/\b(phone|telephone|telefone|celular|movil)\b/.test(label)) return candidate.phone;
    if (/\b(linkedin)\b/.test(label)) return candidate.linkedinUrl;
    if (/\b(github)\b/.test(label)) return candidate.githubUrl;
    if (/\b(portfolio|website|site pessoal)\b/.test(label)) return candidate.portfolioUrl;
    if (/\b(location|ubicacion|localizacao|applying for)\b/.test(label)) {
      if (/brasil|brazil/i.test(candidate.location ?? "")) return "Brazil";
      return candidate.location;
    }
    return undefined;
  };
  const answerFor = (payload, label) => {
    const found = answerRows(payload.answers).find((row) => {
      const question = key(row.question).replace(/^\d+\s+/, "");
      return question.length >= 5 && (label.includes(question) || question.includes(label));
    });
    return found?.answer ?? candidateAnswer(payload.candidate ?? {}, label);
  };
  const setValue = (element, value) => {
    const prototype = Object.getPrototypeOf(element);
    const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
    descriptor?.set?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const asFile = (base64, filename) => new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], filename, { type: "application/pdf" });
  const attach = (input, file) => { const transfer = new DataTransfer(); transfer.items.add(asFile(file.base64, file.filename)); input.files = transfer.files; input.dispatchEvent(new Event("change", { bubbles: true })); };
  const captchaPresent = () => Boolean(document.querySelector("iframe[src*='recaptcha'], iframe[src*='hcaptcha'], [class*='captcha' i], [id*='captcha' i]"));
  const confirmationText = () => key(document.body?.innerText).match(/application (submitted|received)|thank you for applying|candidatura (enviada|recebida)|obrigado por se candidatar/)?.[0] ?? "";
  const submitButton = () => [...document.querySelectorAll("button, input[type='submit']")].find((item) => /submit|apply|enviar|candidatar/.test(key(item.textContent || item.value || item.getAttribute("aria-label"))));
  const formSnapshot = () => ({
    path: `${location.hostname}${location.pathname}`,
    readyState: document.readyState,
    forms: document.querySelectorAll("form").length,
    applicationForms: document.querySelectorAll("#application-form, .application-form").length,
    fields: document.querySelectorAll("form input, form textarea, form select").length,
  });

  // `document_idle` and DOMContentLoaded do not mean that an SPA has rendered
  // its application form.  Wait for both the document lifecycle and a concrete
  // form mutation, instead of attempting to fill a page on an arbitrary timer.
  const waitForDomReady = () => {
    if (document.readyState !== "loading") return Promise.resolve();
    return new Promise((resolve) => {
      document.addEventListener("DOMContentLoaded", resolve, { once: true });
    });
  };

  const waitForForm = async () => {
    await waitForDomReady();
    return new Promise((resolve) => {
      let settled = false;
      let timeoutId;
      const finish = (snapshot) => {
        if (settled) return;
        settled = true;
        observer.disconnect();
        window.clearTimeout(timeoutId);
        resolve(snapshot);
      };
      const probe = () => {
        const snapshot = formSnapshot();
        if (snapshot.fields > 0) finish(snapshot);
      };
      const observer = new MutationObserver(probe);

      // Forms in Lever, Greenhouse and similar portals are often inserted only
      // after their client-side data request completes.  The observer catches
      // that exact rendering event without guessing a fixed "page ready" time.
      observer.observe(document.documentElement, { childList: true, subtree: true });
      window.addEventListener("load", probe, { once: true });
      timeoutId = window.setTimeout(() => finish(null), 45_000);
      probe();
    });
  };
  const observeCompletion = (session) => {
    let submittingReported = false;
    const confirm = async () => {
      const receipt = confirmationText();
      if (!receipt) return;
      await report(session, "CONFIRMED", "O portal exibiu confirmação de candidatura.", { url: location.href, receipt });
      await extensionMessage({ type: "PIPELINEPOST_CLEAR_AUTHORIZATION" }).catch(() => {});
      observer.disconnect();
    };
    const observer = new MutationObserver(() => { void confirm().catch(() => {}); });
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    document.addEventListener("click", (event) => {
      const button = event.target?.closest?.("button, input[type='submit']");
      if (button && button === submitButton() && !submittingReported) {
        submittingReported = true;
        void report(session, "BROWSER_SUBMITTING", "Envio iniciado manualmente após a pendência do portal.", { url: location.href }).catch(() => {});
      }
    }, true);
    void confirm().catch(() => {});
  };
  const run = async () => {
    let session;
    try {
      session = await extensionMessage({ type: "PIPELINEPOST_GET_AUTHORIZATION" });
    } catch {
      // A recarga da extensao invalida o script injetado nesta pagina. Nao tente preencher nada.
      return;
    }
    if (!session) return;
    if (normalized(session.destinationUrl) !== normalized(location.href)) return;
    log("PORTAL_EXECUTOR_STARTED", "Pagina do portal reconhecida; iniciando leitura do formulario.", session.submissionId);
    try {
      log("PORTAL_DOM_READY", `DOM pronto (${document.readyState}); aguardando evento de formulario.`, session.submissionId);
      const detectedForm = await waitForForm();
      if (!detectedForm) throw new Error(`O portal nao carregou campos de formulario em 45 segundos. Diagnostico: ${JSON.stringify(formSnapshot())}`);
      log("PORTAL_FORM_DETECTED", JSON.stringify(detectedForm), session.submissionId);
      const response = await fetch(`${session.apiBase}/api/career/browser-executor`, { headers: { Authorization: `Bearer ${session.token}` }, cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Pacote indisponível.");
      const missing = new Set();
      for (const element of document.querySelectorAll("input, textarea, select")) {
        if (element.disabled || element.type === "hidden") continue;
        const label = questionFor(element);
        if (element.type === "file") {
          if (/resume|curriculo|curriculum|cv\b/.test(label)) attach(element, payload.documents.resume);
          else if (/cover|carta/.test(label)) attach(element, payload.documents.coverLetter);
          else if (element.required) missing.add(`Anexo: ${label || "não identificado"}`);
          continue;
        }
        const answer = answerFor(payload, label);
        if (answer === undefined || answer === null || answer === "") { if (element.required) missing.add(label || "campo obrigatório não identificado"); continue; }
        if (element.tagName === "SELECT") {
          const option = [...element.options].find((item) => key(item.textContent) === key(answer) || key(item.value) === key(answer));
          if (option) setValue(element, option.value); else if (element.required) missing.add(label);
        } else if (element.type === "checkbox" || element.type === "radio") {
          const value = key(answer); const choice = choiceFor(element);
          const affirmative = value === "true" && /yes|sim|si/.test(choice);
          if ((value && (value === choice || choice.includes(value) || value.includes(choice))) || affirmative) { if (!element.checked) element.click(); }
          else if (element.required) missing.add(label || "opção obrigatória");
        } else setValue(element, String(answer));
      }
      if (missing.size) { await report(session, "NEEDS_ACTION", `Campos obrigatórios sem resposta aprovada: ${[...missing].slice(0, 6).join(", ")}`, { url: location.href, missing: [...missing] }); return; }
      await report(session, "BROWSER_FILLED", "Campos e anexos preenchidos pela extensão.", { url: location.href, packageHash: payload.packageHash });
      if (captchaPresent()) { await report(session, "NEEDS_ACTION", "Formulário preenchido; conclua o CAPTCHA manualmente e envie no portal.", { url: location.href, reason: "CAPTCHA_AFTER_FILL" }); observeCompletion(session); return; }
      const submit = submitButton();
      if (!submit) { await report(session, "NEEDS_ACTION", "Botão de envio não identificado com segurança.", { url: location.href }); return; }
      await report(session, "BROWSER_SUBMITTING", "A extensão iniciou o envio aprovado.", { url: location.href });
      submit.click();
      observeCompletion(session);
      for (let i = 0; i < 20; i += 1) { await sleep(1000); if (confirmationText()) return; }
      await report(session, "UNCERTAIN", "O envio foi acionado, mas a página não apresentou confirmação verificável em 20 segundos.", { url: location.href });
    } catch (error) {
      log("PORTAL_EXECUTOR_ERROR", String(error?.message ?? error), session.submissionId);
      await report(session, "NEEDS_ACTION", String(error?.message ?? error).slice(0, 400), { url: location.href, reason: "EXECUTOR_ERROR" }).catch(() => {});
    }
  };
  void run();
})();
