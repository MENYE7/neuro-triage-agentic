// Bilingual FR/EN text for Neuro-triage Agentic.
// The visitor's choice is kept in localStorage; the default follows the browser language.
// Static page text uses data-i18n="key" (textContent), data-i18n-html="key" (trusted
// markup written here) or data-i18n-attr="attr:key;attr:key".

const STORE_KEY = "nt-lang";

function initialLang() {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved === "fr" || saved === "en") return saved;
  } catch { /* storage can be unavailable */ }
  if (typeof location !== "undefined" && /[?&]lang=en\b/.test(location.search)) return "en";
  if (typeof location !== "undefined" && /[?&]lang=fr\b/.test(location.search)) return "fr";
  const nav = (typeof navigator !== "undefined" && navigator.language) || "fr";
  return /^fr\b/i.test(nav) ? "fr" : "en";
}

export class I18N {
  static lang = initialLang();
  static dict = { fr: {}, en: {} };
  static listeners = new Set();

  /** Add translations: I18N.add({ key: { fr, en } }). */
  static add(entries) {
    for (const [k, v] of Object.entries(entries)) {
      I18N.dict.fr[k] = v.fr;
      I18N.dict.en[k] = v.en;
    }
  }

  /** Translate a key, filling {name} placeholders. Missing keys fall back to French. */
  static t(key, vars = {}) {
    let s = I18N.dict[I18N.lang][key] ?? I18N.dict.fr[key] ?? key;
    if (typeof s === "function") return s(vars);
    return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  }

  /** Pick between two inline strings by the current language. */
  static pick(fr, en) { return I18N.lang === "en" ? en : fr; }

  static locale() { return I18N.lang === "en" ? "en-GB" : "fr-FR"; }

  static setLang(lang) {
    if (lang !== "fr" && lang !== "en") return;
    I18N.lang = lang;
    try { localStorage.setItem(STORE_KEY, lang); } catch { /* ignore */ }
    I18N.apply();
    for (const fn of I18N.listeners) {
      try { fn(lang); } catch (e) { console.error(e); }
    }
  }

  static onChange(fn) { I18N.listeners.add(fn); }

  /** Translate the static page text. */
  static apply(root = typeof document !== "undefined" ? document : null) {
    if (!root || !root.querySelectorAll) return;
    if (root.documentElement) root.documentElement.lang = I18N.lang;
    root.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = I18N.t(el.dataset.i18n); });
    root.querySelectorAll("[data-i18n-html]").forEach((el) => { el.innerHTML = I18N.t(el.dataset.i18nHtml); });
    root.querySelectorAll("[data-i18n-attr]").forEach((el) => {
      for (const pair of el.dataset.i18nAttr.split(";")) {
        const [attr, key] = pair.split(":");
        if (attr && key) el.setAttribute(attr.trim(), I18N.t(key.trim()));
      }
    });
    root.querySelectorAll("[data-lang-btn]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.langBtn === I18N.lang));
    });
  }
}
