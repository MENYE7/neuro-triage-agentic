// Mounts the assistant inside the Neuro-triage page, with spoken replies (one voice per
// agent), microphone input and FR/EN text. Loaded with:
//   <script type="module" src="site.js"></script>
// reviewDetails() uses App, the class app.js exports (same URL as index.html loads).
import { App } from "./app.js";
import { ChatFollow } from "./chat-follow.js";
import { I18N } from "./i18n.js";
import { Voices } from "./voices.js";

/**
 * Boots the browser runtime in the page's assistant section.
 */
export class AssistantMount {
  static GREETING = {
    fr: "Bonjour, je suis le coordinateur de triage. Avec l'explicateur des résultats et le navigateur de soins, je peux analyser une coupe d'IRM ou de scanner cérébral dans votre navigateur, expliquer le résultat, donner la conduite à tenir avec ses sources, et clôturer le cas avec un compte rendu. Déposez une image sur la page, ou demandez-moi un exemple.",
    en: "Hello, I'm the triage coordinator. With the findings explainer and the care navigator, I can analyse a brain MRI or CT slice in your browser, explain the result, give the next steps with their sources, and close the case with a report. Drop an image on the page, or ask me for an example.",
  };

  static DIALOGS = {
    finalize_report: {
      fr: {
        title: "Clôturer ce cas ?",
        sentence: "La fiche sera verrouillée et le compte rendu téléchargé sur cet appareil. Rien n'est envoyé à un serveur.",
        confirm: "Clôturer et télécharger",
        decline: "Ne pas clôturer",
        technical: "Détails techniques",
      },
      en: {
        title: "Close this case?",
        sentence: "The case sheet will be locked and the report downloaded to this device. Nothing is sent to a server.",
        confirm: "Close and download",
        decline: "Don't close",
        technical: "Technical details",
      },
    },
  };

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      ChatFollow.start(document.querySelector("#agent-app"));
      AssistantMount.needsKeyNow = AssistantMount.needsKey(booted.engine);
      AssistantMount.showStatus();
      if (!AssistantMount.needsKeyNow) AssistantMount.greet();
      I18N.onChange(() => { AssistantMount.showStatus(); if (!AssistantMount.needsKeyNow) AssistantMount.greet(); });
      Voices.attach(booted.engine);
      return booted.engine;
    } catch (error) {
      status.textContent = I18N.t("assistant.failed");
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  static showStatus() {
    const status = document.querySelector("#assistant-status");
    if (status) status.textContent = I18N.t(AssistantMount.needsKeyNow ? "assistant.needsKey" : "assistant.ready");
  }

  static needsKey(engine) {
    return !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
  }

  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) first.textContent = AssistantMount.GREETING[I18N.lang];
  }

  static dialogWords(action) {
    const d = AssistantMount.DIALOGS[action];
    return d ? d[I18N.lang] : null;
  }

  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(`Nothing ran. "${AssistantMount.dialogWords(item.action).confirm}" needs its own confirmation, so ask the assistant to do that on its own.`);
        }
      }
    }
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) throw new Error(content.refusal);
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  static async consent(info) {
    const answer = AssistantMount.defaultConsent(info);
    const decision = await answer;
    AssistantMount.keepFocusInChat();
    return decision;
  }

  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      console.error("Could not add details to the confirmation dialog", error);
    }
    return {
      ...AssistantMount.dialogWords(item.action),
      details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  /** Readable details of the case about to be closed, from the page's own read-only check. */
  static reviewDetails(action, args) {
    if (action !== "finalize_report") return {};
    const check = App.page.checkFinalize(args);
    if (!check.ok) return { refusal: check.reason };
    const r = check.result, cs = check.caseSheet;
    const L = (fr, en) => I18N.pick(fr, en);
    const out = {
      [L("Module", "Module")]: r.module,
      [L("Résultat", "Result")]: `${r.label} (${r.probability})`,
      [L("Décision", "Decision")]: check.decision + (check.mismatch ? L(" — confirmée malgré la suggestion de l'outil", " — confirmed despite the tool's suggestion") : ""),
    };
    if (cs.caseId) out[L("N° de dossier", "Case number")] = cs.caseId;
    if (cs.timing) out[L("Délais", "Timing")] = cs.timing;
    if (cs.notes) out[L("Observations", "Notes")] = cs.notes;
    return out;
  }

  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = content.technical || "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);
    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      dialog.append(list);
    } else {
      exact.open = true;
    }
    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));
    dialog.addEventListener("close", AssistantMount.finishDialog.bind(null, dialog, resolve));
    dialog.append(exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
    Voices.say(content.title + " " + content.sentence, "triage_coordinator");
  }

  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

if (typeof window !== "undefined") {
  // « Ajouter ma clé » : ouvre les réglages du modèle et place le curseur dans le champ de la clé
  document.querySelector("#key-jump")?.addEventListener("click", () => {
    const det = document.querySelector(".assistant-settings");
    if (det) det.open = true;
    (det || document.querySelector("#assistant")).scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => {
      const input = document.querySelector('#agent-app .ns-settings-body input[type="password"], #agent-app input[placeholder*="API key" i]');
      input?.focus();
    }, 600);
  });
  await AssistantMount.start();
}
