import { I18N } from "./i18n.js";
import "./texts.js";
import { preprocess, softmax, normalizedEntropy, colorfulness, normalizeCam, colormap,
         maskContour, maxDiameter, headFraction, filterComponents } from "./core.js";

const $ = (id) => document.getElementById(id);
const L = (fr, en) => I18N.pick(fr, en);
const LOW_CONFIDENCE = 0.6;   // en dessous : avertissement
const COLOR_THRESHOLD = 0.08; // au-dessus : l'image n'est probablement pas un examen d'imagerie
const DEFAULT_HEALTHY_THRESHOLD = 0.9; // seuil de sécurité si meta.json n'en fournit pas

// ---------- Les deux modules : IRM (tumeurs) et scanner (AVC) ----------
const MODES = {
  irm: {
    meta: "model/meta.json", onnx: "model/brain_tumor.onnx",
    segMeta: "model/seg_meta.json", segOnnx: "model/seg.onnx",
    negative: "No Tumor",
  },
  ct: {
    meta: "model/ct_meta.json", onnx: "model/ct_cls.onnx",
    segMeta: "model/ct_seg_meta.json", segOnnx: "model/ct_seg.onnx",
    negative: "Normal",
  },
};
const MODES_TXT = {
  fr: {
    irm: {
      labels: { Glioma: "Gliome", Meningioma: "Méningiome", Pituitary: "Tumeur hypophysaire", "No Tumor": "Absence de tumeur" },
      subtitle: "Tumeurs cérébrales sur IRM · trois agents IA",
      dropTitle: "Déposez une IRM ici",
      segTitle: "Délimitation de la tumeur", segTag: "module 2",
      noLesion: "Aucune délimitation : le modèle n'a pas détecté de tumeur.",
      reviewSub: "Le modèle penche vers « Absence de tumeur », sans certitude suffisante pour l'exclure.",
      segDesc: "Contour vert tracé par un second modèle (U-Net) entraîné sur 3 064 coupes IRM T1 avec contraste annotées par des experts (jeu de Jun Cheng, Figshare, CC BY 4.0). Les mesures en cm supposent le champ de vue indiqué : remplacez-le par celui de l'examen pour une mesure exacte. Estimation sur une seule coupe 2D, moins fiable sur les séquences T2/FLAIR.",
      unavailable: "Module IRM indisponible sur ce site.",
    },
    ct: {
      labels: { Hemorrhage: "Hémorragie intracrânienne", Ischemia: "AVC ischémique (lésion visible)", Normal: "Pas de lésion visible" },
      subtitle: "AVC sur scanner cérébral sans injection · trois agents IA",
      dropTitle: "Déposez une coupe de scanner cérébral ici",
      segTitle: "Délimitation de la lésion", segTag: "module 3",
      noLesion: "Aucune délimitation : le modèle n'a pas détecté de lésion sur cette coupe.",
      reviewSub: "Le modèle penche vers « Pas de lésion visible », sans certitude suffisante pour l'exclure.",
      segDesc: "Contour vert tracé par un second modèle (U-Net) entraîné sur des scanners sans injection annotés par des radiologues (ministère turc de la Santé, TEKNOFEST 2021). Les mesures en cm supposent le champ de vue indiqué. Estimation sur une seule coupe 2D.",
      unavailable: "Le module Scanner · AVC n'est pas installé sur ce site.",
    },
  },
  en: {
    irm: {
      labels: { Glioma: "Glioma", Meningioma: "Meningioma", Pituitary: "Pituitary tumour", "No Tumor": "No tumour" },
      subtitle: "Brain tumours on MRI · three AI agents",
      dropTitle: "Drop a brain MRI here",
      segTitle: "Tumour outline", segTag: "module 2",
      noLesion: "No outline: the model did not detect a tumour.",
      reviewSub: "The model leans towards “No tumour”, without enough certainty to rule a tumour out.",
      segDesc: "Green outline drawn by a second model (U-Net) trained on 3,064 contrast-enhanced T1 MRI slices annotated by experts (Jun Cheng dataset, Figshare, CC BY 4.0). Measurements in cm assume the field of view shown: replace it with the exam's own for an exact measurement. Estimate on a single 2D slice, less reliable on T2/FLAIR sequences.",
      unavailable: "MRI module unavailable on this site.",
    },
    ct: {
      labels: { Hemorrhage: "Intracranial haemorrhage", Ischemia: "Ischemic stroke (visible lesion)", Normal: "No visible lesion" },
      subtitle: "Stroke on non-contrast brain CT · three AI agents",
      dropTitle: "Drop a brain CT slice here",
      segTitle: "Lesion outline", segTag: "module 3",
      noLesion: "No outline: the model did not detect a lesion on this slice.",
      reviewSub: "The model leans towards “No visible lesion”, without enough certainty to rule a lesion out.",
      segDesc: "Green outline drawn by a second model (U-Net) trained on non-contrast CT scans annotated by radiologists (Turkish Ministry of Health, TEKNOFEST 2021). Measurements in cm assume the field of view shown. Estimate on a single 2D slice.",
      unavailable: "The CT · Stroke module is not installed on this site.",
    },
  },
};
// Bandeaux d'orientation du module AVC (scanner)
const CT_URGENCY_TXT = {
  fr: {
    Hemorrhage: ["danger", "🚨 Hémorragie intracrânienne suspectée — URGENCE : avis neurologique / neurochirurgical immédiat. Faire confirmer par un radiologue."],
    Ischemia: ["warn", "⚠️ AVC ischémique suspecté — URGENCE neurovasculaire : l'heure de début des symptômes est déterminante. Activer la filière AVC sans attendre."],
    Normal: ["info", "ℹ️ Pas de lésion visible sur cette coupe. Un AVC ischémique récent (premières heures) est souvent invisible au scanner : en présence de signes cliniques d'AVC, l'urgence demeure."],
    review: ["warn", "⚠️ Résultat incertain : une lésion ne peut pas être écartée. Relecture par un radiologue nécessaire ; en présence de signes cliniques d'AVC, l'urgence demeure."],
  },
  en: {
    Hemorrhage: ["danger", "🚨 Suspected intracranial haemorrhage — EMERGENCY: immediate neurology / neurosurgery opinion. Have it confirmed by a radiologist."],
    Ischemia: ["warn", "⚠️ Suspected ischemic stroke — STROKE EMERGENCY: the time of symptom onset is decisive. Activate the stroke pathway without delay."],
    Normal: ["info", "ℹ️ No visible lesion on this slice. A recent ischemic stroke (first hours) is often invisible on CT: with clinical signs of stroke, the emergency remains."],
    review: ["warn", "⚠️ Uncertain result: a lesion cannot be ruled out. Radiologist review needed; with clinical signs of stroke, the emergency remains."],
  },
};
const CT_URGENCY = new Proxy({}, { get: (_, k) => CT_URGENCY_TXT[I18N.lang][k] });
// Choix de décision du module AVC (le module IRM les lit dans sa fiche)
const CT_DECISIONS = {
  fr: ["Thrombolyse intraveineuse", "Thrombectomie / transfert vers un centre de thrombectomie", "Avis ou transfert neurochirurgical", "Unité neurovasculaire / hospitalisation", "Autre diagnostic (AVC écarté)", "Autre"],
  en: ["Intravenous thrombolysis", "Thrombectomy / transfer to a thrombectomy centre", "Neurosurgical opinion or transfer", "Stroke unit / admission", "Other diagnosis (stroke ruled out)", "Other"],
};

const S = {}; // état de chaque module : { session, meta, segSession, segMeta, segLoading, segUnavailable, loading, error }
for (const k of Object.keys(MODES)) S[k] = {};
let mode = "irm", sourceImage = null, last = null, seg = null;
const PROTO = {
  irm: { file: { fr: "protocols/tumeur.json", en: "protocols/tumeur.en.json" }, data: {} },
  ct: { file: { fr: "protocols/avc.json", en: "protocols/avc.en.json" }, data: {} },
};
const protoData = (m) => PROTO[m].data[I18N.lang] || null;
async function loadProto(m) {
  const lang = I18N.lang;
  PROTO[m].data[lang] = PROTO[m].data[lang] || await fetchJSON(PROTO[m].file[lang]);
  return PROTO[m].data[lang];
}
let protoKey = null, caseClosedAt = null, confirmPending = false, gateBypass = false;
// État partagé avec l'assistant (site-actions.js) : un seul objet page, une seule source de vérité.
let version = 0;          // augmente à chaque changement dont dépend la clôture du cas
let lastSummary = null;   // dernier résultat, en données simples
let imageInfo = null;     // { name, source: "sample" | "visitor" }
let lastReport = null;    // compte rendu produit à la clôture
let protoPromise = null;  // affichage en cours de la fiche « conduite à tenir »
const bump = () => { version += 1; };
// Images d'exemple (jeux de données publics) pour essayer l'outil sans examen réel
const SAMPLES = {
  "mri-glioma": { file: "samples/mri-glioma.jpg", mode: "irm", label: { fr: "IRM T1 avec contraste — exemple de gliome (jeu public)", en: "Contrast T1 MRI — glioma example (public dataset)" } },
  "ct-stroke": { file: "samples/ct-hemorrhage-avc.png", mode: "ct", label: { fr: "Scanner sans injection — exemple d'AVC (jeu public TEKNOFEST 2021)", en: "Non-contrast CT — stroke example (public TEKNOFEST 2021 dataset)" } },
  "ct-normal": { file: "samples/ct-normal.png", mode: "ct", label: { fr: "Scanner sans injection — exemple sans lésion visible (jeu public)", en: "Non-contrast CT — example with no visible lesion (public dataset)" } },
};
// Contrôle du type d'examen (IRM / scanner), exécuté avant toute analyse
const GATE = { session: null, meta: null, loading: null, unavailable: false };
const MODE_OF = { MRI: "irm", CT: "ct" };
const MODE_NAME = new Proxy({}, { get: (_, k) => ({ irm: L("une IRM", "an MRI"), ct: L("un scanner", "a CT scan") })[k] });
const TAB_NAME = new Proxy({}, { get: (_, k) => ({ irm: L("🧠 IRM · Tumeurs", "🧠 MRI · Tumours"), ct: L("⚡ Scanner · AVC", "⚡ CT · Stroke") })[k] });
const EXAM_FULL = new Proxy({}, { get: (_, k) => ({ irm: L("une IRM cérébrale", "a brain MRI"), ct: L("un scanner cérébral", "a brain CT") })[k] });
const pct = (x, d = 1) => `${(x * 100).toLocaleString(I18N.locale(), { minimumFractionDigits: d, maximumFractionDigits: d })} %`;
const num1 = (x) => x.toLocaleString(I18N.locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pctTxt = (x) => `${(Math.floor(x * 1000) / 10).toLocaleString(I18N.locale())} %`;
const M = () => ({ ...MODES[mode], ...MODES_TXT[I18N.lang][mode] });
const ST = () => S[mode];

// ---------- Chargement des modèles ----------
// Moteur ONNX hébergé avec le site (fonctionne sans CDN, utile sur une connexion limitée)
if (typeof ort !== "undefined") ort.env.wasm.wasmPaths = new URL("vendor/ort/", document.baseURI).href;
async function fetchJSON(url) {
  // « no-cache » : le navigateur revérifie à chaque visite (mises à jour visibles tout de suite)
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${L("Téléchargement impossible", "Download failed")} (${res.status}) : ${url}`);
  return res.json();
}

async function fetchWithProgress(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${L("Téléchargement impossible", "Download failed")} (${res.status}) : ${url}`);
  const total = Number(res.headers.get("content-length")) || 0;
  if (!res.body || !total) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const buf = new Uint8Array(total);
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf.set(value, received);
    received += value.length;
    onProgress(received / total);
  }
  return buf;
}

function setStatus(text, cls = "") {
  const s = $("model-status");
  s.textContent = text;
  s.className = `status ${cls}`;
}

async function loadModel(m) {
  const st = S[m], cfg = MODES[m];
  if (st.session || st.loading) return st.loading;
  st.loading = (async () => {
    try {
      st.meta = await fetchJSON(cfg.meta);
      ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
      const v = st.meta.version || st.meta.healthy_threshold || "1";
      const bytes = await fetchWithProgress(`${cfg.onnx}?v=${encodeURIComponent(v)}`, (p) => {
        if (mode === m) {
          setStatus(`${L("Chargement du modèle…", "Loading the model…")} ${Math.round(p * 100)} %`);
          $("model-bar").style.width = `${p * 100}%`;
          $("model-progress").classList.remove("done");
        }
      });
      if (mode === m) setStatus(L("Initialisation…", "Initialising…"));
      st.session = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
      st.error = null;
    } catch (e) {
      console.warn(e);
      st.error = "unavailable";
    } finally {
      st.loading = null;
      if (mode === m) refreshModeUI();
    }
  })();
  return st.loading;
}

// Les modèles (≈ 60 Mo) ne se téléchargent qu'au premier besoin : une image, un exemple
// ou une analyse. La page et l'assistant restent rapides, même sur une connexion lente.
let modelsWanted = false;
function ensureModels(m = mode) {
  modelsWanted = true;
  loadGate();
  return loadModel(m);
}

function loadGate() {
  if (GATE.session || GATE.unavailable) return Promise.resolve(GATE.session);
  if (GATE.loading) return GATE.loading;
  GATE.loading = (async () => {
    try {
      GATE.meta = await fetchJSON("model/modality_meta.json");
      const bytes = await fetchWithProgress(`model/modality.onnx?v=${encodeURIComponent(GATE.meta.version || "1")}`, () => {});
      GATE.session = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
    } catch (e) {
      console.warn("Contrôle du type d'examen indisponible :", e.message);
      GATE.unavailable = true;
    } finally {
      GATE.loading = null;
    }
    return GATE.session;
  })();
  return GATE.loading;
}

/** Renvoie { mode, conf } : type d'examen reconnu par le contrôle, ou null s'il est indisponible. */
async function checkModality(pix) {
  const g = await loadGate();
  if (!g) return null;
  const S = GATE.meta.input_size;
  const x = preprocess(pix.data, pix.width, pix.height, S, GATE.meta.mean, GATE.meta.std);
  const out = await g.run({ input: new ort.Tensor("float32", x, [1, 3, S, S]) });
  const p = softmax(out.logits.data);
  const i = p[0] >= p[1] ? 0 : 1;
  return { mode: MODE_OF[GATE.meta.classes[i]], conf: p[i] };
}

function showSwitchNotice(target, conf) {
  const d = document.createElement("div");
  d.className = "notice error";
  const t = document.createElement("p");
  t.style.margin = "0 0 0.6rem";
  t.textContent = L(`Cette image ressemble à ${MODE_NAME[target]} (contrôle du type d'examen : ${pct(conf)}), ` +
    `alors que l'onglet actif analyse ${MODE_NAME[mode]}. Aucun diagnostic n'a été produit : un modèle ne doit pas analyser un examen pour lequel il n'a pas été entraîné.`,
    `This image looks like ${MODE_NAME[target]} (exam-type check: ${pct(conf)}), while the active tab analyses ${MODE_NAME[mode]}. ` +
    `No diagnosis was produced: a model must not analyse an exam it was not trained on.`);
  const b = document.createElement("button");
  b.className = "secondary";
  b.type = "button";
  b.textContent = L(`Analyser dans l'onglet ${TAB_NAME[target]}`, `Analyse in the ${TAB_NAME[target]} tab`);
  b.addEventListener("click", async () => {
    b.disabled = true;
    switchMode(target);
    await loadModel(target);
    if (S[target].session) analyze();
  });
  // Le clinicien reste maître : il peut confirmer le type d'examen et forcer l'analyse
  const f = document.createElement("button");
  f.className = "secondary";
  f.type = "button";
  f.style.marginLeft = "0.5rem";
  f.textContent = L(`Je confirme : c'est ${MODE_NAME[mode]}, analyser ici`, `I confirm it is ${MODE_NAME[mode]}, analyse here`);
  f.addEventListener("click", () => { gateBypass = true; analyze(); });
  d.append(t, b, f);
  $("notices").appendChild(d);
}

function loadSegModel() {
  const st = ST(), cfg = M();
  if (st.segSession || st.segUnavailable) return Promise.resolve(st.segSession);
  if (st.segLoading) return st.segLoading;
  st.segLoading = (async () => {
    try {
      st.segMeta = await fetchJSON(cfg.segMeta);
      const bytes = await fetchWithProgress(`${cfg.segOnnx}?v=${encodeURIComponent(st.segMeta.version || "1")}`, (p) => {
        $("seg-status").textContent = `${L("Chargement du module de délimitation…", "Loading the outline module…")} ${Math.round(p * 100)} %`;
      });
      st.segSession = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
      return st.segSession;
    } catch (e) {
      console.warn("Module de délimitation indisponible :", e.message);
      st.segUnavailable = true;
      return null;
    } finally {
      st.segLoading = null;
    }
  })();
  return st.segLoading;
}

// ---------- Changement de module ----------
function refreshModeUI() {
  const st = ST(), cfg = M();
  document.querySelectorAll(".mode").forEach((b) => {
    const on = b.dataset.mode === mode;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", String(on));
  });
  $("subtitle").textContent = cfg.subtitle;
  $("drop-title").textContent = cfg.dropTitle;
  $("seg-title").textContent = cfg.segTitle;
  $("seg-tag").textContent = cfg.segTag;
  $("seg-desc").textContent = cfg.segDesc;
  if (st.session) {
    setStatus(L("Modèle prêt — l'analyse se fait entièrement sur votre appareil.", "Model ready — the analysis runs entirely on your device."));
    $("model-progress").classList.add("done");
    const archName = { efficientnet_v2_s: "EfficientNetV2-S", resnet50: "ResNet-50" }[st.meta.arch] || st.meta.arch;
    if (archName) $("arch-name").textContent = archName;
  } else if (st.error) {
    setStatus(cfg.unavailable, "error");
    $("model-progress").classList.add("done");
  } else if (st.loading || modelsWanted) {
    setStatus(L("Chargement du modèle…", "Loading the model…"));
  } else {
    setStatus(L("Le modèle d'analyse se télécharge quand vous choisissez une image ou un exemple.", "The analysis model downloads when you choose an image or an example."));
  }
  updateButton();
}

function switchMode(m) {
  if (m === mode || !MODES[m]) return;
  mode = m;
  last = null; seg = null; lastSummary = null; protoKey = null;
  bump();
  $("results").hidden = true;
  $("protocol").hidden = true;
  $("notices").innerHTML = "";
  if (sourceImage) drawPreview();
  refreshModeUI();
  if (modelsWanted || sourceImage) ensureModels(m);
}

// ---------- Image ----------
function updateButton() {
  $("analyze").disabled = !(ST().session && sourceImage);
}

function handleFile(file, source = "visitor") {
  if (!file || !file.type.startsWith("image/")) {
    showNotice(L("Format non reconnu. Utilisez une image PNG ou JPG.", "Unrecognised format. Use a PNG or JPG image."), "error");
    return;
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  return new Promise((resolve) => {
  img.onload = () => {
    ensureModels();
    sourceImage = img;
    imageInfo = { name: file.name, source };
    last = null;
    seg = null;
    lastSummary = null;
    protoKey = null;
    bump();
    drawPreview();
    $("results").hidden = true;
    $("protocol").hidden = true;
    $("notices").innerHTML = "";
    $("preview-wrap").hidden = false;
    $("file-name").textContent = file.name;
    updateButton();
    resolve({ ok: true });
  };
  img.onerror = () => { const msg = L("Impossible de lire cette image.", "This image cannot be read."); showNotice(msg, "error"); resolve({ ok: false, reason: msg }); };
  img.src = url;
  });
}

async function loadSample(id) {
  const smp = SAMPLES[id];
  if (!smp) return { ok: false, reason: L(`Exemple inconnu : ${id}`, `Unknown example: ${id}`), field: "id" };
  const res = await fetch(smp.file);
  if (!res.ok) return { ok: false, reason: L(`Exemple indisponible (${res.status}).`, `Example unavailable (${res.status}).`) };
  const blob = await res.blob();
  const file = new File([blob], smp.file.split("/").pop(), { type: blob.type || "image/png" });
  if (mode !== smp.mode) switchMode(smp.mode);
  return handleFile(file, "sample");
}

function getPixels(img) {
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height);
}

/** Agrandit la carte de probabilité (S×S) à la taille voulue, en douceur, puis la binarise. */
function upsampleMask(prob, S, w, h, thr) {
  const small = document.createElement("canvas");
  small.width = S; small.height = S;
  const sctx = small.getContext("2d");
  const id = sctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = Math.round(prob[i] * 255);
    id.data[4 * i] = v; id.data[4 * i + 3] = 255;
  }
  sctx.putImageData(id, 0, 0);
  const big = document.createElement("canvas");
  big.width = w; big.height = h;
  const bctx = big.getContext("2d", { willReadFrequently: true });
  bctx.imageSmoothingEnabled = true;
  bctx.imageSmoothingQuality = "high";
  bctx.drawImage(small, 0, 0, w, h);
  const d = bctx.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  const t = thr * 255;
  for (let i = 0; i < w * h; i++) mask[i] = d[4 * i] >= t ? 1 : 0;
  return filterComponents(mask, w, h); // ignore les petits fragments isolés (bruit)
}

function drawPreview() {
  const canvas = $("preview");
  const img = sourceImage;
  const maxW = canvas.parentElement.clientWidth || 512;
  const scale = Math.min(1, maxW / img.naturalWidth, 512 / img.naturalHeight);
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  if (last && $("cam-toggle").checked) {
    const k = Number($("cam-class").value);
    const [h, w] = last.camShape;
    const cam = normalizeCam(last.cam.subarray(k * h * w, (k + 1) * h * w));
    // Intensité proportionnelle à la probabilité de la classe : une classe à 2 %
    // donne une carte presque invisible (évite les « fausses » taches rouges).
    const weight = last.probs[k] / Math.max(...last.probs);
    const small = document.createElement("canvas");
    small.width = w; small.height = h;
    const sctx = small.getContext("2d");
    const id = sctx.createImageData(w, h);
    for (let i = 0; i < cam.length; i++) {
      const [r, g, b] = colormap(cam[i]);
      id.data.set([r, g, b, Math.round(255 * weight * Math.pow(cam[i], 1.2))], i * 4);
    }
    sctx.putImageData(id, 0, 0);
    ctx.globalAlpha = Number($("cam-opacity").value);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = 1;
  }

  // Contour de la lésion (modules 2 et 3)
  if (seg && seg.count > 0 && $("seg-toggle").checked) {
    const W = canvas.width, H = canvas.height;
    const mask = upsampleMask(seg.prob, seg.S, W, H, seg.thr);
    const overlay = ctx.getImageData(0, 0, W, H);
    const o = overlay.data;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!mask[i]) continue;
        const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1 ||
          !mask[i - 1] || !mask[i + 1] || !mask[i - W] || !mask[i + W];
        const p = 4 * i;
        if (edge) { o[p] = 0; o[p + 1] = 255; o[p + 2] = 120; }
        else { o[p] *= 0.75; o[p + 1] = o[p + 1] * 0.75 + 64; o[p + 2] = o[p + 2] * 0.75 + 30; }
      }
    }
    ctx.putImageData(overlay, 0, 0);
  }
}

// ---------- Inférence ----------
async function analyze() {
  const btn = $("analyze");
  const st = ST(), m = mode;
  btn.disabled = true;
  btn.textContent = L("Analyse en cours…", "Analysing…");
  $("notices").innerHTML = "";
  seg = null;
  try {
    const pix = getPixels(sourceImage);
    const { data, width, height } = pix;
    const forced = gateBypass;
    gateBypass = false;
    const gate = await checkModality(pix);
    if (m !== mode) return { ok: false, reason: L("Le module a changé pendant l'analyse.", "The module changed during the analysis.") };
    let gateWarning = null;
    if (forced && gate && gate.mode !== m) {
      gateWarning = L(`Analyse forcée par l'utilisateur : le contrôle du type d'examen indiquait ${MODE_NAME[gate.mode]} (${pct(gate.conf)}). Interprétez le résultat avec prudence.`,
        `Analysis forced by the user: the exam-type check indicated ${MODE_NAME[gate.mode]} (${pct(gate.conf)}). Interpret the result with caution.`);
    } else if (gate && gate.mode !== m && gate.conf >= 0.8) {
      $("results").hidden = true;
      $("protocol").hidden = true;
      showSwitchNotice(gate.mode, gate.conf);
      return { ok: false, field: "mode", detectedMode: gate.mode,
        reason: L(`Cette image ressemble à ${MODE_NAME[gate.mode]} (${pct(gate.conf)}) alors que l'onglet actif analyse ${MODE_NAME[m]}. Aucun diagnostic produit. Relancer avec le module "${gate.mode}" si le visiteur est d'accord.`,
          `This image looks like ${MODE_NAME[gate.mode]} (${pct(gate.conf)}) while the active tab analyses ${MODE_NAME[m]}. No diagnosis produced. Run again with module "${gate.mode}" if the visitor agrees.`) };
    }
    if (!gateWarning && gate && gate.conf < (GATE.meta.min_confidence ?? 0.9)) {
      gateWarning = L(`Type d'examen non reconnu avec certitude (${pct(gate.conf, 0)}) : vérifiez qu'il s'agit bien d'${EXAM_FULL[m]}.`,
        `Exam type not recognised with certainty (${pct(gate.conf, 0)}): check that this is ${EXAM_FULL[m]}.`);
    }
    const size = st.meta.input_size;
    const input = preprocess(data, width, height, size, st.meta.mean, st.meta.std);
    const t0 = performance.now();
    const out = await st.session.run({ input: new ort.Tensor("float32", input, [1, 3, size, size]) });
    const ms = performance.now() - t0;
    if (m !== mode) return { ok: false, reason: L("Le module a changé pendant l'analyse.", "The module changed during the analysis.") };
    const probs = softmax(out.logits.data);
    const camDims = out.cam.dims; // [1, K, h, w]
    last = { probs, cam: out.cam.data, camShape: [camDims[2], camDims[3]], ms, color: colorfulness(data), gate: forced ? { forced: true, g: gate } : gate };
    const suspect = renderResults(probs, ms, last.color);
    if (gateWarning) showNotice(gateWarning, "warn");
    await runSegmentation(pix, suspect);
    bump();
    return { ok: true };
  } catch (e) {
    console.error(e);
    const msg = `${L("Erreur pendant l'analyse", "Error during the analysis")} : ${e.message}`;
    showNotice(msg, "error");
    return { ok: false, reason: msg };
  } finally {
    btn.textContent = I18N.t("analyze");
    updateButton();
  }
}

async function runSegmentation(pix, suspect) {
  $("seg-section").hidden = false;
  $("seg-metrics").hidden = true;
  $("seg-controls").hidden = true;
  $("cam-toggle").checked = true; // Grad-CAM visible tant qu'aucun contour n'est tracé
  if (!suspect) {
    $("seg-status").textContent = M().noLesion;
    return;
  }
  $("seg-status").textContent = L("Chargement du module de délimitation…", "Loading the outline module…");
  const s = await loadSegModel();
  const segMeta = ST().segMeta;
  if (!s) {
    $("seg-status").textContent = L("Module de délimitation non disponible sur ce site.", "Outline module not available on this site.");
    return;
  }
  if (!$("fov").dataset.touched) $("fov").value = segMeta.default_fov_mm || 250;
  const Sz = segMeta.input_size;
  const x = preprocess(pix.data, pix.width, pix.height, Sz, segMeta.mean, segMeta.std);
  const out = await s.run({ input: new ort.Tensor("float32", x, [1, 3, Sz, Sz]) });
  const prob = out.prob.data;
  const thr = segMeta.threshold ?? 0.5;
  const W = pix.width, H = pix.height;
  const scale = Math.min(1, 1024 / Math.max(W, H)); // limite le calcul pour les très grandes images
  const w = Math.round(W * scale), h = Math.round(H * scale);
  const mask = upsampleMask(prob, Sz, w, h, thr);
  const { count } = maskContour(mask, w, h);                       // surface : toutes les lésions
  const main = filterComponents(Uint8Array.from(mask), w, h, 1.0, 0); // diamètre : lésion principale
  const { contour } = maskContour(main, w, h);
  seg = { prob, S: Sz, thr, count, contour, w, h, W, H, head: headFraction(pix.data) };
  if (count === 0) {
    $("seg-status").textContent = L(`Le module n'a pas délimité de zone nette sur cette coupe. Cela n'exclut pas une ${mode === "ct" ? "lésion" : "tumeur"}.`,
      `The module did not outline a clear area on this slice. This does not rule out a ${mode === "ct" ? "lesion" : "tumour"}.`);
    drawPreview();
    return;
  }
  $("seg-status").textContent = "";
  // Contour disponible : on masque Grad-CAM par défaut pour éviter de confondre
  // « ce qui a influencé le diagnostic » et « où se trouve la lésion ».
  $("cam-toggle").checked = false;
  $("seg-controls").hidden = false;
  $("seg-metrics").hidden = false;
  updateSegMetrics();
  drawPreview();
}

function segSummary() {
  if ($("seg-section").hidden) return null;
  if (!seg || !seg.count) return { outlined: false, note: $("seg-status").textContent };
  return {
    outlined: true,
    fieldOfViewMm: Number($("fov").value) || 250,
    totalArea: $("m-area").textContent,
    largestDiameter: $("m-diam").textContent,
    shareOfHeadSection: $("m-part").textContent,
    note: L("Mesures sur une seule coupe 2D ; elles supposent le champ de vue indiqué.", "Measurements on a single 2D slice; they assume the field of view shown."),
  };
}

function updateSegMetrics() {
  if (!seg || !seg.count) return;
  const fov = Math.max(50, Math.min(500, Number($("fov").value) || 250));
  const frac = seg.count / (seg.w * seg.h);            // part de l'image
  const pxmm = fov / seg.W;                              // taille d'un pixel d'origine (mm)
  const areaMm2 = frac * seg.W * seg.H * pxmm * pxmm;
  const diamMm = maxDiameter(seg.contour, (seg.W / seg.w) * pxmm, (seg.H / seg.h) * pxmm);
  $("m-area").textContent = `${num1(areaMm2 / 100)} cm²`;
  $("m-diam").textContent = `${num1(diamMm / 10)} cm`;
  $("m-part").textContent = `${num1(100 * frac / Math.max(seg.head, 1e-6))} %`;
}

function label(name) { return M().labels[name] || name; }

function setUrgency(kind, text) {
  const u = $("urgency");
  if (!text) { u.hidden = true; return; }
  u.className = `urgency ${kind}`;
  u.textContent = text;
  u.hidden = false;
}

/** Affiche le résultat ; renvoie true si une lésion est suspectée (délimitation à lancer). */
function renderResults(probs, ms, color) {
  const meta = ST().meta, cfg = M();
  const classes = meta.classes;
  const negative = meta.negative_class || cfg.negative;
  const order = probs.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]);
  const [pTop, iTop] = order[0];

  const healthyThreshold = Number(meta.healthy_threshold ?? DEFAULT_HEALTHY_THRESHOLD);
  const uncertainHealthy = classes[iTop] === negative && pTop < healthyThreshold;
  $("pred-label").style.color = uncertainHealthy ? "#f2b84b" : "";
  $("pred-conf").style.color = uncertainHealthy ? "#f2b84b" : "";

  if (uncertainHealthy) {
    $("pred-label").textContent = L("⚠️ À revoir par un radiologue", "⚠️ Review by a radiologist");
    $("pred-sub").textContent = cfg.reviewSub;
  } else {
    $("pred-label").textContent = label(classes[iTop]);
    $("pred-sub").textContent = classes[iTop];
  }
  $("pred-conf").textContent = pct(pTop);
  $("timing").textContent = `${L("Inférence locale", "Local inference")} : ${ms.toFixed(0)} ms`;

  if (mode === "ct") {
    const key = uncertainHealthy ? "review" : classes[iTop];
    const [kind, text] = CT_URGENCY[key] || [];
    setUrgency(kind, text);
    protoPromise = renderProtocol(key);
  } else {
    setUrgency(null, null);
    protoPromise = renderProtocol(uncertainHealthy ? "review" : classes[iTop]);
  }

  const list = $("probs");
  list.innerHTML = "";
  for (const [p, i] of order) {
    const row = document.createElement("div");
    row.className = "prob-row" + (i === iTop ? " top" : "");
    row.innerHTML = `<span class="prob-name">${label(classes[i])}</span>
      <span class="prob-track"><span class="prob-fill" style="width:${(p * 100).toFixed(1)}%"></span></span>
      <span class="prob-val">${(p * 100).toFixed(1)} %</span>`;
    list.appendChild(row);
  }

  const sel = $("cam-class");
  sel.innerHTML = classes.map((c, i) => `<option value="${i}">${label(c)}</option>`).join("");
  sel.value = String(iTop);

  if (uncertainHealthy) {
    showNotice(L(`Règle de sécurité : « ${label(negative)} » n'est annoncé que si sa probabilité atteint ${pctTxt(healthyThreshold)}. Ici, elle est de ${pct(pTop)} : une lésion ne peut pas être écartée. Faites relire l'examen par un radiologue.`,
      `Safety rule: “${label(negative)}” is only reported when its probability reaches ${pctTxt(healthyThreshold)}. Here it is ${pct(pTop)}: a lesion cannot be ruled out. Have the exam reviewed by a radiologist.`), "warn");
  }
  if (color > COLOR_THRESHOLD) {
    showNotice(L("Cette image est en couleur : elle ne ressemble pas à un examen d'imagerie cérébrale. Le modèle classe n'importe quelle image dans l'une de ses catégories ; ce résultat n'a probablement aucun sens.",
      "This image is in colour: it does not look like a brain imaging exam. The model puts any image into one of its classes; this result probably means nothing."), "warn");
  }
  if (pTop < LOW_CONFIDENCE || normalizedEntropy(probs) > 0.6) {
    showNotice(L("Confiance faible : le modèle hésite entre plusieurs classes. Ne tirez aucune conclusion de ce résultat.", "Low confidence: the model hesitates between several classes. Draw no conclusion from this result."), "warn");
  }
  if (mode === "ct") {
    showNotice(L("Une seule coupe est analysée : une lésion présente sur d'autres coupes du scanner peut être manquée. Examinez l'ensemble des coupes.", "Only one slice is analysed: a lesion on other slices of the scan can be missed. Review all slices."), "info");
  }

  lastSummary = {
    module: mode === "ct" ? L("Scanner · AVC", "CT · Stroke") : L("IRM · Tumeurs", "MRI · Tumours"),
    topClass: classes[iTop],
    label: uncertainHealthy ? L("À revoir par un radiologue", "Review by a radiologist") : label(classes[iTop]),
    probability: pct(pTop),
    uncertain: uncertainHealthy,
    lesionSuspected: classes[iTop] !== negative || uncertainHealthy,
    probabilities: order.map(([p, i]) => ({ label: label(classes[i]), value: pct(p) })),
    inferenceMs: Math.round(ms),
    segmentation: null,
  };
  $("results").hidden = false;
  drawPreview();
  return classes[iTop] !== negative || uncertainHealthy;
}

// ---------- Conduite à tenir + fiche de suivi (module AVC) ----------
const pad = (n) => String(n).padStart(2, "0");
const localNow = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtDur = (min) => `${Math.floor(min / 60)} h ${pad(Math.round(min % 60))}`;

function checklistItem(step, srcNames) {
  const li = document.createElement("li");
  const lab = document.createElement("label");
  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.addEventListener("change", () => li.classList.toggle("done", cb.checked));
  const span = document.createElement("span");
  span.textContent = step.texte + " ";
  const src = document.createElement("span");
  src.className = "src";
  src.textContent = srcNames[step.source] ? `[${step.source}]` : "";
  span.appendChild(src);
  lab.append(cb, span);
  li.appendChild(lab);
  return li;
}

async function renderProtocol(key) {
  const m = mode;
  let P;
  try {
    P = await loadProto(m);
  } catch (e) {
    console.warn("Fiches « conduite à tenir » indisponibles :", e.message);
    if (m === mode) $("protocol").hidden = true;
    return;
  }
  if (m !== mode) return; // l'utilisateur a changé d'onglet entre-temps
  protoKey = key;
  const neg = MODES[m].negative;
  const base = P.resultats[key === "review" ? neg : key];
  if (!base) { $("protocol").hidden = true; return; }
  if (m === "irm") {
    const text = key === "review" ? P.incertain?.bandeau : base.bandeau;
    setUrgency(key === "review" ? "warn" : (base.niveau || "info"), text || null);
  }
  document.body.dataset.mode = m;
  $("case-scan-label").textContent = m === "irm" ? L("Analyse de l'IRM", "MRI analysis") : L("Analyse du scanner", "CT analysis");
  const sel = $("case-decision");
  if (!caseClosedAt && (sel.dataset.mode !== m || sel.dataset.lang !== I18N.lang)) {
    // Même position choisie après un changement de langue (les listes FR et EN sont alignées)
    const keepIndex = sel.dataset.mode === m ? sel.selectedIndex : 0;
    const choices = P.fiche?.decisions || CT_DECISIONS[I18N.lang];
    sel.innerHTML = "";
    const empty = document.createElement("option");
    empty.value = ""; empty.textContent = L("— à renseigner —", "— to be filled in —");
    sel.appendChild(empty);
    for (const d of choices) { const o = document.createElement("option"); o.textContent = d; sel.appendChild(o); }
    sel.selectedIndex = Math.max(0, Math.min(keepIndex, sel.options.length - 1));
    sel.dataset.mode = m; sel.dataset.lang = I18N.lang;
  }
  $("proto-title").textContent = L("Conduite à tenir — repères issus des recommandations", "Next steps — pointers from the guidelines");
  const valid = P.statut === "validé" || P.statut === "valide";
  const st = $("proto-status");
  st.className = `proto-status ${valid ? "valid" : "draft"}`;
  st.textContent = valid ? L(`Validé par ${P.valide_par || "—"} (${P.date_validation || "—"})`, `Validated by ${P.valide_par || "—"} (${P.date_validation || "—"})`)
    : L(`BROUILLON v${P.version} — non validé par l'équipe médicale`, `DRAFT v${P.version} — not validated by the medical team`);
  $("proto-warning").textContent = P.avertissement;
  const names = Object.fromEntries(Object.entries(P.sources).map(([k, v]) => [k, v.nom]));
  const common = $("proto-common");
  common.innerHTML = "";
  P.commun.forEach((stp) => common.appendChild(checklistItem(stp, names)));
  $("proto-specific-title").textContent = key === "review"
    ? (P.incertain?.titre || L("Résultat incertain : traiter comme une suspicion d'AVC tant qu'une lésion n'est pas exclue", "Uncertain result: treat as suspected stroke until a lesion is ruled out"))
    : base.titre;
  const spec = $("proto-specific");
  spec.innerHTML = "";
  base.etapes.forEach((stp) => spec.appendChild(checklistItem(stp, names)));
  const srcBox = $("proto-sources");
  srcBox.innerHTML = "";
  Object.entries(P.sources).forEach(([k, v], i) => {
    if (i) srcBox.append(" · ");
    if (v.url) {
      const a = document.createElement("a");
      a.href = v.url; a.target = "_blank"; a.rel = "noopener";
      a.textContent = `[${k}] ${v.nom}`;
      srcBox.appendChild(a);
    } else {
      srcBox.append(`[${k}] ${v.nom}`);
    }
  });
  if (!$("case-scan").value) $("case-scan").value = localNow();
  $("protocol").hidden = false;
  updateDelay();
}

function updateDelay() {
  const box = $("case-delay");
  if (mode === "irm") {
    const next = $("case-next").value ? new Date(`${$("case-next").value}T00:00`) : null;
    const scanT = $("case-scan").value ? new Date($("case-scan").value) : null;
    const parts = [];
    let cls = "ok";
    if (next) {
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const days = Math.round((next - today) / 86400000);
      if (scanT && next < new Date(scanT.getFullYear(), scanT.getMonth(), scanT.getDate())) { cls = "warn"; parts.push(L("⚠️ La prochaine étape est datée avant l'IRM : vérifiez la date.", "⚠️ The next step is dated before the MRI: check the date.")); }
      else if (days > 0) parts.push(L(`Prochaine étape dans ${days} jour${days > 1 ? "s" : ""} (${next.toLocaleDateString("fr-FR")}).`, `Next step in ${days} day${days > 1 ? "s" : ""} (${next.toLocaleDateString("en-GB")}).`));
      else if (days === 0) parts.push(L("Prochaine étape prévue aujourd'hui.", "Next step planned today."));
      else if (!caseClosedAt) { cls = "warn"; parts.push(L(`⚠️ Date de la prochaine étape dépassée de ${-days} jour${-days > 1 ? "s" : ""} : vérifiez que le patient a bien été vu.`, `⚠️ Next-step date passed ${-days} day${-days > 1 ? "s" : ""} ago: check that the patient was seen.`)); }
    } else if (!caseClosedAt) {
      parts.push(L("Notez la date de la prochaine étape (réunion de concertation, consultation, IRM de contrôle) pour que le patient ne soit pas perdu de vue.", "Record the date of the next step (tumour board, consultation, control MRI) so the patient is not lost to follow-up."));
      cls = "warn";
    }
    box.className = `case-delay ${cls}`;
    box.textContent = parts.join(" ");
    box.hidden = parts.length === 0;
    return;
  }
  const onset = $("case-onset").value ? new Date($("case-onset").value) : null;
  const arrival = $("case-arrival").value ? new Date($("case-arrival").value) : null;
  const scan = $("case-scan").value ? new Date($("case-scan").value) : null;
  const ref = caseClosedAt || new Date();
  const parts = [];
  let cls = "ok";
  const now = new Date();
  if (onset && onset > now) { cls = "warn"; parts.push(L("⚠️ L'heure de début des symptômes est dans le futur : vérifiez-la.", "⚠️ The symptom onset time is in the future: check it.")); }
  if (onset && arrival && onset > arrival) { cls = "warn"; parts.push(L("⚠️ Le début des symptômes est postérieur à l'arrivée aux urgences : vérifiez les heures (AVC survenu à l'hôpital ?).", "⚠️ Symptom onset is after arrival at the emergency department: check the times (in-hospital stroke?).")); }
  if (arrival && scan && scan < arrival) { cls = "warn"; parts.push(L("⚠️ L'heure du scanner est antérieure à l'arrivée aux urgences : vérifiez les heures.", "⚠️ The scan time is before arrival at the emergency department: check the times.")); }
  if (arrival && scan && scan >= arrival) parts.push(L(`Délai arrivée → scanner : ${fmtDur((scan - arrival) / 60000)}.`, `Arrival → scan: ${fmtDur((scan - arrival) / 60000)}.`));
  if (onset && ref >= onset) {
    const min = (ref - onset) / 60000;
    parts.push(L(`Temps écoulé depuis le début des symptômes : ${fmtDur(min)}.`, `Time since symptom onset: ${fmtDur(min)}.`));
    if (protoKey && protoKey !== "Hemorrhage") {
      if (min <= 270 && cls === "ok") parts.push(L(`Dans la fenêtre standard de thrombolyse de 4 h 30 (si le patient est éligible) : il reste ${fmtDur(270 - min)}.`, `Within the standard 4 h 30 thrombolysis window (if the patient is eligible): ${fmtDur(270 - min)} left.`));
      else if (min <= 270) parts.push(L(`Dans la fenêtre de 4 h 30 (si les heures sont exactes) : il reste ${fmtDur(270 - min)}.`, `Within the 4 h 30 window (if the times are right): ${fmtDur(270 - min)} left.`));
      else if (min <= 540) { cls = "warn"; parts.push(L("Au-delà de 4 h 30 : thrombolyse seulement chez certains patients, sur critères d'imagerie avancée (jusqu'à 9 h).", "Beyond 4 h 30: thrombolysis only for selected patients, on advanced imaging criteria (up to 9 h).")); }
      else { cls = "late"; parts.push(L("Au-delà de 9 h : hors des fenêtres de thrombolyse citées. Avis neurologique pour les autres options (thrombectomie selon l'imagerie et le centre).", "Beyond 9 h: outside the thrombolysis windows cited. Neurology opinion for other options (thrombectomy depending on imaging and centre).")); }
    }
  }
  box.className = `case-delay ${cls}`;
  box.textContent = parts.join(" ");
  box.hidden = parts.length === 0;
}

/** Vérifie, sans rien changer, que le cas peut être clôturé. */
function checkFinalize({ expectedVersion, acknowledgeMismatch = false } = {}) {
  if (caseClosedAt) return { ok: false, reason: L("Le cas est déjà clôturé. Pour un nouveau patient, rechargez la page.", "The case is already closed. For a new patient, reload the page.") };
  if (!lastSummary) return { ok: false, reason: L("Aucune analyse n'a encore été faite : chargez une image et lancez l'analyse avant de clôturer.", "No analysis yet: load an image and run the analysis before closing.") };
  if (expectedVersion !== undefined && expectedVersion !== version)
    return { ok: false, field: "expectedVersion", reason: L(`La page a changé depuis la dernière lecture (version ${version}, reçue ${expectedVersion}). Relisez l'état avant de clôturer.`, `The page changed since it was last read (version ${version}, got ${expectedVersion}). Read the state again before closing.`) };
  const decision = $("case-decision").value;
  if (!decision) return { ok: false, field: "decision", reason: L("Renseignez l'orientation / décision avant de clôturer le cas.", "Fill in the decision before closing the case.") };
  const ruledOut = protoData(mode)?.fiche?.decision_ecartee || L("Autre diagnostic", "Other diagnosis");
  const mismatch = decision.startsWith(ruledOut) && protoKey && protoKey !== MODES[mode].negative;
  if (mismatch && !acknowledgeMismatch) {
    return { ok: false, field: "acknowledgeMismatch", reason: L(`L'outil suggère une lésion possible alors que la décision indique « ${mode === "irm" ? "tumeur écartée" : "AVC écarté"} ». Ne clôturer que si c'est bien la décision médicale (acknowledgeMismatch = true).`,
      `The tool suggests a possible lesion while the decision says “${mode === "irm" ? "tumour ruled out" : "stroke ruled out"}”. Close only if this is the medical decision (acknowledgeMismatch = true).`) };
  }
  return { ok: true, decision, mismatch: Boolean(mismatch), caseSheet: caseSheet(), result: lastSummary };
}

/** Clôture le cas et télécharge le compte rendu. Opération irréversible. */
function finalizeCase(args = {}) {
  const check = checkFinalize(args);
  if (!check.ok) return check;
  caseClosedAt = new Date();
  ["case-id", "case-onset", "case-arrival", "case-scan", "case-next", "case-decision", "case-notes"].forEach((id) => { $(id).disabled = true; });
  $("case-close").disabled = true;
  const msg = $("case-closed");
  msg.hidden = false;
  msg.textContent = L(`Cas clôturé le ${caseClosedAt.toLocaleString("fr-FR")} — décision : ${check.decision}. Le compte rendu a été téléchargé. Pour un nouveau patient, rechargez la page.`,
    `Case closed on ${caseClosedAt.toLocaleString("en-GB")} — decision: ${check.decision}. The report was downloaded. For a new patient, reload the page.`);
  updateDelay();
  bump();
  lastReport = buildReport(check);
  downloadReport(lastReport);
  return { ok: true, closedAt: caseClosedAt.toLocaleString(I18N.locale()), decision: check.decision, reportFile: lastReport.fileName };
}

function closeCase() {
  const msg = $("case-closed");
  const res = finalizeCase({ acknowledgeMismatch: confirmPending });
  if (!res.ok) {
    if (res.field === "acknowledgeMismatch") confirmPending = true;
    msg.hidden = false;
    msg.textContent = res.field === "acknowledgeMismatch"
      ? `⚠️ ${res.reason.replace(/ \(acknowledgeMismatch = true\)/, "")} ${L("Cliquez de nouveau sur « Clôturer le cas » pour confirmer.", "Click “Close the case” again to confirm.")}`
      : res.reason;
  }
}

function caseSheet() {
  const v = (id) => $(id).value || null;
  return {
    caseId: v("case-id"), symptomOnset: mode === "ct" ? v("case-onset") : undefined,
    arrival: mode === "ct" ? v("case-arrival") : undefined, scanTime: v("case-scan"),
    nextStep: mode === "irm" ? v("case-next") : undefined, decision: v("case-decision"),
    decisionChoices: [...$("case-decision").options].map((o) => o.value).filter(Boolean),
    notes: v("case-notes"), timing: $("case-delay").hidden ? null : $("case-delay").textContent,
  };
}

function buildReport(check) {
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const r = check.result, cs = check.caseSheet, segm = segSummary();
  const stamp = localNow().replace(/[:T]/g, "-");
  const loc = I18N.locale();
  const rows = [
    [L("Module", "Module"), r.module], [L("Image", "Image"), imageInfo ? `${imageInfo.name}${imageInfo.source === "sample" ? L(" (exemple)", " (example)") : ""}` : "—"],
    [L("Résultat", "Result"), `${r.label} (${r.probability})`],
    [L("Probabilités", "Probabilities"), r.probabilities.map((x) => `${x.label} ${x.value}`).join(" · ")],
    [L("Délimitation", "Outline"), segm?.outlined ? L(`${segm.totalArea}, plus grand diamètre ${segm.largestDiameter} (champ de vue ${segm.fieldOfViewMm} mm)`, `${segm.totalArea}, largest diameter ${segm.largestDiameter} (field of view ${segm.fieldOfViewMm} mm)`) : (segm?.note || "—")],
    [L("N° de dossier", "Case number"), cs.caseId || "—"], [L("Début des symptômes", "Symptom onset"), cs.symptomOnset ?? undefined], [L("Arrivée", "Arrival"), cs.arrival ?? undefined],
    [L("Analyse", "Analysis"), cs.scanTime || "—"], [L("Prochaine étape", "Next step"), cs.nextStep ?? undefined], [L("Délais", "Timing"), cs.timing || "—"],
    [L("Décision", "Decision"), check.decision + (check.mismatch ? L(" (confirmée malgré la suggestion de l'outil)", " (confirmed despite the tool's suggestion)") : "")],
    [L("Observations", "Notes"), cs.notes || "—"], [L("Clôturé le", "Closed on"), caseClosedAt.toLocaleString(loc)],
  ].filter(([, v]) => v !== undefined).map(([k, v]) => [k, v ?? "—"]);
  const html = `<!DOCTYPE html><html lang="${I18N.lang}"><meta charset="utf-8"><title>${L("Compte rendu", "Report")} Neuro-triage ${esc(stamp)}</title>
<style>body{font:14px system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem}th{text-align:left;padding:4px 12px 4px 0;vertical-align:top}td{padding:4px 0}</style>
<h1>${L("Compte rendu — Neuro-triage", "Report — Neuro-triage")}</h1><table>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>
<p><em>${L("Prototype de recherche : aide au tri, ne remplace pas l'avis d'un radiologue ou d'un neurologue. Une seule coupe 2D analysée.", "Research prototype: a triage aid that does not replace a radiologist's or neurologist's opinion. A single 2D slice was analysed.")}</em></p></html>`;
  return { fileName: `neuro-triage-${L("compte-rendu", "report")}-${stamp}.html`, html };
}

function downloadReport(rep) {
  try {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([rep.html], { type: "text/html" }));
    a.download = rep.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (e) { console.warn("Téléchargement du compte rendu impossible :", e); }
}

function showNotice(text, kind = "warn") {
  const d = document.createElement("div");
  d.className = `notice ${kind}`;
  d.textContent = text;
  $("notices").appendChild(d);
}

// ---------- Objet page partagé avec l'assistant ----------
function protocolSummary(m = mode, key = protoKey) {
  const P = protoData(m);
  if (!P || !key) return null;
  const base = P.resultats[key === "review" ? MODES[m].negative : key];
  if (!base) return null;
  const txt = (stp) => `${stp.texte}${stp.source ? ` [${stp.source}]` : ""}`;
  return {
    module: m === "ct" ? L("Scanner · AVC", "CT · Stroke") : L("IRM · Tumeurs", "MRI · Tumours"), result: key, language: I18N.lang,
    status: (P.statut === "validé" || P.statut === "valide") ? L(`Validé par ${P.valide_par}`, `Validated by ${P.valide_par}`) : L(`Brouillon v${P.version}, non validé par l'équipe médicale`, `Draft v${P.version}, not validated by the medical team`),
    warning: P.avertissement,
    banner: key === "review" ? (P.incertain?.bandeau || CT_URGENCY.review?.[1]) : (base.bandeau || CT_URGENCY[key]?.[1] || null),
    forAllPatients: P.commun.map(txt),
    title: key === "review" ? (P.incertain?.titre || L("Résultat incertain : traiter comme une suspicion tant qu'une lésion n'est pas exclue", "Uncertain result: treat as suspected until a lesion is ruled out")) : base.titre,
    steps: base.etapes.map(txt),
    sources: Object.entries(P.sources).map(([k, v]) => ({ id: k, name: v.nom, url: v.url || null })),
  };
}

function modelStatus(m) {
  const st = S[m];
  return st.session ? L("prêt", "ready") : st.error ? MODES_TXT[I18N.lang][m].unavailable : L("en chargement", "loading");
}

const page = {
  getState() {
    const d = new Date();
    return {
      language: I18N.lang,
      today: `${localNow().slice(0, 10)} (${d.toLocaleDateString(I18N.locale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" })})`,
      now: localNow(),
      version,
      activeModule: mode, activeModuleName: TAB_NAME[mode],
      models: { irm: modelStatus("irm"), ct: modelStatus("ct") },
      image: imageInfo ? { ...imageInfo } : null,
      samples: Object.entries(SAMPLES).map(([id, v]) => ({ id, module: v.mode, label: v.label[I18N.lang] })),
      result: lastSummary ? { ...lastSummary, segmentation: segSummary(), urgency: $("urgency").hidden ? null : $("urgency").textContent } : null,
      notices: [...$("notices").children].map((n) => n.firstChild?.textContent || n.textContent),
      protocolAvailable: Boolean(protocolSummary()),
      caseSheet: caseSheet(),
      caseClosedAt: caseClosedAt ? caseClosedAt.toLocaleString(I18N.locale()) : null,
      report: lastReport ? lastReport.fileName : null,
    };
  },
  sampleIds: () => Object.keys(SAMPLES),
  async loadSample(id) {
    if (caseClosedAt) return { ok: false, reason: L("Le cas est clôturé. Pour un nouveau patient, rechargez la page.", "The case is closed. For a new patient, reload the page.") };
    const r = await loadSample(id);
    return r.ok ? page.getState() : r;
  },
  async runTriage({ module: m } = {}) {
    if (caseClosedAt) return { ok: false, reason: L("Le cas est clôturé. Pour un nouveau patient, rechargez la page.", "The case is closed. For a new patient, reload the page.") };
    if (m && !MODES[m]) return { ok: false, field: "module", reason: L(`Module inconnu : ${m}`, `Unknown module: ${m}`) };
    if (!sourceImage) return { ok: false, field: "image", reason: L("Aucune image chargée. Le visiteur doit déposer une image sur la page, ou choisir un exemple.", "No image loaded. The visitor must drop an image on the page, or choose an example.") };
    if (m && m !== mode) switchMode(m);
    await ensureModels(mode);
    if (!ST().session) return { ok: false, reason: M().unavailable };
    const r = await analyze();
    if (!r || !r.ok) return r || { ok: false, reason: L("Analyse interrompue.", "Analysis interrupted.") };
    if (protoPromise) await protoPromise; // fiche « conduite à tenir » affichée
    return page.getState();
  },
  async getProtocol({ module: m = mode, result } = {}) {
    if (!MODES[m]) return { ok: false, field: "module", reason: L(`Module inconnu : ${m}`, `Unknown module: ${m}`) };
    let P;
    try { P = await loadProto(m); }
    catch (e) { return { ok: false, reason: L("Fiches « conduite à tenir » indisponibles.", "Next-steps sheets unavailable.") }; }
    const keys = [...Object.keys(P.resultats), "review"];
    const key = result || (m === mode ? protoKey : null);
    if (!key) return { ok: false, field: "result", reason: L("Aucun résultat : précisez le résultat voulu, ou lancez d'abord l'analyse.", "No result: name the result you want, or run the analysis first."), results: keys };
    const sum = protocolSummary(m, key);
    return sum || { ok: false, field: "result", reason: L(`Pas de fiche pour « ${key} » dans ce module.`, `No sheet for “${key}” in this module.`), results: keys };
  },
  fillCaseSheet(args) {
    args = { ...args };
    // Heures relatives (« il y a deux heures ») : la page calcule l'heure locale elle-même
    const ago = (min) => { const d = new Date(Date.now() - min * 60000); const p2 = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`; };
    for (const [rel, abs] of [["symptomOnsetMinutesAgo", "symptomOnset"], ["arrivalMinutesAgo", "arrival"]]) {
      if (args[rel] !== undefined) {
        const n = Number(args[rel]);
        if (!Number.isFinite(n) || n < 0) return { ok: false, field: rel, reason: L(`${rel} doit être un nombre de minutes positif.`, `${rel} must be a positive number of minutes.`) };
        args[abs] = ago(n);
        delete args[rel];
      }
    }
    if (caseClosedAt) return { ok: false, reason: L("Le cas est clôturé : la fiche ne peut plus être modifiée.", "The case is closed: the sheet can no longer be changed.") };
    if (mode === "irm" && (args.symptomOnset || args.arrival)) {
      return { ok: false, field: "symptomOnset", reason: L("Les heures de début des symptômes et d'arrivée, et la fenêtre de thrombolyse, concernent le module Scanner · AVC. Le module actif est l'IRM (tumeurs) : pour un AVC, analysez un scanner.", "Symptom onset, arrival and the thrombolysis window belong to the CT · Stroke module. The active module is MRI (tumours): for a stroke, analyse a CT scan.") };
    }
    const map = { caseId: "case-id", symptomOnset: "case-onset", arrival: "case-arrival", scanTime: "case-scan", nextStep: "case-next", decision: "case-decision", notes: "case-notes" };
    if (args.decision !== undefined && args.decision !== "" && ![...$("case-decision").options].some((o) => o.value === args.decision)) {
      return { ok: false, field: "decision", reason: L(`Décision non proposée sur la fiche. Choix possibles : ${caseSheet().decisionChoices.join(" ; ")}`, `This decision is not offered on the sheet. Choices: ${caseSheet().decisionChoices.join("; ")}`) };
    }
    for (const k of ["symptomOnset", "arrival", "scanTime"]) {
      if (args[k] && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(args[k])) return { ok: false, field: k, reason: L(`${k} doit être au format AAAA-MM-JJTHH:MM.`, `${k} must be YYYY-MM-DDTHH:MM.`) };
    }
    if (args.nextStep && !/^\d{4}-\d{2}-\d{2}$/.test(args.nextStep)) return { ok: false, field: "nextStep", reason: L("nextStep doit être au format AAAA-MM-JJ.", "nextStep must be YYYY-MM-DD.") };
    for (const [k, id] of Object.entries(map)) if (args[k] !== undefined) $(id).value = args[k];
    confirmPending = false; $("case-closed").hidden = true;
    updateDelay();
    bump();
    return page.getState();
  },
  checkFinalize: (args) => checkFinalize(args),
  finalizeCase: (args) => finalizeCase(args),
};

export class App {
  static page = page;
}

// ---------- Événements ----------
const drop = $("drop");
$("file").addEventListener("change", (e) => handleFile(e.target.files[0]));
["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", (e) => handleFile(e.dataTransfer.files[0]));
window.addEventListener("paste", (e) => {
  const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith("image/"));
  if (f) handleFile(f);
});
$("analyze").addEventListener("click", analyze);
["cam-toggle", "cam-class", "cam-opacity", "seg-toggle"].forEach((id) => $(id).addEventListener("input", drawPreview));
$("fov").addEventListener("input", () => { $("fov").dataset.touched = "1"; updateSegMetrics(); });
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => switchMode(b.dataset.mode)));
["case-onset", "case-arrival", "case-scan", "case-next"].forEach((id) => $(id).addEventListener("input", updateDelay));
["case-id", "case-onset", "case-arrival", "case-scan", "case-next", "case-decision", "case-notes"].forEach((id) => $(id).addEventListener("input", bump));
document.querySelectorAll("[data-sample]").forEach((b) => b.addEventListener("click", () => loadSample(b.dataset.sample)));
$("case-print").addEventListener("click", () => window.print());
$("case-close").addEventListener("click", closeCase);
$("case-decision").addEventListener("change", () => { confirmPending = false; $("case-closed").hidden = true; });
setInterval(() => { if (!$("protocol").hidden && !caseClosedAt) updateDelay(); }, 30000);
window.addEventListener("resize", () => sourceImage && drawPreview());

// ---------- Langue (FR / EN) ----------
function gateWarningText(gs, m) {
  if (!gs) return null;
  if (gs.forced && gs.g && gs.g.mode !== m) return L(`Analyse forcée par l'utilisateur : le contrôle du type d'examen indiquait ${MODE_NAME[gs.g.mode]} (${pct(gs.g.conf)}). Interprétez le résultat avec prudence.`,
    `Analysis forced by the user: the exam-type check indicated ${MODE_NAME[gs.g.mode]} (${pct(gs.g.conf)}). Interpret the result with caution.`);
  if (!gs.forced && gs.conf < (GATE.meta?.min_confidence ?? 0.9)) return L(`Type d'examen non reconnu avec certitude (${pct(gs.conf, 0)}) : vérifiez qu'il s'agit bien d'${EXAM_FULL[m]}.`,
    `Exam type not recognised with certainty (${pct(gs.conf, 0)}): check that this is ${EXAM_FULL[m]}.`);
  return null;
}

I18N.onChange(() => {
  refreshModeUI();
  if (!$("analyze").disabled || sourceImage) $("analyze").textContent = I18N.t("analyze");
  if (last && lastSummary) {
    const segBefore = lastSummary.segmentation;
    $("notices").innerHTML = "";
    renderResults(last.probs, last.ms, last.color);
    const gw = gateWarningText(last.gate, mode);
    if (gw) showNotice(gw, "warn");
    lastSummary.segmentation = segBefore;
    if (seg && seg.count === 0) $("seg-status").textContent = L(`Le module n'a pas délimité de zone nette sur cette coupe. Cela n'exclut pas une ${mode === "ct" ? "lésion" : "tumeur"}.`, `The module did not outline a clear area on this slice. This does not rule out a ${mode === "ct" ? "lesion" : "tumour"}.`);
    else if (!seg && !$("seg-section").hidden) $("seg-status").textContent = M().noLesion;
    if (seg && seg.count) { $("cam-toggle").checked = false; drawPreview(); }
  }
  updateSegMetrics();
  updateDelay();
});
document.querySelectorAll("[data-lang-btn]").forEach((b) => b.addEventListener("click", () => I18N.setLang(b.dataset.langBtn)));
I18N.apply();

// Ouverture directe sur un module : …/#scanner ou …/#irm
if (/scanner|ct|avc/i.test(location.hash)) mode = "ct";
refreshModeUI();
