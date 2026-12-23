// Spoken replies and microphone input for the Neuro-triage assistant.
// Speech uses the browser's own speechSynthesis (free, on the device for most voices).
// Edge's "Natural" voices sound the most human, so they are picked first; each agent
// gets its own voice. The microphone uses the browser's SpeechRecognition, which sends
// the audio to the browser maker's speech service (Google for Chrome, Microsoft for Edge):
// the page says so next to the button.
import { I18N } from "./i18n.js";

const AGENTS = ["triage_coordinator", "findings_explainer", "care_navigator"];

// Preferred voice names per agent, best first. Matched as substrings.
const HINTS = {
  fr: {
    triage_coordinator: ["Vivienne", "Denise", "Eloise", "Sylvie", "Amélie", "Audrey", "Google français", "Thomas"],
    findings_explainer: ["Remy", "Henri", "Antoine", "Jean", "Paul", "Thomas", "Nicolas"],
    care_navigator: ["Josephine", "Sylvie", "Ariane", "Eloise", "Denise", "Charline", "Marie", "Amélie"],
  },
  en: {
    triage_coordinator: ["Ava", "Jenny", "Aria", "Emma", "Samantha", "Google US English"],
    findings_explainer: ["Andrew", "Guy", "Brian", "Christopher", "Ryan", "Daniel", "Google UK English Male"],
    care_navigator: ["Sonia", "Libby", "Natasha", "Michelle", "Emma", "Karen", "Google UK English Female"],
  },
};

// A short line each specialist says, in its own voice, when the coordinator calls it.
const HANDOFF = {
  findings_explainer: { fr: "Explicateur des résultats : je regarde le résultat.", en: "Findings explainer here: I'm looking at the result." },
  care_navigator: { fr: "Navigateur de soins : je lis la fiche de conduite à tenir.", en: "Care navigator here: I'm reading the next-steps sheet." },
};

// The coordinator marks the parts of its reply that pass on a specialist's answer.
const MARKERS = { "🔬": "findings_explainer", "🧭": "care_navigator" };

export class Voices {
  static enabled = true;
  static chosen = { fr: null, en: null };

  static supported() {
    return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
  }

  static quality(v) {
    let q = 0;
    if (/natural/i.test(v.name)) q += 100;
    if (/online|neural|premium|enhanced/i.test(v.name)) q += 30;
    if (/google/i.test(v.name)) q += 20;
    if (v.localService === false) q += 5;
    return q;
  }

  /** Pick a distinct voice for each agent in one language. */
  static choose(lang) {
    const all = speechSynthesis.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith(lang));
    if (!all.length) return null;
    const used = new Set();
    const map = {};
    for (const agent of AGENTS) {
      const hints = HINTS[lang][agent];
      const ranked = [...all].sort((a, b) => Voices.quality(b) - Voices.quality(a));
      let pick = null;
      for (const h of hints) {
        pick = ranked.find((v) => v.name.includes(h) && !used.has(v.name));
        if (pick) break;
      }
      pick = pick || ranked.find((v) => !used.has(v.name)) || ranked[0];
      used.add(pick.name);
      map[agent] = pick;
    }
    return map;
  }

  static voiceFor(agent) {
    const lang = I18N.lang;
    if (!Voices.chosen[lang]) Voices.chosen[lang] = Voices.choose(lang);
    return Voices.chosen[lang] ? Voices.chosen[lang][agent] : null;
  }

  /** Text as it should be read aloud: no emoji, markdown, links or source ids. */
  static clean(text) {
    return String(text)
      .replace(/https?:\/\/\S+/g, "")
      .replace(/\[[A-Z0-9]{3,}[^\]]*\]/g, "")
      .replace(/[*_`#>|~]/g, " ")
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  /** Split into sentences of at most ~220 characters (long utterances get cut in Chrome). */
  static chunks(text) {
    const parts = text.match(/[^.!?;:]+[.!?;:]*\s*/g) || [text];
    const out = [];
    let cur = "";
    for (const p of parts) {
      if ((cur + p).length > 220 && cur) { out.push(cur.trim()); cur = ""; }
      cur += p;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  static say(text, agent = "triage_coordinator") {
    if (!Voices.enabled || !Voices.supported()) return;
    const clean = Voices.clean(text);
    if (!clean) return;
    const voice = Voices.voiceFor(agent);
    const idx = AGENTS.indexOf(agent);
    for (const c of Voices.chunks(clean)) {
      const u = new SpeechSynthesisUtterance(c);
      u.lang = voice ? voice.lang : (I18N.lang === "en" ? "en-GB" : "fr-FR");
      if (voice) u.voice = voice;
      u.rate = 1.02;
      // Without distinct voices, a different pitch still tells the agents apart.
      if (!voice || Object.values(Voices.chosen[I18N.lang] || {}).filter((v) => v === voice).length > 1) u.pitch = [1, 0.8, 1.2][idx] || 1;
      speechSynthesis.speak(u);
    }
  }

  static stop() {
    if (Voices.supported()) speechSynthesis.cancel();
  }

  /** Read the latest assistant reply aloud, switching voice at each specialist marker. */
  static speakLatestReply() {
    const msgs = document.querySelectorAll("#ns-msgs .ns-msg.bot:not(.ns-turn-status):not(.ns-consent):not(.ns-linker):not(.ns-private-note)");
    const msg = msgs[msgs.length - 1];
    if (!msg || msg === Voices.lastSpoken) return;
    Voices.lastSpoken = msg;
    const blocks = msg.querySelectorAll("p, li, h1, h2, h3, h4, tr");
    const pieces = blocks.length ? [...blocks].map((b) => b.textContent) : msg.textContent.split(/\n+/);
    let agent = "triage_coordinator";
    for (const piece of pieces) {
      const t = piece.trim();
      const marker = Object.keys(MARKERS).find((m) => t.startsWith(m));
      if (marker) agent = MARKERS[marker];
      Voices.say(t, agent);
    }
  }

  /** Follow the runtime's trace: handoff lines when specialists start, reply when the turn ends. */
  static attach(engine) {
    Voices.mountControls();
    if (!Voices.supported() || !engine || !engine.trace) return;
    speechSynthesis.addEventListener?.("voiceschanged", () => { Voices.chosen = { fr: null, en: null }; Voices.showVoices(); });
    Voices.showVoices();
    I18N.onChange(() => { Voices.stop(); Voices.showVoices(); });
    engine.trace.addEventListener("event", (e) => {
      const ev = e.detail || {};
      if (ev.kind === "run" && ev.phase === "start") Voices.stop();
      if (ev.kind === "agent" && ev.phase === "start" && HANDOFF[ev.agent] && !ev.isTopFrontMan) {
        Voices.say(HANDOFF[ev.agent][I18N.lang], ev.agent);
      }
      if (ev.kind === "run" && ev.phase === "end") setTimeout(Voices.speakLatestReply, 400);
    });
  }

  /** Show which voice each agent uses, under the voice switch. */
  static showVoices() {
    const box = document.querySelector("#voice-list");
    if (!box || !Voices.supported()) return;
    const names = { triage_coordinator: I18N.t("agent.coordinator"), findings_explainer: I18N.t("agent.explainer"), care_navigator: I18N.t("agent.navigator") };
    const parts = AGENTS.map((a) => { const v = Voices.voiceFor(a); return `${names[a]} : ${v ? v.name.replace(/^Microsoft /, "").replace(/ Online \(Natural\)/, " (Natural)") : "—"}`; });
    box.textContent = parts.join(" · ");
  }

  /** The voice switch and the microphone button. */
  static mountControls() {
    const toggle = document.querySelector("#voice-toggle");
    if (toggle) {
      if (!Voices.supported()) { toggle.checked = false; toggle.disabled = true; }
      toggle.addEventListener("change", () => { Voices.enabled = toggle.checked; if (!toggle.checked) Voices.stop(); });
    }
    const Rec = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
    const mic = document.querySelector("#mic-button");
    if (!mic) return;
    if (!Rec) { mic.disabled = true; mic.title = I18N.t("mic.unsupported"); return; }
    let rec = null;
    mic.addEventListener("click", () => {
      if (rec) { rec.stop(); return; }
      Voices.stop();
      rec = new Rec();
      rec.lang = I18N.lang === "en" ? "en-US" : "fr-FR";
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      const input = document.querySelector("#ns-input");
      mic.classList.add("listening");
      mic.setAttribute("aria-pressed", "true");
      let finalText = "";
      rec.onresult = (e) => {
        let interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
          else interim += e.results[i][0].transcript;
        }
        if (input) input.value = (finalText + interim).trim();
      };
      rec.onerror = (e) => { console.warn("Speech recognition:", e.error); };
      rec.onend = () => {
        mic.classList.remove("listening");
        mic.setAttribute("aria-pressed", "false");
        rec = null;
        if (input && finalText.trim()) {
          input.value = finalText.trim();
          document.querySelector("#ns-send")?.click();
        }
      };
      rec.start();
    });
  }
}
