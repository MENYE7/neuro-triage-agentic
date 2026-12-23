// Guided demo without an AI key. It is NOT a live model: the page says so plainly.
// The script drives the page's real operations (load an example, analyse it, read the
// next-steps sheet, fill the case sheet) and builds each agent's line from their real
// results, so no number is invented. Each agent speaks with its own voice.
import { App } from "./app.js";
import { I18N } from "./i18n.js";
import { Voices } from "./voices.js";

const NAMES = {
  visitor: { fr: "Vous (exemple)", en: "You (example)" },
  triage_coordinator: { fr: "Coordinateur de triage", en: "Triage coordinator" },
  findings_explainer: { fr: "Explicateur des résultats", en: "Findings explainer" },
  care_navigator: { fr: "Navigateur de soins", en: "Care navigator" },
};

export class GuidedDemo {
  static running = false;

  static L(fr, en) { return I18N.pick(fr, en); }

  static box() { return document.querySelector("#demo-log"); }

  static async waitSpeech(minMs = 1200) {
    await new Promise((r) => setTimeout(r, minMs));
    if (!Voices.enabled || !Voices.supported()) return;
    for (let i = 0; i < 600 && (speechSynthesis.speaking || speechSynthesis.pending); i++) {
      if (!GuidedDemo.running) return;
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  static async line(who, text) {
    if (!GuidedDemo.running) return;
    const row = document.createElement("div");
    row.className = `demo-msg demo-${who}`;
    const name = document.createElement("strong");
    name.textContent = NAMES[who][I18N.lang];
    const body = document.createElement("p");
    body.textContent = text;
    row.append(name, body);
    GuidedDemo.box().append(row);
    row.scrollIntoView({ block: "nearest", behavior: "smooth" });
    if (who !== "visitor") Voices.say(text, who);
    await GuidedDemo.waitSpeech(who === "visitor" ? 900 : 1200);
  }

  static fmtLocal(d) {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  static async run() {
    if (GuidedDemo.running) { GuidedDemo.stop(); return; }
    const L = GuidedDemo.L;
    const btn = document.querySelector("#demo-start");
    GuidedDemo.running = true;
    btn.textContent = L("⏹ Arrêter la démo", "⏹ Stop the demo");
    GuidedDemo.box().innerHTML = "";
    GuidedDemo.box().hidden = false;
    try {
      const st0 = App.page.getState();
      if (st0.caseClosedAt) {
        await GuidedDemo.line("triage_coordinator", L("Le cas affiché est clôturé. Rechargez la page pour relancer la démo.", "The case on the page is closed. Reload the page to run the demo again."));
        return;
      }
      await GuidedDemo.line("visitor", L("Charge l'exemple de scanner avec AVC et analyse-le.", "Load the stroke CT example and analyse it."));
      await GuidedDemo.line("triage_coordinator", L("Je charge l'exemple et je lance l'analyse dans votre navigateur. Aucune image ne quitte l'appareil.", "I'm loading the example and running the analysis in your browser. No image leaves the device."));
      const loaded = await App.page.loadSample("ct-stroke");
      if (loaded.ok === false) { await GuidedDemo.line("triage_coordinator", loaded.reason); return; }
      const s = await App.page.runTriage({ module: "ct" });
      if (!GuidedDemo.running) return;
      if (s.ok === false || !s.result) { await GuidedDemo.line("triage_coordinator", s.reason || L("L'analyse n'a pas abouti.", "The analysis did not complete.")); return; }
      const r = s.result;
      await GuidedDemo.line("triage_coordinator", `${L("Résultat", "Result")} : ${r.label}, ${r.probability}. ${r.urgency || ""}`.trim());

      const second = r.probabilities[1];
      const seg = r.segmentation;
      let explain = L(`${r.label} vient en tête à ${r.probability}`, `${r.label} comes first at ${r.probability}`);
      if (second) explain += L(`, devant ${second.label} à ${second.value}. `, `, ahead of ${second.label} at ${second.value}. `);
      else explain += ". ";
      if (seg && seg.outlined) {
        explain += L(`Le contour vert couvre ${seg.totalArea} sur cette coupe, plus grand diamètre ${seg.largestDiameter}, en supposant un champ de vue de ${seg.fieldOfViewMm} millimètres. `,
          `The green outline covers ${seg.totalArea} on this slice, largest diameter ${seg.largestDiameter}, assuming a ${seg.fieldOfViewMm} millimetre field of view. `);
      }
      explain += L("La carte d'attention montre ce qui a influencé le modèle, pas l'emplacement de la lésion. Une seule coupe est analysée : un radiologue doit confirmer.",
        "The attention map shows what influenced the model, not where the lesion is. Only one slice is analysed: a radiologist must confirm.");
      await GuidedDemo.line("findings_explainer", explain);

      await GuidedDemo.line("visitor", L("Quelle est la conduite à tenir ?", "What are the next steps?"));
      const p = await App.page.getProtocol({});
      if (p.ok === false) {
        await GuidedDemo.line("care_navigator", p.reason);
      } else {
        const first = p.steps.slice(0, 3).map((x) => x.replace(/\s*\[[^\]]+\]$/, "")).join(" ");
        const srcIds = [...new Set(p.steps.slice(0, 3).map((x) => (x.match(/\[([^\]]+)\]$/) || [])[1]).filter(Boolean))].join(", ");
        await GuidedDemo.line("care_navigator", `${p.title}. ${first} ${L("Sources", "Sources")} : ${srcIds}. ${p.status}.`);
      }

      await GuidedDemo.line("visitor", L("Les symptômes ont commencé il y a deux heures, et le patient est arrivé il y a une heure.", "Symptoms started two hours ago, and the patient arrived an hour ago."));
      const now = Date.now();
      const f = await App.page.fillCaseSheet({
        symptomOnset: GuidedDemo.fmtLocal(new Date(now - 2 * 3600e3)),
        arrival: GuidedDemo.fmtLocal(new Date(now - 3600e3)),
        scanTime: GuidedDemo.fmtLocal(new Date(now)),
      });
      const timing = f.caseSheet && f.caseSheet.timing;
      await GuidedDemo.line("triage_coordinator", (L("J'ai noté les heures sur la fiche du cas. ", "I've put the times on the case sheet. ") + (timing || "")).trim());
      await GuidedDemo.line("triage_coordinator", L("Pour clôturer le cas, je vous demanderais votre confirmation, puis je téléchargerais le compte rendu. La démo s'arrête ici. Ajoutez votre propre clé d'IA ci-dessous pour parler aux agents en direct.",
        "To close the case, I would ask for your confirmation, then download the report. The demo stops here. Add your own AI key below to talk to the agents live."));
    } catch (e) {
      console.error("Demo failed", e);
      await GuidedDemo.line("triage_coordinator", L("La démo s'est arrêtée sur une erreur. La page reste utilisable.", "The demo stopped on an error. The page still works."));
    } finally {
      GuidedDemo.running = false;
      btn.textContent = I18N.t("demo.start");
    }
  }

  static stop() {
    GuidedDemo.running = false;
    Voices.stop();
    document.querySelector("#demo-start").textContent = I18N.t("demo.start");
  }
}

if (typeof window !== "undefined") {
  document.querySelector("#demo-start")?.addEventListener("click", () => GuidedDemo.run());
  I18N.onChange(() => { if (!GuidedDemo.running) document.querySelector("#demo-start").textContent = I18N.t("demo.start"); });
}
