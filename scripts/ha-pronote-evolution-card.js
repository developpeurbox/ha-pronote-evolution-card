/*! ha-pronote-evolution-card v0.1.0 - bundle généré par scripts/build.mjs, ne pas modifier à la main */

/* ===== pronote-evolution-absences-retards-card.js ===== */
(() => {
/*
 * pronote-evolution-absences-retards-card.js
 * Carte Home Assistant : absences et retards Pronote (hass-pronote)
 *
 * Ressource : /hacsfiles/ha-pronote-evolution-card/ha-pronote-evolution-card.js (type: module)
 *
 * Exemple :
 *   type: custom:pronote-evolution-absences-retards-card
 *   child: pronote_nom_prenom        # ou entity: sensor.pronote_nom_prenom_absences_trimestre_1
 *   default_period: all               # all | current | trimestre_1 | semestre_1 ...
 *   title: Absences et retards        # optionnel
 *   show_version: false               # optionnel, true = affiche la version
 */

const CARD_VERSION = "0.1.0";

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// "2026-11-20T08:00:00" -> { d: "20/11", t: "08h00", ts: number }
function parseDate(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return { d: "?", t: "", ts: 0 };
  return {
    d: `${+m[3]}/${+m[2]}`,
    t: `${m[4]}h${m[5]}`,
    ts: new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime(),
  };
}

// "2 Probleme de transport" -> "Probleme de transport"
const cleanReason = (r) => String(r || "").replace(/^\d+\s+/, "").trim() || "–";

function periodLabel(key) {
  const m = String(key).match(/^(trimestre|semestre)_(\d+)$/);
  if (m) return (m[1] === "trimestre" ? "T" : "S") + m[2];
  return key === "current" ? "Actuel" : key;
}

class PronoteAbsencesCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._period = null;
    this._sig = null;
  }

  static getConfigElement() {
    return document.createElement("pronote-evolution-absences-retards-card-editor");
  }

  static getStubConfig() {
    return { child: "pronote_nom_prenom", default_period: "all" };
  }

  setConfig(config) {
    if (!config.child && !config.entity) {
      throw new Error("Indiquer 'child' (ex. pronote_nom_prenom) ou 'entity'");
    }
    this._config = { show_version: false, default_period: "all", ...config };
    this._child =
      config.child ||
      config.entity.replace(/^sensor\./, "").replace(/_(absences|delays)(_.+)?$/, "");
    this._period = null;
    this._sig = null;
    if (this._hass) this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    const sig = this._signature();
    if (sig !== this._sig) {
      this._sig = sig;
      this._render();
    }
  }

  getCardSize() {
    return 5;
  }

  _re() {
    return new RegExp(`^sensor\\.${reEsc(this._child)}_(absences|delays)(?:_(.+))?$`);
  }

  _signature() {
    const re = this._re();
    return Object.keys(this._hass.states)
      .filter((id) => re.test(id))
      .map((id) => id + this._hass.states[id].last_updated)
      .join("|");
  }

  // Regroupe tous les capteurs absences/retards par période
  _collect() {
    const re = this._re();
    const periods = {};
    for (const [id, st] of Object.entries(this._hass.states)) {
      const m = id.match(re);
      if (!m) continue;
      const a = st.attributes || {};
      const key = a.period_key || m[2] || "current";
      const p = (periods[key] = periods[key] || { key, current: false, items: new Map() });
      if (a.is_current_period) p.current = true;

      for (const x of a.absences || []) {
        const f = parseDate(x.from);
        p.items.set("a" + x.from, {
          type: "abs",
          ts: f.ts,
          d: f.d,
          t: f.t,
          dur: x.days > 0 ? `<b>${esc(x.days)}</b> <small>j</small>` : `<b>${esc(x.hours || "–")}</b>`,
          motif: cleanReason(x.reason),
          just: !!x.justified,
        });
      }
      for (const x of a.delays || []) {
        const f = parseDate(x.date);
        p.items.set("d" + x.date, {
          type: "delay",
          ts: f.ts,
          d: f.d,
          t: f.t,
          dur: `<b>${esc(x.minutes)}</b> <small>min</small>`,
          motif: cleanReason(x.reasons),
          just: !!x.justified,
        });
      }
    }
    return periods;
  }

  _render() {
    const periods = this._collect();
    const keys = Object.keys(periods).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    // Période sélectionnée
    if (this._period === null) {
      const dp = this._config.default_period;
      if (dp === "current") {
        const cur = keys.find((k) => periods[k].current);
        this._period = cur || "all";
      } else {
        this._period = dp || "all";
      }
    }
    if (this._period !== "all" && !periods[this._period]) this._period = "all";

    // Éléments à afficher
    const merged = new Map();
    for (const k of this._period === "all" ? keys : [this._period]) {
      for (const [id, it] of periods[k].items) merged.set(id, it);
    }
    const items = [...merged.values()].sort((a, b) => b.ts - a.ts);
    const nAbs = items.filter((i) => i.type === "abs").length;
    const nDelay = items.length - nAbs;

    const title = this._config.title || "Absences et retards";

    const segs = [...keys.map((k) => [k, periodLabel(k)]), ["all", "Tout"]]
      .map(
        ([k, l]) =>
          `<button class="seg${this._period === k ? " on" : ""}" data-p="${esc(k)}">${esc(l)}</button>`
      )
      .join("");

    const rows = items.length
      ? items
          .map(
            (i) => `
        <div class="row">
          <ha-icon class="ico" icon="${i.type === "abs" ? "mdi:account-off" : "mdi:clock-alert"}"></ha-icon>
          <span class="date"><b>${esc(i.d)}</b> ${esc(i.t)}</span>
          <span class="dur">${i.dur}</span>
          <span class="motif">${esc(i.motif)}</span>
          <span class="just"><span class="pill ${i.just ? "ok" : "ko"}">${i.just ? "oui" : "non"}</span></span>
        </div>`
          )
          .join("")
      : `<div class="empty">Aucune absence ni retard</div>`;

    const footer = items.length
      ? `${nAbs} abs. · ${nDelay} retard${nDelay > 1 ? "s" : ""}`
      : "";

    this.shadowRoot.innerHTML = `
      <style>
        :host { display:block; }
        ha-card {
          padding: 14px 16px 10px;
          color: var(--primary-text-color);
          overflow: hidden;
        }
        .head { display:flex; align-items:center; gap:10px; margin-bottom:10px; }
        .head ha-icon { --mdc-icon-size:26px; color: var(--secondary-text-color); }
        .title { font-size:1.1em; font-weight:700; flex:1; min-width:0;
                 white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .segs { display:flex; gap:2px; padding:3px; border-radius:10px;
                background: rgba(127,127,127,.18); }
        .seg { border:0; background:transparent; color: var(--secondary-text-color);
               font: inherit; font-size:.85em; font-weight:600; padding:4px 11px;
               border-radius:8px; cursor:pointer; }
        .seg.on { background: rgba(127,127,127,.38); color: var(--primary-text-color); }
        .cols, .row { display:grid; grid-template-columns: 22px 92px 62px 1fr 46px;
                      align-items:center; column-gap:8px; }
        .cols { font-size:.68em; letter-spacing:.08em; color: var(--secondary-text-color);
                font-weight:600; padding:6px 0; }
        .cols .r, .row .just { text-align:right; }
        .row { padding:10px 0; border-top:1px solid rgba(127,127,127,.22); font-size:.92em; }
        .ico { --mdc-icon-size:18px; color: var(--secondary-text-color); }
        .date b { font-weight:700; }
        .date { white-space:nowrap; }
        .dur b { font-weight:700; }
        .dur small { color: var(--secondary-text-color); font-size:.78em; }
        .motif { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .just { display:flex; justify-content:flex-end; }
        .pill { font-size:.78em; font-weight:600; padding:2px 10px; border-radius:999px; }
        .pill.ok { background: rgba(76,175,80,.22); color: var(--success-color, #4caf50); }
        .pill.ko { background: rgba(255,152,0,.22); color: var(--warning-color, #ff9800); }
        .empty { text-align:center; padding:18px 0; color: var(--secondary-text-color);
                 border-top:1px solid rgba(127,127,127,.22); }
        .foot { text-align:center; font-size:.82em; color: var(--secondary-text-color);
                border-top:1px solid rgba(127,127,127,.22); padding-top:8px; }
        .ver { text-align:right; font-size:.68em; opacity:.5; margin-top:4px; }
      </style>
      <ha-card>
        <div class="head">
          <ha-icon icon="mdi:account-clock"></ha-icon>
          <div class="title">${esc(title)}</div>
          <div class="segs">${segs}</div>
        </div>
        <div class="cols">
          <span></span><span>DATE</span><span>DURÉE</span><span>MOTIF</span><span class="r">JUSTIF</span>
        </div>
        ${rows}
        ${footer ? `<div class="foot">${footer}</div>` : ""}
        ${this._config.show_version === true ? `<div class="ver">v${CARD_VERSION}</div>` : ""}
      </ha-card>`;

    this.shadowRoot.querySelectorAll(".seg").forEach((b) =>
      b.addEventListener("click", () => {
        this._period = b.dataset.p;
        this._render();
      })
    );
  }
}

/* ---------- Éditeur visuel ---------- */
class PronoteAbsencesCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = config;
    this._build();
  }
  set hass(h) {
    this._hass = h;
    if (this._form) this._form.hass = h;
  }
  _build() {
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) =>
        ({
          child: "Enfant (préfixe des capteurs, ex. pronote_nom_prenom)",
          title: "Titre",
          default_period: "Période par défaut (all, current, trimestre_1…)",
          show_version: "Afficher la version",
        }[s.name] || s.name);
      this._form.schema = [
        { name: "child", selector: { text: {} } },
        { name: "title", selector: { text: {} } },
        { name: "default_period", selector: { text: {} } },
        { name: "show_version", selector: { boolean: {} } },
      ];
      this._form.addEventListener("value-changed", (ev) =>
        this.dispatchEvent(
          new CustomEvent("config-changed", { detail: { config: ev.detail.value }, bubbles: true, composed: true })
        )
      );
      this.appendChild(this._form);
    }
    this._form.hass = this._hass;
    this._form.data = { show_version: false, default_period: "all", ...this._config };
  }
}

customElements.define("pronote-evolution-absences-retards-card", PronoteAbsencesCard);
customElements.define("pronote-evolution-absences-retards-card-editor", PronoteAbsencesCardEditor);

window.customCards = window.customCards || [];
window.customCards.push({
  type: "pronote-evolution-absences-retards-card",
  name: "Pronote – Absences et retards",
  description: "Absences et retards Pronote par période (T1, T2, Tout)",
});

console.info(`%c PRONOTE-EVOLUTION-ABSENCES-RETARDS-CARD %c v${CARD_VERSION} `, "background:#5b8def;color:#fff", "background:#333;color:#fff");
})();

/* ===== pronote-evolution-devoirs-card.js ===== */
(() => {
/**
 * pronote-evolution-devoirs-card.js
 * Carte "Devoirs à faire" pour l'intégration hass-pronote.
 * Reprise en JS de la carte vertical-stack-in-card + button-card,
 * avec une case à cocher pour afficher tous les devoirs.
 * Un clic sur un devoir ouvre une popup avec le texte complet et les pièces jointes.
 *
 * Ressource : /hacsfiles/ha-pronote-evolution-card/ha-pronote-evolution-card.js (type: module)
 *
 * Exemple :
 *   type: custom:pronote-evolution-devoirs-card
 *   entity: sensor.pronote_nom_prenom_homework
 *   title: Devoirs à faire      # optionnel
 *   max_days: 4                 # optionnel, nb de jours affichés (case décochée)
 *   show_all: false             # optionnel, état initial de la case
 *   show_version: false         # optionnel, true = affiche la version en bas de la carte
 */

const PHC_VERSION = '0.1.0';

console.info(
  `%c PRONOTE-EVOLUTION-DEVOIRS-CARD %c v${PHC_VERSION} `,
  'color:#fff;background:#03a9f4;font-weight:bold;padding:2px 4px;border-radius:3px 0 0 3px;',
  'color:#03a9f4;background:#222;font-weight:bold;padding:2px 4px;border-radius:0 3px 3px 0;'
);

class PronoteHomeworkCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._hass = null;
    this._config = null;
    this._showAll = false;
    this._visible = [];
    this._popup = null;
    this._onKey = (ev) => {
      if (ev.key === 'Escape') this._closePopup();
    };
  }

  disconnectedCallback() {
    this._closePopup();
  }

  setConfig(config) {
    if (!config || !config.entity) {
      throw new Error("L'option 'entity' est obligatoire");
    }
    this._config = {
      title: 'Devoirs à faire',
      icon: 'mdi:notebook-edit',
      max_days: 4,
      show_all: false,
      ...config,
    };
    let stored = null;
    try {
      stored = localStorage.getItem(this._storageKey());
    } catch (e) { /* ignore */ }
    this._showAll = stored !== null ? stored === '1' : !!this._config.show_all;
    this._render();
  }

  set hass(hass) {
    const prev = this._hass && this._config ? this._hass.states[this._config.entity] : undefined;
    this._hass = hass;
    const cur = this._config ? hass.states[this._config.entity] : undefined;
    if (prev !== cur || !this._rendered) this._render();
  }

  getCardSize() {
    return 4;
  }

  getGridOptions() {
    return { columns: 12, rows: 'auto' };
  }

  static getStubConfig() {
    return { entity: 'sensor.pronote_xxx_homework' };
  }

  _storageKey() {
    return `phc-show-all-${this._config.entity}`;
  }

  _esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  _cap(s) {
    return String(s)
      .toLowerCase()
      .replace(/(^|[\s\-&.])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
  }

  _todayStr() {
    const t = new Date();
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  }

  _homework() {
    const st = this._hass && this._hass.states[this._config.entity];
    const raw = (st && st.attributes && st.attributes.homework) || [];
    const seen = new Set();
    return raw.filter((h) => {
      const k = h.date + h.subject + h.description;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  // Échappe puis transforme les URL en liens cliquables
  _linkify(text) {
    return this._esc(text).replace(/(https?:\/\/[^\s<]+)/g, (m) => {
      const trail = (m.match(/[.,;:!?)\]]+$/) || [''])[0];
      const url = trail ? m.slice(0, -trail.length) : m;
      return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${trail}`;
    });
  }

  _closePopup() {
    if (this._popup) {
      this._popup.remove();
      this._popup = null;
    }
    document.removeEventListener('keydown', this._onKey);
  }

  _openPopup(h) {
    this._closePopup();

    const color = this._esc(h.background_color || '#888');
    const lbl = new Date(h.date + 'T12:00').toLocaleDateString('fr-FR', {
      weekday: 'long', day: 'numeric', month: 'long',
    });
    const files = (h.files || [])
      .map((f) => {
        const name = typeof f === 'string' ? f : f.name || f.url || 'Pièce jointe';
        const url = typeof f === 'string' ? f : f.url;
        return url
          ? `<a class="file" href="${this._esc(url)}" target="_blank" rel="noopener noreferrer">📎 ${this._esc(name)}</a>`
          : `<span class="file">📎 ${this._esc(name)}</span>`;
      })
      .join('');

    // Hôte attaché à <body> : la popup n'est jamais rognée par la carte
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        .overlay {
          position: fixed; inset: 0; z-index: 9999; display: flex;
          align-items: center; justify-content: center; padding: 16px;
          background: rgba(0,0,0,.6); font-family: var(--paper-font-body1_-_font-family, Roboto, sans-serif);
        }
        .dialog {
          width: 100%; max-width: 520px; max-height: 85vh; display: flex; flex-direction: column;
          background: var(--card-background-color, #1c1c1c); color: var(--primary-text-color, #fff);
          border-radius: 16px; border-top: 4px solid ${color}; overflow: hidden;
          box-shadow: 0 8px 32px rgba(0,0,0,.5);
        }
        .head { display: flex; align-items: flex-start; gap: 12px; padding: 16px 16px 8px; }
        .head .t { flex: 1; min-width: 0; }
        .subject { font-size: 17px; font-weight: 600; }
        .date { font-size: 13px; color: var(--secondary-text-color, #aaa); text-transform: capitalize; margin-top: 2px; }
        .done { color: #4CAF50; font-size: 12px; font-weight: 600; margin-top: 4px; }
        .close {
          border: 0; background: transparent; color: var(--primary-text-color, #fff);
          font-size: 24px; line-height: 1; cursor: pointer; padding: 4px 8px; border-radius: 8px;
        }
        .close:hover { background: rgba(152,152,157,.2); }
        .content {
          padding: 8px 16px 16px; overflow-y: auto; font-size: 15px; line-height: 1.5;
          white-space: pre-wrap; word-break: break-word;
        }
        a { color: var(--primary-color, #03a9f4); }
        .files { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px 16px; border-top: 1px solid rgba(152,152,157,.2); }
        .file {
          display: block; padding: 10px 12px; border-radius: 8px; text-decoration: none;
          background: rgba(152,152,157,.12); word-break: break-word; font-size: 14px;
        }
        a.file:hover { background: rgba(152,152,157,.25); }
      </style>
      <div class="overlay">
        <div class="dialog" role="dialog" aria-modal="true">
          <div class="head">
            <div class="t">
              <div class="subject">${this._esc(this._cap(h.subject))}</div>
              <div class="date">Pour le ${this._esc(lbl)}</div>
              ${h.done ? '<div class="done">✓ Fait</div>' : ''}
            </div>
            <button class="close" aria-label="Fermer">✕</button>
          </div>
          <div class="content">${this._linkify(h.description || h.short_description || '')}</div>
          ${files ? `<div class="files">${files}</div>` : ''}
        </div>
      </div>`;

    root.querySelector('.overlay').addEventListener('click', (ev) => {
      if (ev.target.classList.contains('overlay')) this._closePopup();
    });
    root.querySelector('.close').addEventListener('click', () => this._closePopup());

    document.body.appendChild(host);
    this._popup = host;
    document.addEventListener('keydown', this._onKey);
  }

  _render() {
    if (!this._config) return;
    this._rendered = true;

    const todayStr = this._todayStr();
    const all = this._homework();
    const upcoming = all.filter((h) => !h.done && h.date > todayStr);
    const count = upcoming.length;

    const color = count ? 'var(--primary-color)' : '#4CAF50';
    const icon = count ? 'mdi:book-open-variant' : 'mdi:check-circle';
    const label = count ? `${count} à venir` : 'Rien à faire';

    // Liste affichée selon la case à cocher
    const source = this._showAll ? all : upcoming;
    const sorted = [...source].sort((a, b) => a.date.localeCompare(b.date));
    const days = {};
    sorted.forEach((h) => (days[h.date] = days[h.date] || []).push(h));
    let keys = Object.keys(days);
    if (!this._showAll) keys = keys.slice(0, Number(this._config.max_days) || 4);

    this._visible = [];
    const body = keys.length
      ? keys
          .map((d, i) => {
            const lbl = new Date(d + 'T12:00').toLocaleDateString('fr-FR', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            });
            const items = days[d]
              .map((h) => {
                const files = (h.files || []).length ? ` · 📎 ${h.files.length}` : '';
                const txt = this._esc(h.short_description || h.description);
                const idx = this._visible.push(h) - 1;
                return `
                  <div class="hw ${h.done ? 'done' : ''}" data-idx="${idx}" style="border-left-color:${this._esc(h.background_color || '#888')}">
                    <div class="subject">${this._esc(this._cap(h.subject))}${h.done ? ' ✓' : ''}</div>
                    <div class="desc">${txt}${files}</div>
                  </div>`;
              })
              .join('');
            return `<div class="day" style="margin-top:${i ? 12 : 0}px">${this._esc(lbl)}</div>${items}`;
          })
          .join('')
      : `<div class="empty">Rien à faire 🎉</div>`;

    this.shadowRoot.innerHTML = `
      <style>
        ha-card { overflow: hidden; }
        .header {
          display: flex; align-items: center; justify-content: space-between;
          height: 36px; padding: 0 16px; cursor: pointer;
        }
        .title { display: flex; align-items: center; gap: 8px; line-height: 1; }
        .title ha-icon { --mdc-icon-size: 20px; width: 20px; height: 20px; color: #fff; opacity: .35; }
        .title span { font-size: 15px; font-weight: bold; line-height: 20px; color: var(--primary-text-color); }
        .status { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; font-weight: bold; }
        .status ha-icon { --mdc-icon-size: 14px; width: 14px; height: 14px; }
        .sep { height: 1px; background: rgba(152,152,157,.1); }
        .body { padding: 8px 16px 2px; text-align: left; }
        .day {
          font-size: 11px; font-weight: 600; color: var(--secondary-text-color);
          margin-bottom: 4px; text-transform: capitalize;
        }
        .hw {
          border-left: 3px solid #888; background: rgba(152,152,157,.09);
          border-radius: 6px; padding: 4px 9px; margin-bottom: 4px; cursor: pointer;
        }
        .hw.done { opacity: .5; }
        .subject { font-size: 12px; font-weight: 600; line-height: 1.3; }
        .desc {
          font-size: 12px; line-height: 1.3; color: var(--secondary-text-color);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        .empty { color: var(--secondary-text-color); padding-bottom: 4px; }
        .version { opacity: .45; font-size: 10px; }
        .footer {
          display: flex; align-items: center; justify-content: space-between; gap: 8px;
          padding: 2px 16px 8px; font-size: 11px; color: var(--secondary-text-color);
        }
        .footer label { display: flex; align-items: center; gap: 8px; cursor: pointer; user-select: none; }
        .footer input { accent-color: var(--primary-color); width: 14px; height: 14px; margin: 0; cursor: pointer; }
      </style>
      <ha-card>
        <div class="header">
          <div class="title">
            <ha-icon icon="${this._esc(this._config.icon)}"></ha-icon>
            <span>${this._esc(this._config.title)}</span>
          </div>
          <div class="status" style="color:${color}">
            <ha-icon icon="${icon}" style="color:${color}"></ha-icon>${label}
          </div>
        </div>
        <div class="sep"></div>
        <div class="body">${body}</div>
        <div class="footer">
          <label>
            <input type="checkbox" id="showall" ${this._showAll ? 'checked' : ''}>
            Afficher tous les devoirs (passés et faits inclus)
          </label>
          ${this._config.show_version === true ? `<span class="version">v${PHC_VERSION}</span>` : '<span></span>'}
        </div>
      </ha-card>
    `;

    this.shadowRoot.querySelector('.header').addEventListener('click', () => {
      this.dispatchEvent(
        new CustomEvent('hass-more-info', {
          detail: { entityId: this._config.entity },
          bubbles: true,
          composed: true,
        })
      );
    });

    this.shadowRoot.querySelectorAll('.hw').forEach((el) => {
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const hw = this._visible[Number(el.dataset.idx)];
        if (hw) this._openPopup(hw);
      });
    });

    this.shadowRoot.getElementById('showall').addEventListener('change', (ev) => {
      this._showAll = ev.target.checked;
      try {
        localStorage.setItem(this._storageKey(), this._showAll ? '1' : '0');
      } catch (e) { /* ignore */ }
      this._render();
    });
  }
}

if (!customElements.get('pronote-evolution-devoirs-card')) {
  customElements.define('pronote-evolution-devoirs-card', PronoteHomeworkCard);
}

window.customCards = window.customCards || [];
window.customCards.push({
  type: 'pronote-evolution-devoirs-card',
  name: 'Pronote – Devoirs à faire',
  description: `Devoirs Pronote avec case « tout afficher » (v${PHC_VERSION})`,
});
})();

/* ===== pronote-evolution-messagerie-card.js ===== */
(() => {
/*
 * pronote-evolution-messagerie-card.js  v0.1.0
 * Messagerie Pronote multi-enfants : onglets par enfant (+ « Tous »), popup de lecture centrée au clic.
 *
 * Ressource : /hacsfiles/ha-pronote-evolution-card/ha-pronote-evolution-card.js (type: module)
 *
 * type: custom:pronote-evolution-messagerie-card
 * title: Messagerie
 * max_items: 5
 * default_child: all          # all (défaut) ou le nom d'un enfant
 * show_version: false        # true = affiche la version en bas de la carte
 * children:
 *   - name: Enfant 1              # optionnel (sinon le surnom Pronote)
 *     entity: sensor.pronote_nom_enfant1_information_and_surveys
 *     messages_entity: sensor.pronote_nom_enfant1_discussions   # optionnel
 *   - name: Enfant 2
 *     entity: sensor.pronote_nom_enfant2_information_and_surveys
 *
 * Bouton « Lu ✓ » / « Marquer comme lu » (messages non lus) -> appelle l'action pronote.mark_as_read :
 * mark_as_read_service: pronote.mark_as_read      # défaut
 * mark_as_read_data:                              # défaut : key + read + acknowledge
 *   key: "{key}"                                  # variables : {key} {entity} {title} {author} {date} {kid}
 *   read: true
 *   acknowledge: false                            # true = accuser réception en plus
 * La clé {key} est lue dans l'attribut « key » (ou « id ») de chaque info du capteur.
 *
 * Ancienne syntaxe toujours acceptée : entity: sensor.xxx (un seul enfant)
 */
const VERSION = "0.1.0";
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clean = (t) => String(t || "").replace(/[\u00a0 \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

// Initiale de l'avatar : on saute les civilités (M., Mme, Mlle, Monsieur, Dr…)
const initialOf = (name) => {
  const n = String(name || "").trim();
  const w = n.replace(/^(?:(?:mme|mlle|mr|mm|m|madame|monsieur|mademoiselle|dr|pr|prof)\b\.?\s*)+/i, "");
  return (w || n).charAt(0).toUpperCase() || "?";
};

const linkify = (t) =>
  esc(t).replace(/(https?:\/\/[^\s<]+)/g, (m) => {
    const trail = (m.match(/[.,;:!?)\]]+$/) || [""])[0];
    const url = trail ? m.slice(0, -trail.length) : m;
    return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${trail}`;
  });

const COLORS = ["#5c6bc0", "#42a5f5", "#8d6e63", "#f57c00", "#26a69a", "#ab47bc", "#ef5350", "#66bb6a"];
const colorOf = (s) => {
  let h = 0;
  for (const c of String(s || "?")) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
};

class PronoteMessagerieCard extends HTMLElement {
  constructor() {
    super();
    this._popup = null;
    this._onKey = (e) => {
      if (e.key === "Escape") this._closeSheet();
    };
  }

  disconnectedCallback() {
    this._closeSheet();
  }

  setConfig(config) {
    let children = config.children;
    if (!children && config.entity)
      children = [{ entity: config.entity, messages_entity: config.messages_entity, name: config.name }];
    if (!children || !children.length) throw new Error("Renseigne 'children' (ou 'entity')");
    this._config = { title: "Messagerie", max_items: 5, default_child: "all", ...config, children };
    this._sel = this._config.default_child;
    this._open = null;
    this._expanded = false;
    this._done = this._done || new Set();
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
  }

  set hass(hass) {
    this._hass = hass;
    const ids = this._config.children.flatMap((c) => [c.entity, c.messages_entity]).filter(Boolean);
    const sig = ids.map((e) => hass.states[e]?.last_updated || "").join("|");
    if (sig !== this._sig) {
      this._sig = sig;
      this._render();
    }
  }

  getCardSize() {
    return 5;
  }

  // ---------- données ----------
  _childName(c) {
    return (
      c.name ||
      this._hass?.states[c.entity]?.attributes?.nickname ||
      this._hass?.states[c.entity]?.attributes?.full_name ||
      "?"
    );
  }

  _childItems(c) {
    const name = this._childName(c);
    const a = this._hass?.states[c.entity]?.attributes || {};
    const infos = (a.information_and_surveys || a.items || []).map((i) => ({
      kid: name,
      entity: c.entity,
      confirmable: true,
      title: i.title || "(sans titre)",
      author: i.author || "?",
      date: i.creation_date || i.start_date || i.date,
      content: i.content || i.message || "",
      read: i.read !== false || this._done.has(`${c.entity}|${i.creation_date}|${i.title}`),
      survey: !!i.survey,
      uid: `${c.entity}|${i.creation_date}|${i.title}`,
      key: i.key ?? i.id ?? "",
      category: i.category || "",
      attachments: i.attachments || [],
    }));
    const b = (c.messages_entity && this._hass?.states[c.messages_entity]?.attributes) || {};
    const msgs = (b.discussions || b.messages || []).map((d) => ({
      kid: name,
      title: d.subject || d.title || "(sans objet)",
      author: d.creator || d.author || d.recipient || "?",
      date: d.date || d.start_date,
      content: d.last_message || d.content || d.message || "",
      read: !(d.unread === true || d.unread > 0 || d.read === false),
      confirmable: false,
      survey: false,
      category: "",
      attachments: [],
    }));
    return [...infos, ...msgs];
  }

  async _confirm(m, btn) {
    const cfg = this._config;
    const vars = { key: m.key, entity: m.entity, title: m.title, author: m.author, date: m.date, kid: m.kid };
    const fill = (v) => (typeof v === "string" ? v.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "") : v);
    const tpl = cfg.mark_as_read_data || { key: "{key}", read: true, acknowledge: false };
    const data = Object.fromEntries(Object.entries(tpl).map(([k, v]) => [k, fill(v)]));
    if (JSON.stringify(tpl).includes("{key}") && !m.key) {
      this.dispatchEvent(
        new CustomEvent("hass-notification", {
          detail: { message: "Pronote : attribut « key » absent sur ce message (voir les attributs du capteur)" },
          bubbles: true,
          composed: true,
        })
      );
      return;
    }
    const [domain, service] = (cfg.mark_as_read_service || "pronote.mark_as_read").split(".");
    const label = btn?.textContent;
    if (btn) {
      btn.disabled = true;
      btn.textContent = "…";
    }
    try {
      await this._hass.callService(domain, service, data);
      this._done.add(m.uid);
      m.read = true;
      this._popup?.shadowRoot.querySelector(".confirm")?.remove();
      this._hass.callService("homeassistant", "update_entity", { entity_id: m.entity }).catch(() => {});
    } catch (e) {
      if (btn?.isConnected) {
        btn.disabled = false;
        btn.textContent = label;
      }
      this.dispatchEvent(
        new CustomEvent("hass-notification", {
          detail: { message: `Pronote : échec de la confirmation (${e.message || e})` },
          bubbles: true,
          composed: true,
        })
      );
    }
    this._render();
  }

  _fmt(d, long = false) {
    if (!d) return "";
    const dt = new Date(d);
    if (isNaN(dt)) return esc(d);
    return long
      ? dt.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
      : dt.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  }

  // ---------- rendu ----------
  _render() {
    if (!this._config || !this._hass) return;
    const kids = this._config.children.map((c) => ({ name: this._childName(c), items: this._childItems(c) }));
    const multi = kids.length > 1;
    if (this._sel !== "all" && !kids.find((k) => k.name === this._sel)) this._sel = "all";

    const pool = this._sel === "all" ? kids.flatMap((k) => k.items) : kids.find((k) => k.name === this._sel).items;
    const items = pool.sort((x, y) => new Date(y.date || 0) - new Date(x.date || 0));
    const shown = this._expanded ? items : items.slice(0, this._config.max_items);
    const showKid = multi && this._sel === "all";
    const unread = (l) => l.filter((i) => !i.read).length;

    const tab = (id, label, n) =>
      `<button class="tab ${this._sel === id ? "on" : ""}" data-tab="${esc(id)}">${esc(label)}${
        n ? `<span class="badge">${n}</span>` : ""
      }</button>`;

    const tabs = multi
      ? `<div class="tabs">${tab("all", "Tous", unread(kids.flatMap((k) => k.items)))}${kids
          .map((k) => tab(k.name, k.name, unread(k.items)))
          .join("")}</div>`
      : "";

    const rows = shown
      .map((m, idx) => {
        const initial = esc(initialOf(m.author));
        const btn = m.confirmable && !m.read ? `<button class="confirm">Lu ✓</button>` : "";
        const kid = showKid
          ? `<span class="kid" style="color:${colorOf(m.kid)};background:${colorOf(m.kid)}22">${esc(m.kid)}</span>`
          : "";
        return `<div class="row ${m.read ? "" : "unread"}" data-idx="${idx}">
          <div class="avatar" style="background:${colorOf(m.author)}">${initial}</div>
          <div class="body">
            <div class="l1"><span class="author">${esc(m.author)}</span><span class="right">${kid}<span class="date">${this._fmt(m.date)}</span></span></div>
            <div class="subline"><span class="subject">${esc(m.title)}</span>${btn}</div>
            <div class="preview">${esc(m.content.replace(/\s+/g, " ").trim())}</div>
          </div>
        </div>`;
      })
      .join("");

    const more =
      items.length > this._config.max_items
        ? `<div class="more" data-more>${this._expanded ? "Réduire" : `Voir tout (${items.length})`}</div>`
        : "";

    const totalUnread = unread(kids.flatMap((k) => k.items));

    this.shadowRoot.innerHTML = `
      <style>
        :host{display:block}
        ha-card{background:var(--ha-card-background,var(--card-background-color,#1c1c1c));color:var(--primary-text-color,#fff);border-radius:18px;padding:12px 14px;overflow:hidden}
        .head{display:flex;align-items:center;gap:8px;margin-bottom:8px}
        .head ha-icon{--mdc-icon-size:20px;opacity:.7}
        .title{font-weight:700;font-size:15px;flex:1}
        .badge{background:#e53935;border-radius:10px;min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;font-size:10px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;margin-left:6px}
        .head .badge{margin:0}
        .tabs{display:flex;gap:6px;overflow-x:auto;padding-bottom:6px;margin-bottom:2px}
        .tab{flex:none;background:color-mix(in srgb,var(--primary-text-color,#fff) 8%,transparent);border:none;color:var(--primary-text-color,#fff);border-radius:14px;padding:5px 12px;font-size:12px;font-weight:600;cursor:pointer;opacity:.7;display:inline-flex;align-items:center}
        .tab.on{opacity:1;background:color-mix(in srgb,var(--primary-text-color,#fff) 20%,transparent)}
        .row{display:flex;gap:12px;padding:12px 4px;border-top:1px solid var(--divider-color,color-mix(in srgb,var(--primary-text-color,#fff) 12%,transparent));cursor:pointer}
        .row:first-of-type{border-top:none}
        .avatar{flex:none;width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700}
        .body{min-width:0;flex:1}
        .l1{display:flex;justify-content:space-between;align-items:center;gap:8px}
        .author{font-weight:400;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .right{display:flex;align-items:center;gap:6px;flex:none}
        .date{font-size:12px;font-weight:400}
        .subline{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:2px}
        .subline .subject{margin-top:0;min-width:0}
        .confirm{flex:none;background:color-mix(in srgb,var(--warning-color,#ff9800) 18%,transparent);color:color-mix(in srgb,var(--warning-color,#ff9800) 65%,var(--primary-text-color,#fff));border:1px solid color-mix(in srgb,var(--warning-color,#ff9800) 45%,transparent);border-radius:8px;padding:3px 10px;font-size:11px;font-weight:700;cursor:pointer}
        .confirm:disabled{opacity:.6;cursor:default}
        .confirm.big{font-size:13px;padding:8px 16px;margin:0 0 14px;border-radius:10px}
        .kid{font-size:12px;font-weight:600;border-radius:8px;padding:3px 9px}
        .subject{font-size:13px;font-weight:400;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .preview{font-size:12px;opacity:.65;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .row.unread .author,.row.unread .subject,.row.unread .date{font-weight:700}
        .row.unread .preview{opacity:.85}
        .row.unread .avatar{box-shadow:0 0 0 2px color-mix(in srgb,var(--primary-text-color,#fff) 20%,transparent)}
        .more{text-align:center;font-size:12px;opacity:.7;padding:8px;cursor:pointer;border-top:1px solid var(--divider-color,color-mix(in srgb,var(--primary-text-color,#fff) 12%,transparent))}
        .version{text-align:right;font-size:10px;opacity:.35;margin-top:6px}
        .empty{opacity:.6;text-align:center;padding:20px;font-size:13px}
      </style>
      <ha-card>
        <div class="head">
          <ha-icon icon="mdi:email-outline"></ha-icon>
          <span class="title">${esc(this._config.title)}</span>
          ${!multi && totalUnread ? `<span class="badge">${totalUnread}</span>` : ""}
        </div>
        ${tabs}
        ${rows || `<div class="empty">Aucun message</div>`}
        ${more}
        ${this._config.show_version === true ? `<div class="version">v${VERSION}</div>` : ""}
      </ha-card>`;

    this.shadowRoot.querySelectorAll(".tab").forEach((b) =>
      b.addEventListener("click", () => {
        this._sel = b.dataset.tab;
        this._expanded = false;
        this._render();
      })
    );
    this.shadowRoot.querySelectorAll(".row").forEach((r) =>
      r.addEventListener("click", (e) => {
        if (e.target.closest(".confirm")) return;
        this._open = shown[Number(r.dataset.idx)];
        this._openSheet(this._open, multi);
      })
    );
    this.shadowRoot.querySelectorAll(".confirm").forEach((b) =>
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        this._confirm(shown[Number(b.closest(".row").dataset.idx)], b);
      })
    );
    this.shadowRoot.querySelector("[data-more]")?.addEventListener("click", () => {
      this._expanded = !this._expanded;
      this._render();
    });
  }

  _closeSheet() {
    this._open = null;
    if (this._popup) {
      this._popup.remove();
      this._popup = null;
    }
    document.removeEventListener("keydown", this._onKey);
  }

  // Popup centrée, attachée à <body> : jamais rognée par la carte, insensible aux rafraîchissements
  _openSheet(m, multi) {
    this._closeSheet();
    this._open = m;
    const host = document.createElement("div");
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        *{box-sizing:border-box}
        .overlay{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px;font-family:var(--paper-font-body1_-_font-family,Roboto,sans-serif)}
        .sheet{background:var(--ha-card-background,var(--card-background-color,#1c1c1c));color:var(--primary-text-color,#fff);width:100%;max-width:560px;max-height:85vh;border-radius:20px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 8px 32px rgba(0,0,0,.5)}
        .sh-head{display:flex;align-items:center;gap:12px;padding:16px;border-bottom:1px solid var(--divider-color,color-mix(in srgb,var(--primary-text-color,#fff) 12%,transparent))}
        .avatar{flex:none;width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700}
        .sh-head .meta{flex:1;min-width:0}
        .sh-head .a{font-weight:700}
        .sh-head .d{font-size:12px;opacity:.65;text-transform:capitalize}
        .close{background:none;border:none;color:var(--primary-text-color,#fff);font-size:22px;cursor:pointer;opacity:.8}
        .sh-body{padding:16px;overflow:auto}
        .sh-body h3{margin:0 0 12px;font-size:17px}
        .sh-body .txt{white-space:pre-wrap;word-break:break-word;line-height:1.5;font-size:14px;opacity:.9}
        a{color:var(--primary-color,#03a9f4)}
        .kid{font-size:12px;font-weight:600;border-radius:8px;padding:3px 9px;margin-right:6px;display:inline-block;margin-bottom:10px}
        .chip{display:inline-block;margin-bottom:10px;font-size:11px;color:color-mix(in srgb,var(--warning-color,#ff9800) 65%,var(--primary-text-color,#fff));background:color-mix(in srgb,var(--warning-color,#ff9800) 18%,transparent);border-radius:6px;padding:3px 8px}
        .chip.cat{color:color-mix(in srgb,var(--primary-color,#03a9f4) 65%,var(--primary-text-color,#fff));background:color-mix(in srgb,var(--primary-color,#03a9f4) 15%,transparent);margin-right:6px}
        .confirm{background:color-mix(in srgb,var(--warning-color,#ff9800) 18%,transparent);color:color-mix(in srgb,var(--warning-color,#ff9800) 65%,var(--primary-text-color,#fff));border:1px solid color-mix(in srgb,var(--warning-color,#ff9800) 45%,transparent);border-radius:10px;padding:8px 16px;margin:0 0 14px;font-size:13px;font-weight:700;cursor:pointer}
        .confirm:disabled{opacity:.6;cursor:default}
        .atts{margin-top:16px;display:flex;flex-direction:column;gap:8px}
        .att{display:flex;align-items:center;gap:8px;background:color-mix(in srgb,var(--primary-text-color,#fff) 8%,transparent);border-radius:10px;padding:10px 12px;color:var(--primary-text-color,#fff);text-decoration:none;font-size:13px;word-break:break-word}
        .att:hover{background:color-mix(in srgb,var(--primary-text-color,#fff) 16%,transparent)}
      </style>
      <div class="overlay"><div class="sheet" role="dialog" aria-modal="true">
        <div class="sh-head">
          <div class="avatar" style="background:${colorOf(m.author)}">${esc(initialOf(m.author))}</div>
          <div class="meta"><div class="a">${esc(m.author)}</div><div class="d">${this._fmt(m.date, true)}</div></div>
          <button class="close" aria-label="Fermer">✕</button>
        </div>
        <div class="sh-body">
          ${multi ? `<span class="kid" style="color:${colorOf(m.kid)};background:${colorOf(m.kid)}22">${esc(m.kid)}</span>` : ""}
          ${m.category ? `<span class="chip cat">${esc(m.category)}</span>` : ""}
          ${m.survey ? `<span class="chip">Sondage</span>` : ""}
          <h3>${esc(m.title)}</h3>
          ${m.confirmable && !m.read ? `<button class="confirm">Marquer comme lu</button>` : ""}
          <div class="txt">${linkify(clean(m.content)) || "<i>Pas de contenu disponible.</i>"}</div>
          ${(m.attachments || []).length ? `<div class="atts">${m.attachments.map((f) => `<a class="att" href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">📎 ${esc(f.name)}</a>`).join("")}</div>` : ""}
        </div>
      </div></div>`;

    root.querySelector(".close").addEventListener("click", () => this._closeSheet());
    root.querySelector(".overlay").addEventListener("click", (e) => {
      if (e.target.classList.contains("overlay")) this._closeSheet();
    });
    root.querySelector(".confirm")?.addEventListener("click", (e) => this._confirm(m, e.currentTarget));

    document.body.appendChild(host);
    this._popup = host;
    document.addEventListener("keydown", this._onKey);
  }

  static getStubConfig() {
    return {
      children: [
        { entity: "sensor.pronote_nom_enfant1_information_and_surveys" },
        { entity: "sensor.pronote_nom_enfant2_information_and_surveys" },
      ],
    };
  }
}

console.info(`%c PRONOTE-EVOLUTION-MESSAGERIE-CARD %c v${VERSION} `, "color:#fff;background:#5c6bc0;font-weight:700", "color:#5c6bc0;background:#fff;font-weight:700");
customElements.define("pronote-evolution-messagerie-card", PronoteMessagerieCard);
window.customCards = window.customCards || [];
window.customCards.push({
  type: "pronote-evolution-messagerie-card",
  name: "Pronote – Messagerie",
  description: "Informations & sondages Pronote de tous les enfants, avec écran de lecture",
});
})();

/* ===== pronote-evolution-moyennes-card.js ===== */
(() => {
/*
 * pronote-evolution-moyennes-card.js
 * Carte Home Assistant : moyennes Pronote par matière (intégration hass-pronote, delphiki >= 2.0)
 *
 * Exemple :
 *   type: custom:pronote-evolution-moyennes-card
 *   child: pronote_nom_prenom
 *   default_period: current      # ou trimestre_1, trimestre_2...
 *   show_legend: true
 *   ok_threshold: 10             # en dessous (sur 20) : rouge
 *   show_version: false          # true = affiche la version en bas de la carte
 */

const PMC_VERSION = '0.1.0';

const pmcN = (s) => parseFloat(String(s).replace(',', '.'));
const pmcFr = (x, d = 1) => (isNaN(x) ? '–' : x.toFixed(d).replace('.', ','));
const pmcCap = (s) =>
  String(s).toLowerCase().replace(/(^|[\s\-&.'’])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
const pmcPretty = (k) => String(k).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const pmcEsc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pmcPct = (v) => Math.max(0, Math.min(100, (v / 20) * 100));

class PronoteMoyennesCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._period = null;
    this._sig = '';
  }

  static getConfigElement() {
    return document.createElement('pronote-evolution-moyennes-card-editor');
  }

  static getStubConfig(hass) {
    const id = Object.keys(hass.states).find((e) => /^sensor\..+_overall_average$/.test(e));
    const child = id ? id.replace(/^sensor\./, '').replace(/_overall_average$/, '') : 'pronote_nom_prenom';
    return { child, default_period: 'current' };
  }

  setConfig(config) {
    let child = config.child;
    if (!child && config.entity) {
      const m = String(config.entity).match(/^sensor\.(.+)_overall_average$/);
      if (m) child = m[1];
    }
    if (!child) throw new Error('Renseigne "child" (ex. pronote_nom_prenom)');
    this._config = {
      default_period: 'current',
      show_legend: true,
      ok_threshold: 10,
      ...config,
      child,
    };
    this._period = this._config.default_period || 'current';
    this._sig = '';
    if (this._hass) this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    const sig = this._signature(hass);
    if (sig !== this._sig) {
      this._sig = sig;
      this._render();
    }
  }

  getCardSize() {
    return 6;
  }

  getGridOptions() {
    return { columns: 12, rows: 'auto' };
  }

  _ids() {
    const c = this._config.child;
    const ids = [
      `sensor.${c}_overall_average`,
      `sensor.${c}_current_period`,
      `sensor.${c}_grades`,
      `sensor.${c}_averages`,
    ];
    const prefix = `sensor.${c}_averages_`;
    Object.keys(this._hass.states).forEach((id) => {
      if (id.startsWith(prefix)) ids.push(id, id.replace('_averages_', '_grades_'));
    });
    return ids;
  }

  _signature(hass) {
    return (
      this._ids()
        .map((id) => (hass.states[id] ? hass.states[id].last_updated : '-'))
        .join('|') +
      '#' +
      this._period
    );
  }

  _previousPeriods() {
    const prefix = `sensor.${this._config.child}_averages_`;
    return Object.keys(this._hass.states)
      .filter((id) => id.startsWith(prefix))
      .map((id) => {
        const key = id.slice(prefix.length);
        const st = this._hass.states[id];
        return {
          key,
          avgId: id,
          gradesId: id.replace('_averages_', '_grades_'),
          label: st.attributes.period_name || pmcPretty(key),
        };
      })
      .sort((a, b) => a.key.localeCompare(b.key, 'fr', { numeric: true }));
  }

  // Rouge : sous la moyenne (ok_threshold /20) ; orange : sous la moyenne de la classe ; vert sinon
  _tone(v, cls) {
    const o = Number(this._config.ok_threshold);
    if (v < (isNaN(o) ? 10 : o)) return 'var(--error-color, #dc2626)';
    if (!isNaN(cls) && v < cls) return 'var(--warning-color, #d97706)';
    return 'var(--success-color, #16a34a)';
  }

  _row(a) {
    const e = pmcN(a.average);
    const c = pmcN(a.class);
    const mn = pmcN(a.min);
    const mx = pmcN(a.max);
    const hasBand = !isNaN(mn) && !isNaN(mx);
    const tone = this._tone(e, c);
    const dd = e - c;
    const dot = a.background_color || '#888';
    const parts = [];
    if (!isNaN(mn)) parts.push(`min ${pmcFr(mn, 1)}`);
    if (!isNaN(c)) parts.push(`classe ${pmcFr(c, 2)} (${dd >= 0 ? '+' : ''}${pmcFr(dd, 1)})`);
    if (!isNaN(mx)) parts.push(`max ${pmcFr(mx, 1)}`);

    return `
      <div class="row">
        <div class="line">
          <span class="subject"><i style="background:${pmcEsc(dot)}"></i>${pmcEsc(pmcCap(a.subject))}</span>
          <span class="val"><b style="color:${tone}">${pmcFr(e, 2)}</b><span class="mut">/20</span></span>
        </div>
        <div class="track">
          ${hasBand ? `<div class="band" style="left:${pmcPct(mn)}%;width:${Math.max(0, pmcPct(mx) - pmcPct(mn))}%"></div>` : ''}
          <div class="fill" style="width:${pmcPct(e)}%;background:${tone}"></div>
          ${!isNaN(c) ? `<div class="tick cls" title="Moyenne de la classe" style="left:calc(${pmcPct(c)}% - 1px)"></div>` : ''}
          ${!isNaN(mn) ? `<div class="tick min" title="Moyenne la plus basse" style="left:${pmcPct(mn)}%"></div>` : ''}
          ${!isNaN(mx) ? `<div class="tick max" title="Moyenne la plus haute" style="left:calc(${pmcPct(mx)}% - 2px)"></div>` : ''}
        </div>
        <div class="sub">${parts.join(' · ')}</div>
      </div>`;
  }

  _render() {
    if (!this._hass || !this._config) return;
    const h = this._hass;
    const c = this._config.child;
    const cur = {
      key: 'current',
      avgId: `sensor.${c}_averages`,
      gradesId: `sensor.${c}_grades`,
      label: h.states[`sensor.${c}_current_period`]?.state || 'Période en cours',
    };
    const prev = this._previousPeriods();
    const all = [...prev, cur];
    const sel = all.find((p) => p.key === this._period) || cur;

    const avgState = h.states[sel.avgId];
    const list = ((avgState && avgState.attributes.averages) || [])
      .slice()
      .sort((a, b) => String(a.subject).localeCompare(String(b.subject), 'fr', { sensitivity: 'base' }));

    const classVals = list.map((a) => pmcN(a.class)).filter((x) => !isNaN(x));
    const classAvg = classVals.length ? classVals.reduce((s, x) => s + x, 0) / classVals.length : NaN;

    let overall = NaN;
    if (sel.key === 'current') {
      overall = pmcN(h.states[`sensor.${c}_overall_average`]?.state);
    }
    if (isNaN(overall)) {
      const own = list.map((a) => pmcN(a.average)).filter((x) => !isNaN(x));
      overall = own.length ? own.reduce((s, x) => s + x, 0) / own.length : NaN;
    }
    const delta = overall - classAvg;
    const nbNotes = h.states[sel.gradesId]?.state;

    const chips =
      all.length > 1
        ? `<div class="chips">${all
            .map(
              (p) =>
                `<button class="chip ${p.key === sel.key ? 'on' : ''}" data-p="${pmcEsc(p.key)}">${pmcEsc(p.label)}</button>`
            )
            .join('')}</div>`
        : '';

    const legend = this._config.show_legend
      ? `<div class="legend">
          <span><i class="lg fill"></i>moyenne</span>
          <span><i class="lg band"></i>min–max</span>
          <span><i class="lg cls"></i>classe</span>
          <span><i class="lg min"></i>la plus basse</span>
          <span><i class="lg max"></i>la plus haute</span>
        </div>`
      : '';

    this.shadowRoot.innerHTML = `
      <style>
        :host { display:block; }
        ha-card { padding: 14px 16px 10px; overflow: hidden; contain: paint; isolation: isolate; }
        .mut { color: var(--secondary-text-color); }
        .head { display:flex; align-items:center; justify-content:space-between; cursor:pointer; min-height:28px; }
        .title { display:flex; align-items:center; gap:8px; font-size:15px; font-weight:500; }
        .title ha-icon { --mdc-icon-size:20px; color:var(--secondary-text-color); }
        .title small { font-size:13px; font-weight:400; color:var(--secondary-text-color); }
        .notes { position:relative; display:inline-flex; align-items:center; gap:4px; font-size:13px; font-weight:500; color:var(--primary-color); }
        .notes::before, .notes::after { display:none !important; content:none !important; }
        .notes ha-icon { --mdc-icon-size:14px; }
        .chips { display:flex; flex-wrap:wrap; gap:6px; margin:8px 0 2px; }
        .chip { font:inherit; font-size:12px; padding:4px 10px; border-radius:999px; cursor:pointer;
                border:1px solid var(--divider-color); background:transparent; color:var(--secondary-text-color); }
        .chip.on { background:var(--primary-color); border-color:var(--primary-color); color:var(--text-primary-color, #fff); }
        .big { font-size:40px; font-weight:500; line-height:1; letter-spacing:-1px; }
        .big span { font-size:18px; font-weight:400; letter-spacing:0; color:var(--secondary-text-color); }
        .summary { display:flex; align-items:flex-end; justify-content:space-between; gap:12px; margin:12px 0 12px; }
        .delta { font-size:13px; text-align:right; line-height:1.3; }
        .row { padding:8px 0; border-top:1px solid var(--divider-color); }
        .line { display:flex; justify-content:space-between; align-items:center; font-size:14px; }
        .subject { display:flex; align-items:center; gap:8px; }
        .val b { font-size:22px; font-weight:600; }
        .val .mut { font-size:14px; }
        .subject i { width:8px; height:8px; border-radius:50%; display:inline-block; }
        .track { position:relative; height:10px; border-radius:5px; margin:8px 0 4px; background:var(--secondary-background-color, rgba(128,128,128,.12)); }
        .track .band { position:absolute; top:0; height:10px; border-radius:5px; background:rgba(128,128,128,.35); }
        .track .fill { position:absolute; top:3px; height:4px; border-radius:2px; left:0; }
        .tick { position:absolute; width:2px; }
        .tick.cls { top:-2px; height:14px; background:var(--primary-text-color); }
        .tick.min { top:0; height:10px; background:var(--error-color, #dc2626); }
        .tick.max { top:0; height:10px; background:var(--primary-color, #03a9f4); }
        .sub { font-size:12px; color:var(--secondary-text-color); }
        .legend { display:flex; flex-wrap:wrap; gap:6px 14px; margin-top:6px; padding-top:10px; border-top:1px solid var(--divider-color);
                  font-size:12px; color:var(--secondary-text-color); }
        .lg { display:inline-block; vertical-align:middle; margin-right:5px; }
        .lg.fill { width:12px; height:4px; border-radius:2px; background:var(--success-color, #16a34a); }
        .lg.band { width:12px; height:8px; border-radius:3px; background:rgba(128,128,128,.35); }
        .lg.cls { width:2px; height:10px; background:var(--primary-text-color); }
        .lg.min { width:2px; height:10px; background:var(--error-color, #dc2626); }
        .lg.max { width:2px; height:10px; background:var(--primary-color, #03a9f4); }
        .empty { padding:16px 0 6px; color:var(--secondary-text-color); font-size:14px; }
        .version { margin-top:6px; text-align:right; font-size:10px; line-height:1.2; color:var(--disabled-text-color, var(--secondary-text-color)); opacity:.65; user-select:none; }
      </style>
      <ha-card>
        <div class="head" id="head">
          <div class="title">
            <ha-icon icon="mdi:chart-bar"></ha-icon>
            <span>Moyennes</span>
            ${all.length > 1 ? '' : `<small>· ${pmcEsc(sel.label)}</small>`}
          </div>
          ${nbNotes !== undefined ? `<div class="notes"><ha-icon icon="mdi:clipboard-text"></ha-icon>${pmcEsc(nbNotes)} notes</div>` : ''}
        </div>
        ${chips}
        ${
          list.length
            ? `<div class="summary">
                 <div class="big">${pmcFr(overall, 2)}<span> /20</span></div>
                 ${
                   isNaN(delta)
                     ? ''
                     : `<div class="delta" style="color:${delta >= 0 ? 'var(--success-color, #16a34a)' : 'var(--error-color, #dc2626)'}">
                          <div>${delta >= 0 ? '↗ +' : '↘ '}${pmcFr(delta, 2)} pt</div>
                          <div class="mut">par rapport à la classe</div>
                        </div>`
                 }
               </div>
               ${list.map((a) => this._row(a)).join('')}
               ${legend}`
            : `<div class="empty">Aucune moyenne disponible pour cette période.</div>`
        }
        ${this._config.show_version === true ? `<div class="version">v${pmcEsc(PMC_VERSION)}</div>` : ''}
      </ha-card>`;

    this.shadowRoot.querySelectorAll('.chip').forEach((el) =>
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this._period = el.dataset.p;
        this._sig = '';
        this._render();
      })
    );
    this.shadowRoot.getElementById('head').addEventListener('click', () => {
      this.dispatchEvent(
        new CustomEvent('hass-more-info', {
          bubbles: true,
          composed: true,
          detail: { entityId: `sensor.${c}_overall_average` },
        })
      );
    });
  }
}

class PronoteMoyennesCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = config;
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  _render() {
    if (!this._hass || !this._config) return;
    if (!this._form) {
      this._form = document.createElement('ha-form');
      this._form.addEventListener('value-changed', (ev) => {
        this._config = ev.detail.value;
        this.dispatchEvent(
          new CustomEvent('config-changed', { detail: { config: this._config }, bubbles: true, composed: true })
        );
      });
      this.appendChild(this._form);
    }
    const states = this._hass.states;
    const children = Object.keys(states)
      .filter((id) => /^sensor\..+_overall_average$/.test(id))
      .map((id) => id.replace(/^sensor\./, '').replace(/_overall_average$/, ''));
    const child = this._config.child || children[0] || '';
    const prefix = `sensor.${child}_averages_`;
    const periodOpts = [{ value: 'current', label: 'Période en cours' }].concat(
      Object.keys(states)
        .filter((id) => id.startsWith(prefix))
        .map((id) => {
          const key = id.slice(prefix.length);
          return { value: key, label: states[id].attributes.period_name || pmcPretty(key) };
        })
    );
    const labels = {
      child: 'Enfant (préfixe des capteurs)',
      default_period: 'Période par défaut',
      show_legend: 'Afficher la légende',
      ok_threshold: 'Seuil rouge (en dessous de, /20)',
      show_version: 'Afficher la version',
    };
    this._form.hass = this._hass;
    this._form.data = this._config;
    this._form.schema = [
      {
        name: 'child',
        selector: { select: { mode: 'dropdown', custom_value: true, options: children.map((v) => ({ value: v, label: v })) } },
      },
      { name: 'default_period', selector: { select: { mode: 'dropdown', options: periodOpts } } },
      { name: 'show_legend', selector: { boolean: {} } },
      { name: 'ok_threshold', selector: { number: { min: 0, max: 20, step: 0.5, mode: 'box' } } },
      { name: 'show_version', selector: { boolean: {} } },
    ];
    this._form.computeLabel = (s) => labels[s.name] || s.name;
  }
}

customElements.define('pronote-evolution-moyennes-card', PronoteMoyennesCard);
customElements.define('pronote-evolution-moyennes-card-editor', PronoteMoyennesCardEditor);

window.customCards = window.customCards || [];
window.customCards.push({
  type: 'pronote-evolution-moyennes-card',
  name: 'Pronote – Moyennes',
  description: 'Moyennes par matière avec min, max et moyenne de classe, par période',
  preview: false,
});

console.info(`%c PRONOTE-EVOLUTION-MOYENNES-CARD %c v${PMC_VERSION} `, 'background:#03a9f4;color:#fff', 'background:#333;color:#fff');
})();

/* ===== pronote-evolution-notes-card.js ===== */
(() => {
/*
 * pronote-evolution-notes-card.js
 * Carte Home Assistant : liste des notes Pronote (intégration hass-pronote, delphiki >= 2.0)
 * Même principe que pronote-evolution-moyennes-card : choix de période, barre min/max/classe.
 *
 * Exemple :
 *   type: custom:pronote-evolution-notes-card
 *   child: pronote_nom_prenom
 *   default_period: current      # ou trimestre_1, trimestre_2...
 *   max_items: 8                 # 0 = tout afficher
 *   show_legend: true
 *   ok_threshold: 10             # en dessous (sur 20) : rouge
 *   show_version: false          # true = affiche la version en bas de la carte
 */

const PNC_VERSION = '0.1.0';

const pncN = (s) => parseFloat(String(s).replace(',', '.'));
const pncFr = (x, d = 1) => (isNaN(x) ? '–' : x.toFixed(d).replace('.', ','));
const pncFrAuto = (x) => (isNaN(x) ? '–' : String(Math.round(x * 100) / 100).replace('.', ','));
const pncCap = (s) =>
  String(s).toLowerCase().replace(/(^|[\s\-&.'’])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
const pncPretty = (k) => String(k).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const pncEsc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pncPct = (v) => Math.max(0, Math.min(100, (v / 20) * 100));
const pncDate = (iso) => {
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso || '');
  return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};

class PronoteNotesCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._period = null;
    this._sig = '';
    this._expanded = false;
  }

  static getConfigElement() {
    return document.createElement('pronote-evolution-notes-card-editor');
  }

  static getStubConfig(hass) {
    const id = Object.keys(hass.states).find((e) => /^sensor\..+_overall_average$/.test(e));
    const child = id ? id.replace(/^sensor\./, '').replace(/_overall_average$/, '') : 'pronote_nom_prenom';
    return { child, default_period: 'current' };
  }

  setConfig(config) {
    let child = config.child;
    if (!child && config.entity) {
      const m = String(config.entity).match(/^sensor\.(.+?)_grades(_.+)?$/);
      if (m) child = m[1];
    }
    if (!child) throw new Error('Renseigne "child" (ex. pronote_nom_prenom)');
    this._config = {
      default_period: 'current',
      show_legend: true,
      max_items: 8,
      ok_threshold: 10,
      ...config,
      child,
    };
    this._period = this._config.default_period || 'current';
    this._expanded = false;
    this._sig = '';
    if (this._hass) this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    const sig = this._signature(hass);
    if (sig !== this._sig) {
      this._sig = sig;
      this._render();
    }
  }

  getCardSize() {
    return 6;
  }

  getGridOptions() {
    return { columns: 12, rows: 'auto' };
  }

  _ids() {
    const c = this._config.child;
    const ids = [`sensor.${c}_current_period`, `sensor.${c}_grades`, `sensor.${c}_averages`];
    const pg = `sensor.${c}_grades_`;
    const pa = `sensor.${c}_averages_`;
    Object.keys(this._hass.states).forEach((id) => {
      if (id.startsWith(pg) || id.startsWith(pa)) ids.push(id);
    });
    return ids;
  }

  _signature(hass) {
    return (
      this._ids()
        .map((id) => (hass.states[id] ? hass.states[id].last_updated : '-'))
        .join('|') +
      '#' +
      this._period +
      '#' +
      this._expanded
    );
  }

  _previousPeriods() {
    const prefix = `sensor.${this._config.child}_grades_`;
    return Object.keys(this._hass.states)
      .filter((id) => id.startsWith(prefix))
      .map((id) => {
        const key = id.slice(prefix.length);
        const st = this._hass.states[id];
        return {
          key,
          gradesId: id,
          label: st.attributes.period_name || pncPretty(key),
        };
      })
      .sort((a, b) => a.key.localeCompare(b.key, 'fr', { numeric: true }));
  }

  // Couleur de matière récupérée des capteurs "averages" (si disponible)
  _subjectColors() {
    const c = this._config.child;
    const map = {};
    const pa = `sensor.${c}_averages`;
    Object.keys(this._hass.states).forEach((id) => {
      if (id !== pa && !id.startsWith(pa + '_')) return;
      const list = this._hass.states[id].attributes.averages || [];
      list.forEach((a) => {
        if (a.subject && a.background_color) map[String(a.subject).trim().toLowerCase()] = a.background_color;
      });
    });
    return map;
  }

  // Rouge : sous la moyenne (ok_threshold /20) ; orange : sous la moyenne de la classe ; vert sinon
  _tone(v, cls) {
    const o = Number(this._config.ok_threshold);
    if (v < (isNaN(o) ? 10 : o)) return 'var(--error-color, #dc2626)';
    if (!isNaN(cls) && v < cls) return 'var(--warning-color, #d97706)';
    return 'var(--success-color, #16a34a)';
  }

  _row(g, colors) {
    const raw = String(g.grade ?? '').trim();
    const val = pncN(raw);
    let of = pncN(g.out_of);
    if (isNaN(of) || of <= 0) of = pncN(g.default_out_of);
    if (isNaN(of) || of <= 0) of = 20;
    const k = 20 / of; // ramène tout sur 20 pour les barres
    const dot = colors[String(g.subject || '').trim().toLowerCase()] || '#888';
    const numeric = !isNaN(val);

    const cls = pncN(g.class_average);
    const mn = pncN(g.min);
    const mx = pncN(g.max);
    const hasBand = !isNaN(mn) && !isNaN(mx);
    const tone = numeric ? this._tone(val * k, cls * k) : 'var(--secondary-text-color)';

    const parts = [];
    if (!isNaN(mn)) parts.push(`min ${pncFrAuto(mn)}`);
    if (!isNaN(cls)) {
      const d = numeric ? Math.round((val - cls) * 100) / 100 : NaN;
      parts.push(`classe ${pncFr(cls, 2)}${isNaN(d) ? '' : ` (${d >= 0 ? '+' : ''}${pncFrAuto(d)})`}`);
    }
    if (!isNaN(mx)) parts.push(`max ${pncFrAuto(mx)}`);
    const coef = pncN(g.coefficient);
    if (!isNaN(coef) && coef !== 1) parts.push(`coef ${pncFrAuto(coef)}`);
    if (g.is_bonus) parts.push('bonus');
    if (g.is_optionnal) parts.push('optionnelle');

    const meta = [pncDate(g.date), g.comment ? pncEsc(g.comment) : ''].filter(Boolean).join(' · ');

    return `
      <div class="row">
        <div class="line">
          <span class="subject"><i style="background:${pncEsc(dot)}"></i>${pncEsc(pncCap(g.subject || ''))}</span>
          <span class="val"><b style="color:${tone}">${pncEsc(numeric ? pncFrAuto(val) : raw || '–')}</b>${
            numeric ? `<span class="mut">/${pncFrAuto(of)}</span>` : ''
          }</span>
        </div>
        <div class="meta">${meta}</div>
        ${
          numeric
            ? `<div class="track">
                ${hasBand ? `<div class="band" style="left:${pncPct(mn * k)}%;width:${Math.max(0, pncPct(mx * k) - pncPct(mn * k))}%"></div>` : ''}
                <div class="fill" style="width:${pncPct(val * k)}%;background:${tone}"></div>
                ${!isNaN(cls) ? `<div class="tick cls" title="Moyenne de la classe" style="left:calc(${pncPct(cls * k)}% - 1px)"></div>` : ''}
                ${!isNaN(mn) ? `<div class="tick min" title="Note la plus basse" style="left:${pncPct(mn * k)}%"></div>` : ''}
                ${!isNaN(mx) ? `<div class="tick max" title="Note la plus haute" style="left:calc(${pncPct(mx * k)}% - 2px)"></div>` : ''}
              </div>`
            : ''
        }
        <div class="sub">${parts.join(' · ')}</div>
      </div>`;
  }

  _render() {
    if (!this._hass || !this._config) return;
    const h = this._hass;
    const c = this._config.child;
    const cur = {
      key: 'current',
      gradesId: `sensor.${c}_grades`,
      label: h.states[`sensor.${c}_current_period`]?.state || 'Période en cours',
    };
    const prev = this._previousPeriods();
    const all = [...prev, cur];
    const sel = all.find((p) => p.key === this._period) || cur;

    const st = h.states[sel.gradesId];
    const list = ((st && st.attributes.grades) || [])
      .slice()
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));

    // Le nombre réel de notes est l'état du capteur ; l'attribut "grades" peut être tronqué
    const stateN = parseInt(st && st.state, 10);
    const total = !isNaN(stateN) && stateN >= list.length ? stateN : list.length;

    const max = Number(this._config.max_items) || 0;
    const shown = max > 0 && !this._expanded ? list.slice(0, max) : list;
    const hidden = list.length - shown.length;
    const colors = this._subjectColors();

    const chips =
      all.length > 1
        ? `<div class="chips">${all
            .map(
              (p) =>
                `<button class="chip ${p.key === sel.key ? 'on' : ''}" data-p="${pncEsc(p.key)}">${pncEsc(p.label)}</button>`
            )
            .join('')}</div>`
        : '';

    const legend = this._config.show_legend
      ? `<div class="legend">
          <span><i class="lg fill"></i>note</span>
          <span><i class="lg band"></i>min–max</span>
          <span><i class="lg cls"></i>classe</span>
          <span><i class="lg min"></i>la plus basse</span>
          <span><i class="lg max"></i>la plus haute</span>
        </div>`
      : '';

    const more =
      max > 0 && list.length > max
        ? `<button class="more" id="more">${
            this._expanded ? 'Réduire' : `Voir tout (${hidden} de plus)`
          }</button>`
        : '';

    this.shadowRoot.innerHTML = `
      <style>
        :host { display:block; }
        ha-card { padding: 14px 16px 10px; overflow: hidden; contain: paint; isolation: isolate; }
        .mut { color: var(--secondary-text-color); }
        .head { display:flex; align-items:center; justify-content:space-between; cursor:pointer; min-height:28px; }
        .title { display:flex; align-items:center; gap:8px; font-size:15px; font-weight:500; }
        .title ha-icon { --mdc-icon-size:20px; color:var(--secondary-text-color); }
        .title small { font-size:13px; font-weight:400; color:var(--secondary-text-color); }
        .count { display:inline-flex; align-items:center; gap:4px; font-size:13px; font-weight:500; color:var(--primary-color); }
        .count ha-icon { --mdc-icon-size:14px; }
        .chips { display:flex; flex-wrap:wrap; gap:6px; margin:8px 0 8px; }
        .chip { font:inherit; font-size:12px; padding:4px 10px; border-radius:999px; cursor:pointer;
                border:1px solid var(--divider-color); background:transparent; color:var(--secondary-text-color); }
        .chip.on { background:var(--primary-color); border-color:var(--primary-color); color:var(--text-primary-color, #fff); }
        .row { padding:8px 0; border-top:1px solid var(--divider-color); }
        .line { display:flex; justify-content:space-between; align-items:center; font-size:14px; }
        .subject { display:flex; align-items:center; gap:8px; }
        .subject i { width:8px; height:8px; border-radius:50%; display:inline-block; flex:none; }
        .val b { font-size:22px; font-weight:600; }
        .val .mut { font-size:14px; }
        .meta { font-size:12px; color:var(--secondary-text-color); margin:2px 0 0 16px; }
        .meta:empty { display:none; }
        .track { position:relative; height:10px; border-radius:5px; margin:8px 0 4px; background:var(--secondary-background-color, rgba(128,128,128,.12)); }
        .track .band { position:absolute; top:0; height:10px; border-radius:5px; background:rgba(128,128,128,.55); }
        .track .fill { position:absolute; top:3px; height:4px; border-radius:2px; left:0; }
        .tick { position:absolute; width:2px; }
        .tick.cls { top:-2px; height:14px; background:var(--primary-text-color); }
        .tick.min { top:0; height:10px; background:var(--error-color, #dc2626); }
        .tick.max { top:0; height:10px; background:var(--primary-color, #03a9f4); }
        .sub { font-size:12px; color:var(--secondary-text-color); }
        .more { display:block; width:100%; margin:4px 0 2px; padding:8px; font:inherit; font-size:13px; cursor:pointer;
                border:none; border-top:1px solid var(--divider-color); background:transparent; color:var(--primary-color); }
        .legend { display:flex; flex-wrap:wrap; gap:6px 14px; margin-top:6px; padding-top:10px; border-top:1px solid var(--divider-color);
                  font-size:12px; color:var(--secondary-text-color); }
        .lg { display:inline-block; vertical-align:middle; margin-right:5px; }
        .lg.fill { width:12px; height:4px; border-radius:2px; background:var(--success-color, #16a34a); }
        .lg.band { width:12px; height:8px; border-radius:3px; background:rgba(128,128,128,.55); }
        .lg.cls { width:2px; height:10px; background:var(--primary-text-color); }
        .lg.min { width:2px; height:10px; background:var(--error-color, #dc2626); }
        .lg.max { width:2px; height:10px; background:var(--primary-color, #03a9f4); }
        .empty { padding:16px 0 6px; color:var(--secondary-text-color); font-size:14px; }
        .version { margin-top:6px; text-align:right; font-size:10px; line-height:1.2; color:var(--disabled-text-color, var(--secondary-text-color)); opacity:.65; user-select:none; }
      </style>
      <ha-card>
        <div class="head" id="head">
          <div class="title">
            <ha-icon icon="mdi:clipboard-text"></ha-icon>
            <span>Notes</span>
            ${all.length > 1 ? '' : `<small>· ${pncEsc(sel.label)}</small>`}
          </div>
          <div class="count">${total} note${total > 1 ? 's' : ''}${
            total > list.length ? `&nbsp;<span class="mut">(${list.length} affichées)</span>` : ''
          }</div>
        </div>
        ${chips}
        ${
          list.length
            ? `${shown.map((g) => this._row(g, colors)).join('')}${more}${legend}`
            : `<div class="empty">Aucune note pour cette période.</div>`
        }
        ${this._config.show_version === true ? `<div class="version">v${pncEsc(PNC_VERSION)}</div>` : ''}
      </ha-card>`;

    this.shadowRoot.querySelectorAll('.chip').forEach((el) =>
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this._period = el.dataset.p;
        this._expanded = false;
        this._sig = '';
        this._render();
      })
    );
    const moreBtn = this.shadowRoot.getElementById('more');
    if (moreBtn) {
      moreBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this._expanded = !this._expanded;
        this._sig = '';
        this._render();
      });
    }
    this.shadowRoot.getElementById('head').addEventListener('click', () => {
      this.dispatchEvent(
        new CustomEvent('hass-more-info', {
          bubbles: true,
          composed: true,
          detail: { entityId: sel.gradesId },
        })
      );
    });
  }
}

class PronoteNotesCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = config;
    this._render();
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (this._form) this._form.hass = hass;
    if (first) this._render();
  }

  _render() {
    if (!this._hass || !this._config) return;
    if (!this._form) {
      this._form = document.createElement('ha-form');
      this._form.addEventListener('value-changed', (ev) => {
        ev.stopPropagation();
        this._config = ev.detail.value;
        this.dispatchEvent(
          new CustomEvent('config-changed', { detail: { config: this._config }, bubbles: true, composed: true })
        );
      });
      this.appendChild(this._form);

      // Schéma construit une seule fois pour ne pas perdre le focus pendant la saisie
      const states = this._hass.states;
      const children = Object.keys(states)
        .filter((id) => /^sensor\..+_overall_average$/.test(id))
        .map((id) => id.replace(/^sensor\./, '').replace(/_overall_average$/, ''));
      const child = this._config.child || children[0] || '';
      const prefix = `sensor.${child}_grades_`;
      const periodOpts = [{ value: 'current', label: 'Période en cours' }].concat(
        Object.keys(states)
          .filter((id) => id.startsWith(prefix))
          .map((id) => {
            const key = id.slice(prefix.length);
            return { value: key, label: states[id].attributes.period_name || pncPretty(key) };
          })
      );
      const labels = {
        child: 'Enfant (préfixe des capteurs)',
        default_period: 'Période par défaut',
        max_items: 'Notes affichées (0 = toutes)',
        show_legend: 'Afficher la légende',
        ok_threshold: 'Seuil rouge (en dessous de, /20)',
        show_version: 'Afficher la version',
      };
      this._form.schema = [
        {
          name: 'child',
          selector: { select: { mode: 'dropdown', custom_value: true, options: children.map((v) => ({ value: v, label: v })) } },
        },
        { name: 'default_period', selector: { select: { mode: 'dropdown', options: periodOpts } } },
        { name: 'max_items', selector: { number: { min: 0, max: 100, step: 1, mode: 'box' } } },
        { name: 'show_legend', selector: { boolean: {} } },
        { name: 'ok_threshold', selector: { number: { min: 0, max: 20, step: 0.5, mode: 'box' } } },
        { name: 'show_version', selector: { boolean: {} } },
      ];
      this._form.computeLabel = (s) => labels[s.name] || s.name;
    }
    this._form.hass = this._hass;
    this._form.data = this._config;
  }
}

customElements.define('pronote-evolution-notes-card', PronoteNotesCard);
customElements.define('pronote-evolution-notes-card-editor', PronoteNotesCardEditor);

window.customCards = window.customCards || [];
window.customCards.push({
  type: 'pronote-evolution-notes-card',
  name: 'Pronote – Notes',
  description: 'Liste des notes par période avec min, max et moyenne de classe',
  preview: false,
});

console.info(`%c PRONOTE-EVOLUTION-NOTES-CARD %c v${PNC_VERSION} `, 'background:#03a9f4;color:#fff', 'background:#333;color:#fff');
})();

/* ===== pronote-evolution-tabs-card.js ===== */
(() => {
/*
 * pronote-evolution-tabs-card.js  (v0.1.0)
 * Sélecteur d'enfants + carte d'en-tête + onglets segmentés (icônes, badges).
 * Chaque onglet affiche une autre carte (JS ou native). Éditeur visuel inclus.
 *
 * Ressource : /hacsfiles/ha-pronote-evolution-card/ha-pronote-evolution-card.js (type: module)
 *
 * Variables : dans tout le YAML de header / tabs, ${name}, ${slug} et les clés de
 * `vars` (par enfant) sont remplacées. Ex : sensor.pronote_nom_${slug}_class
 *
 * type: custom:pronote-evolution-tabs-card
 * children:
 *   - name: Enfant 1
 *     slug: enfant1            # facultatif (par défaut : le nom en minuscules)
 *     icon: mdi:account      # ou picture: /local/enfant1.jpg
 *     vars: { duolingo: sensor.xxx_duolingo_today_xp }
 *     badge: { entity: sensor.xxx, attribute: yyy }     # facultatif
 *     # header: {...}  et/ou  tabs: [...]  => remplace le modèle commun pour cet enfant
 *     # card: {...}  => vue à carte unique (sans en-tête ni onglets), ex. une pastille « Messages »
 *     # badge: { entities: [sensor.a, sensor.b] }  => somme des valeurs
 *     # badge: { entities: [...], unread: true }   => nombre de NON LUS (éléments dont read = false)
 * summary:                    # résumé intégré (avatar, classe, heures du jour / prochain jour, cours modifiés)
 *   class: sensor.xxx_${slug}_class
 *   updated: sensor.xxx
 *   today_hours: sensor.xxx
 *   today_cancelled: sensor.xxx          # nombre
 *   today_cancelled_text: sensor.xxx     # message (ex. « 1 cours annulé/modifié »)
 *   next_label: sensor.xxx               # ex. « Mercredi »
 *   next_hours: sensor.xxx
 *   next_cancelled: sensor.xxx
 *   next_cancelled_text: sensor.xxx
 *   average: sensor.xxx                  # (ou liste d'entités par priorité) affiché seulement si numérique
 *   average_prefix: sensor.xxx_overall_average   # prend la dernière période (3, 2, 1) non vide
 *                                        # (déduit automatiquement de `class` si absent : xxx_class -> xxx_overall_average)
 *   alert_tab: Cours                     # onglet ouvert au clic sur « cours modifié » (libellé, id ou index)
 *   navigation_path: /dashboard/xxx      # facultatif : tap sur le résumé
 * header:                     # (facultatif) carte supplémentaire sous le résumé
 *   type: custom:mushroom-template-card
 *   ...
 * default_tab: 0
 * show_icons: true
 * tabs:
 *   - label: Notes
 *     icon: mdi:school
 *     card: { type: custom:pronote-evolution-moyennes-card }
 *   - label: Messages
 *     icon: mdi:message-text
 *     badge: { entity: sensor.xxx, attribute: yyy }
 *     card: { type: custom:pronote-evolution-messagerie-card }
 *
 * show_version: true   => affiche la version en bas de la carte (défaut : false)
 *
 * Style (facultatif) : bar_color, active_color, text_color, active_text_color,
 *                      badge_color, chip_color, chip_active_color, radius
 *
 * Sans `children` : fonctionne comme avant (une seule vue, pas de sélecteur).
 */

const PTC_VERSION = "0.1.0";

class PronoteTabsCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._views = {};
    this._built = false;
  }

  static getConfigElement() {
    return document.createElement("pronote-evolution-tabs-card-editor");
  }

  static getStubConfig() {
    return {
      default_tab: 0,
      header: { type: "markdown", content: "Bonjour ${name}" },
      children: [
        { name: "Enfant 1", slug: "enfant1", icon: "mdi:account" },
        { name: "Enfant 2", slug: "enfant2", icon: "mdi:account" },
      ],
      tabs: [
        { label: "Notes", icon: "mdi:school", card: { type: "markdown", content: "Notes de ${name}" } },
        { label: "Messages", icon: "mdi:message-text", card: { type: "markdown", content: "Messages" } },
      ],
    };
  }

  setConfig(config) {
    const kids = config.children && config.children.length ? config.children : null;
    if (!kids && (!config.tabs || !config.tabs.length)) {
      throw new Error("Il faut `tabs` (ou `children` avec des tabs)");
    }
    this._config = config;
    this._children = kids || [{ name: "", slug: "" }];
    this._views = {};
    this._built = false;

    let idx = config.default_child ?? 0;
    try {
      const s = localStorage.getItem(this._storageKey());
      if (s !== null && this._children[Number(s)]) idx = Number(s);
    } catch (e) {}
    this._child = Math.min(idx, this._children.length - 1);
    if (this._hass) this._build();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._built) this._build();
    Object.values(this._views).forEach((v) => {
      if (v.header) v.header.hass = hass;
      if (v.summary) v.summary.update();
      Object.values(v.cards).forEach((c) => (c.hass = hass));
    });
    this._updateBadges();
  }

  getCardSize() {
    return 6;
  }

  /* ---------- utilitaires ---------- */

  _storageKey() {
    const k = this._config.storage_key || this._children.map((c) => c.slug || c.name).join(",");
    return "pronote-evolution-tabs-card:" + k;
  }

  _vars(child) {
    const name = child.name || "";
    const slug =
      child.slug ||
      name
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
    return { name, slug, ...(child.vars || {}) };
  }

  _subst(v, vars) {
    if (typeof v === "string") {
      return v.replace(/\$\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
    }
    if (Array.isArray(v)) return v.map((x) => this._subst(x, vars));
    if (v && typeof v === "object") {
      const o = {};
      for (const k in v) o[k] = this._subst(v[k], vars);
      return o;
    }
    return v;
  }

  _resolve(child) {
    const vars = this._vars(child);
    if (child.card) {
      return {
        single: true,
        header: null,
        summary: null,
        tabs: [{ label: "", card: this._subst(child.card, vars) }],
        badge: this._subst(child.badge || null, vars),
      };
    }
    return {
      single: false,
      summary: this._subst(child.summary || this._config.summary || null, vars),
      header: this._subst(child.header || this._config.header || null, vars),
      tabs: this._subst(child.tabs || this._config.tabs || [], vars),
      badge: this._subst(child.badge || null, vars),
    };
  }

  async _createCard(cfg) {
    const helpers = await window.loadCardHelpers();
    const card = helpers.createCardElement(cfg);
    card.hass = this._hass;
    return card;
  }

  /* ---------- construction ---------- */

  _build() {
    this._built = true;
    const c = this._config;
    const bar = c.bar_color || "rgba(0,0,0,0.30)";
    const active = c.active_color || "var(--card-background-color, #1c1c1c)";
    const text = c.text_color || "var(--secondary-text-color)";
    const activeText = c.active_text_color || "var(--primary-text-color)";
    const badgeColor = c.badge_color || "var(--primary-color)";
    const chipColor = c.chip_color || bar;
    const chipActive = c.chip_active_color || "var(--primary-color)";
    const radius = c.radius || "18px";

    this.shadowRoot.innerHTML = `
      <style>
        .children { display: flex; gap: 8px; margin: 0 0 12px 0; flex-wrap: wrap; }
        .children[hidden] { display: none; }
        .chip {
          position: relative;
          display: inline-flex; align-items: center; gap: 8px;
          padding: 8px 16px;
          border-radius: 999px;
          background: ${chipColor};
          color: ${text};
          font-weight: 700;
          cursor: pointer; user-select: none;
          transition: background .2s, color .2s;
        }
        .chip.active { background: ${chipActive}; color: var(--text-primary-color, #fff); }
        .chip ha-icon { --mdc-icon-size: 20px; }
        .chip img { width: 24px; height: 24px; border-radius: 50%; object-fit: cover; }
        .chip .badge { top: -5px; right: -3px; }

        .view { display: none; }
        .view.active { display: block; }
        .header { margin: 0 0 12px 0; }
        .header[hidden] { display: none; }

        .tabs {
          display: flex; gap: 4px; padding: 10px;
          background: ${bar};
          border-radius: ${radius};
          margin: 0 0 12px 0;
        }
        .tabs[hidden] { display: none; }
        .tab {
          position: relative; flex: 1; min-width: 0;
          display: flex; align-items: center; justify-content: center; gap: 6px;
          padding: 14px 6px;
          border-radius: calc(${radius} - 4px);
          font-weight: 700; font-size: 1.05em;
          color: ${text};
          cursor: pointer; user-select: none;
          transition: background .2s, color .2s;
        }
        .tab.active { background: ${active}; color: ${activeText}; }
        .tab ha-icon { --mdc-icon-size: 20px; flex-shrink: 0; }
        .tab .label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .badge {
          position: absolute; top: 4px; right: 8px;
          min-width: 18px; height: 18px; padding: 0 5px; box-sizing: border-box;
          border-radius: 9px;
          background: ${badgeColor}; color: #fff;
          font-size: 0.72em; font-weight: 700;
          display: inline-flex; align-items: center; justify-content: center;
        }
        .badge[hidden] { display: none; }
        @media (max-width: 480px) {
          .tab.has-icon { flex-direction: column; gap: 2px; padding: 10px 2px; font-size: 0.9em; }
        }
        .summary-wrap { margin: 0 0 12px 0; }
        .summary-wrap:empty { display: none; }
        .summary {
          background: var(--ha-card-background, var(--card-background-color, #1c1c1c));
          border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, rgba(127,127,127,.3)));
          border-radius: var(--ha-card-border-radius, 12px);
          padding: 10px 14px;
        }
        .summary.clickable { cursor: pointer; }
        .s-top { display: flex; align-items: center; gap: 10px; padding-bottom: 10px; }
        .s-avatar {
          width: 36px; height: 36px; border-radius: 50%; flex-shrink: 0; overflow: hidden;
          background: rgba(127,127,127,.18); color: var(--primary-color);
          display: flex; align-items: center; justify-content: center;
        }
        .s-avatar img { width: 100%; height: 100%; object-fit: cover; }
        .s-avatar ha-icon { --mdc-icon-size: 22px; }
        .s-id { flex: 1; min-width: 0; }
        .s-line { display: flex; align-items: center; gap: 8px; }
        .s-name { font-size: 1.25em; font-weight: 700; color: var(--primary-text-color); }
        .s-class {
          font-size: 1em; font-weight: 700; padding: 2px 12px; border-radius: 999px;
          background: rgba(127,127,127,.2); color: var(--secondary-text-color);
        }
        .s-upd { font-size: 0.78em; color: var(--secondary-text-color); margin-top: 2px; }
        .s-avg { display: flex; align-items: baseline; gap: 4px; white-space: nowrap; color: var(--primary-text-color); }
        .s-avg-v { font-size: 1.9em; font-weight: 700; line-height: 1; }
        .s-avg-t { font-size: 0.8em; font-weight: 500; color: var(--secondary-text-color); }
        .s-block { border-top: 1px solid var(--divider-color, rgba(127,127,127,.25)); cursor: pointer; }
        .s-row { display: flex; align-items: center; gap: 8px; min-height: 44px; }
        .s-lab { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
        .s-day { font-weight: 700; color: var(--primary-text-color); }
        .s-hours { font-size: 0.9em; color: var(--secondary-text-color); font-variant-numeric: tabular-nums; }
        .s-pill {
          display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;
          padding: 4px 8px; border-radius: 999px; font-weight: 700; font-size: 0.8em;
        }
        .s-pill ha-icon { --mdc-icon-size: 14px; flex-shrink: 0; }
        .s-pill.warn { background: rgba(255,167,38,.16); color: #ffb74d; }
        .s-pill.bad { background: rgba(244,67,54,.18); color: #ff8a80; }
        .s-go { --mdc-icon-size: 18px; flex-shrink: 0; color: var(--secondary-text-color); opacity: 0.7; }
        .s-block[hidden], .s-class[hidden], .s-upd[hidden], .s-avg[hidden], .s-pill[hidden] { display: none; }
        .version { text-align: right; font-size: 0.7em; opacity: 0.5; margin-top: 8px; }
        .version[hidden] { display: none; }
        .content > div { display: none; }
        .content > div.active { display: block; }
      </style>
      <div class="children"></div>
      <div class="views"></div>
      <div class="version" ${c.show_version === true ? "" : "hidden"}>pronote-evolution-tabs-card v${PTC_VERSION}</div>
    `;

    const chips = this.shadowRoot.querySelector(".children");
    chips.hidden = this._children.length < 2;
    this._children.forEach((kid, i) => {
      const chip = document.createElement("div");
      chip.className = "chip";
      chip.dataset.i = i;
      if (kid.picture) {
        const img = document.createElement("img");
        img.src = kid.picture;
        chip.appendChild(img);
      } else if (kid.icon) {
        const ic = document.createElement("ha-icon");
        ic.setAttribute("icon", kid.icon);
        chip.appendChild(ic);
      }
      const lab = document.createElement("span");
      lab.textContent = kid.name || "";
      chip.appendChild(lab);
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.hidden = true;
      chip.appendChild(badge);
      chip.addEventListener("click", () => this._showChild(i));
      chips.appendChild(chip);
    });

    this._showChild(this._child, false);
  }

  _showChild(i, save = true) {
    this._child = i;
    if (save) {
      try {
        localStorage.setItem(this._storageKey(), String(i));
      } catch (e) {}
    }
    this.shadowRoot
      .querySelectorAll(".chip")
      .forEach((el) => el.classList.toggle("active", Number(el.dataset.i) === i));
    this._ensureView(i);
    Object.entries(this._views).forEach(([k, v]) => v.el.classList.toggle("active", Number(k) === i));
  }

  _ensureView(i) {
    if (this._views[i]) return this._views[i];
    const child = this._children[i];
    const r = this._resolve(child);
    const c = this._config;

    const el = document.createElement("div");
    el.className = "view";
    const headerEl = document.createElement("div");
    headerEl.className = "header";
    const tabsEl = document.createElement("div");
    tabsEl.className = "tabs";
    const contentEl = document.createElement("div");
    contentEl.className = "content";
    const summaryEl = document.createElement("div");
    summaryEl.className = "summary-wrap";
    el.append(summaryEl, headerEl, tabsEl, contentEl);

    const view = { el, headerEl, tabsEl, contentEl, tabs: r.tabs, cards: {}, header: null, summary: null, active: 0, badge: r.badge };

    if (r.summary) {
      view.summary = this._buildSummary(child, r.summary, () => this._goToTab(view, r.summary.alert_tab));
      summaryEl.appendChild(view.summary.el);
      view.summary.update();
    }

    if (r.header) {
      this._createCard(r.header).then((card) => {
        view.header = card;
        headerEl.appendChild(card);
      });
    } else {
      headerEl.hidden = true;
    }
    if (!r.tabs.length || r.single) tabsEl.hidden = true;

    r.tabs.forEach((t, j) => {
      const tab = document.createElement("div");
      tab.className = "tab";
      if (t.icon && c.show_icons !== false) {
        tab.classList.add("has-icon");
        const ic = document.createElement("ha-icon");
        ic.setAttribute("icon", t.icon);
        tab.appendChild(ic);
      }
      const lab = document.createElement("span");
      lab.className = "label";
      lab.textContent = t.label || "";
      tab.appendChild(lab);
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.hidden = true;
      tab.appendChild(badge);
      tab.addEventListener("click", () => this._selectTab(view, j));
      tabsEl.appendChild(tab);
      contentEl.appendChild(document.createElement("div"));
    });

    this.shadowRoot.querySelector(".views").appendChild(el);
    this._views[i] = view;
    view.active = Math.min(child.default_tab ?? c.default_tab ?? 0, Math.max(r.tabs.length - 1, 0));
    this._selectTab(view, view.active);
    this._updateBadges();
    return view;
  }

  _goToTab(view, key) {
    const k = String(key ?? "cours").toLowerCase();
    const j = /^\d+$/.test(k)
      ? Number(k)
      : view.tabs.findIndex(
          (t) => String(t.id || "").toLowerCase() === k || String(t.label || "").toLowerCase() === k
        );
    if (j < 0 || !view.tabs[j]) return;
    this._selectTab(view, j);
    if (view.tabsEl.scrollIntoView) view.tabsEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async _selectTab(view, j) {
    if (!view.tabs[j]) return;
    view.active = j;
    [...view.tabsEl.children].forEach((el, k) => el.classList.toggle("active", k === j));
    [...view.contentEl.children].forEach((el, k) => el.classList.toggle("active", k === j));
    if (!view.cards[j]) {
      const card = await this._createCard(view.tabs[j].card);
      view.cards[j] = card;
      view.contentEl.children[j].appendChild(card);
    }
  }

  /* ---------- résumé ---------- */

  _buildSummary(child, cfg, onAlert) {
    const vars = this._vars(child);
    const el = document.createElement("div");
    el.className = "summary";
    const rowHtml = '<div class="s-row"><div class="s-lab"><span class="s-day"></span><span class="s-hours"></span></div><span class="s-pill" hidden><ha-icon icon="mdi:alert-circle-outline"></ha-icon><span class="s-pill-t"></span></span><ha-icon class="s-go" icon="mdi:chevron-right"></ha-icon></div>';
    el.innerHTML = `
      <div class="s-top">
        <div class="s-avatar"></div>
        <div class="s-id">
          <div class="s-line"><span class="s-name"></span><span class="s-class" hidden></span></div>
          <div class="s-upd" hidden></div>
        </div>
        <div class="s-avg" hidden><span class="s-avg-v"></span><span class="s-avg-t"></span></div>
      </div>
      <div class="s-block" data-k="today">${rowHtml}</div>
      <div class="s-block" data-k="next">${rowHtml}</div>
    `;
    const q = (sel) => el.querySelector(sel);
    q(".s-name").textContent = vars.name;
    el.querySelectorAll(".s-block").forEach((a) =>
      a.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (onAlert) onAlert();
      })
    );

    const av = q(".s-avatar");
    if (child.picture) {
      const img = document.createElement("img");
      img.src = child.picture;
      av.appendChild(img);
    } else {
      const ic = document.createElement("ha-icon");
      ic.setAttribute("icon", child.icon || "mdi:account");
      av.appendChild(ic);
    }

    if (cfg.navigation_path) {
      el.classList.add("clickable");
      el.addEventListener("click", () => {
        history.pushState(null, "", cfg.navigation_path);
        window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
      });
    }

    const st = (id) => {
      if (!id || !this._hass) return null;
      const s = this._hass.states[id];
      if (!s) return null;
      const v = s.state;
      return v === undefined || v === null || v === "" || v === "unknown" || v === "unavailable" || v === "none" || v === "None" ? null : v;
    };

    const avgCandidates = () => {
      const out = [];
      const add = (id) => {
        if (id && !out.includes(id)) out.push(id);
      };
      if (Array.isArray(cfg.average)) cfg.average.forEach(add);
      else add(cfg.average);

      let prefix = cfg.average_prefix;
      if (!prefix && cfg.class) {
        const m = String(cfg.class).match(/^(.*)_class$/);
        if (m) prefix = m[1] + "_overall_average";
      }
      if (prefix && this._hass) {
        const num = (id) => {
          const m =
            id.match(/(\d+)$/) || String((this._hass.states[id].attributes || {}).period_key || "").match(/(\d+)$/);
          return m ? Number(m[1]) : -1;
        };
        Object.keys(this._hass.states)
          .filter((id) => id.startsWith(prefix))
          .sort((x, y) => num(y) - num(x))
          .forEach(add);
      }
      return out;
    };

    const block = (k, hoursId, labelId, cntId, txtId, defLabel) => {
      const b = q(`.s-block[data-k="${k}"]`);
      b.hidden = !(hoursId || cntId);
      b.querySelector(".s-day").textContent = (labelId && st(labelId)) || defLabel;
      const h = st(hoursId);
      b.querySelector(".s-hours").textContent = h ? String(h).replace(/\s+-\s+/g, " – ") : "—";
      const n = parseInt(st(cntId), 10) || 0;
      const al = b.querySelector(".s-pill");
      al.hidden = n <= 0;
      al.classList.toggle("bad", n >= 2);
      al.classList.toggle("warn", n === 1);
      const full = st(txtId) || `${n} cours annulé${n > 1 ? "s" : ""}/modifié${n > 1 ? "s" : ""}`;
      if (n > 0) al.querySelector(".s-pill-t").textContent = `${n} annulé${n > 1 ? "s" : ""}`;
      b.title = n > 0 ? full : "";
    };

    const update = () => {
      if (!this._hass) return;
      const cls = st(cfg.class);
      const c = q(".s-class");
      c.hidden = !cls;
      c.textContent = cls || "";

      const upd = st(cfg.updated);
      const u = q(".s-upd");
      u.hidden = !upd;
      u.textContent = upd ? `MàJ ${upd}` : "";

      const a = q(".s-avg");
      let n = NaN;
      let tag = "";
      for (const id of avgCandidates()) {
        const v = st(id);
        const x = v === null ? NaN : parseFloat(String(v).replace(",", "."));
        if (!isNaN(x)) {
          n = x;
          const pk = String((this._hass.states[id].attributes || {}).period_key || "");
          const m = pk.match(/(trimestre|semestre)_?(\d+)$/i) || id.match(/(trimestre|semestre)_?(\d+)$/i);
          tag = m ? `${m[1][0].toUpperCase()}${m[2]}` : "";
          break;
        }
      }
      a.hidden = isNaN(n);
      a.querySelector(".s-avg-v").textContent = isNaN(n) ? "" : String(Math.round(n * 100) / 100).replace(".", ",");
      a.querySelector(".s-avg-t").textContent = isNaN(n) ? "" : tag;

      block("today", cfg.today_hours, null, cfg.today_cancelled, cfg.today_cancelled_text, "Aujourd'hui");
      block("next", cfg.next_hours, cfg.next_label, cfg.next_cancelled, cfg.next_cancelled_text, "Prochain cours");
    };

    return { el, update };
  }

  /* ---------- badges ---------- */

  _unreadCount(entity, attribute) {
    const st = this._hass && this._hass.states[entity];
    if (!st) return 0;
    const isItem = (x) => x && typeof x === "object" && ("read" in x || "is_read" in x);
    const list = attribute
      ? st.attributes[attribute]
      : Object.values(st.attributes).find((v) => Array.isArray(v) && v.some(isItem));
    if (!Array.isArray(list)) return 0;
    return list.filter((x) => {
      if (!isItem(x)) return false;
      const r = "read" in x ? x.read : x.is_read;
      return !(r === true || r === "true" || r === 1);
    }).length;
  }

  _rawBadge(entity, attribute) {
    const st = this._hass && this._hass.states[entity];
    if (!st) return undefined;
    let v = attribute ? st.attributes[attribute] : st.state;
    if (Array.isArray(v)) v = v.length;
    return v;
  }

  _badgeValue(b) {
    if (!b || !this._hass) return null;
    if (b.unread) {
      const ents = Array.isArray(b.entities) ? b.entities : b.entity ? [b.entity] : [];
      const total = ents.reduce((sum, e) => sum + this._unreadCount(e, b.attribute), 0);
      if (total <= 0) return null;
      return total > 99 ? "99+" : String(total);
    }
    if (Array.isArray(b.entities)) {
      let total = 0;
      b.entities.forEach((e) => {
        const n = Number(this._rawBadge(e, b.attribute));
        if (!isNaN(n)) total += n;
      });
      if (total <= 0) return null;
      return total > 99 ? "99+" : String(total);
    }
    if (!b.entity) return null;
    const v = this._rawBadge(b.entity, b.attribute);
    if (v === undefined || v === null || v === "" || v === "unknown" || v === "unavailable") return null;
    if (v === 0 || v === "0" || v === false) return null;
    if (typeof v === "number" && v > 99) return "99+";
    return String(v);
  }

  _setBadge(el, v) {
    if (!el) return;
    el.hidden = v === null;
    el.textContent = v === null ? "" : v;
  }

  _updateBadges() {
    if (!this._built) return;
    this._children.forEach((kid, i) => {
      const b = this._subst(kid.badge || null, this._vars(kid));
      this._setBadge(this.shadowRoot.querySelector(`.chip[data-i="${i}"] .badge`), this._badgeValue(b));
    });
    Object.values(this._views).forEach((view) =>
      view.tabs.forEach((t, j) =>
        this._setBadge(view.tabsEl.children[j]?.querySelector(".badge"), this._badgeValue(t.badge))
      )
    );
  }
}

/* ---------------------------------------------------------------- */
/*                         Éditeur visuel                            */
/* ---------------------------------------------------------------- */

const PTC_GLOBAL_SCHEMA = [
  { name: "default_tab", selector: { number: { min: 0, max: 20, mode: "box" } } },
  { name: "show_icons", selector: { boolean: {} } },
  { name: "show_version", selector: { boolean: {} } },
  { name: "bar_color", selector: { text: {} } },
  { name: "active_color", selector: { text: {} } },
  { name: "text_color", selector: { text: {} } },
  { name: "active_text_color", selector: { text: {} } },
  { name: "badge_color", selector: { text: {} } },
  { name: "chip_color", selector: { text: {} } },
  { name: "chip_active_color", selector: { text: {} } },
  { name: "radius", selector: { text: {} } },
];

const PTC_TAB_SCHEMA = [
  { name: "label", selector: { text: {} } },
  { name: "icon", selector: { icon: {} } },
  { name: "badge_entity", selector: { entity: {} } },
  { name: "badge_attribute", selector: { text: {} } },
  { name: "badge_unread", selector: { boolean: {} } },
];

const PTC_CHILD_SCHEMA = [
  { name: "name", selector: { text: {} } },
  { name: "slug", selector: { text: {} } },
  { name: "icon", selector: { icon: {} } },
  { name: "badge_entity", selector: { entity: {} } },
  { name: "badge_attribute", selector: { text: {} } },
  { name: "badge_unread", selector: { boolean: {} } },
];

const PTC_LABELS = {
  default_tab: "Onglet par défaut (0 = premier)",
  show_icons: "Afficher les icônes",
  show_version: "Afficher la version",
  bar_color: "Couleur de la barre",
  active_color: "Couleur de l'onglet actif",
  text_color: "Couleur du texte",
  active_text_color: "Couleur du texte actif",
  badge_color: "Couleur du badge",
  chip_color: "Couleur du sélecteur d'enfants",
  chip_active_color: "Couleur de l'enfant sélectionné",
  radius: "Arrondi (ex. 18px)",
  label: "Libellé",
  icon: "Icône",
  badge_entity: "Badge : entité",
  badge_attribute: "Badge : attribut (facultatif)",
  badge_unread: "Badge : non lus seulement",
  name: "Prénom",
  slug: "Identifiant (remplace ${slug}, ex. enfant1)",
};

class PronoteTabsCardEditor extends HTMLElement {
  _norm(o) {
    return JSON.stringify(o, (k, v) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.keys(v).sort().reduce((a, key) => ((a[key] = v[key]), a), {})
        : v
    );
  }

  setConfig(config) {
    // HA nous renvoie notre propre modification : on l'ignore pour garder les mêmes objets
    // (sinon les champs modifient une ancienne copie et seule la 1re frappe est enregistrée).
    if (this._rendered && this._lastEmitted === this._norm(config)) return;
    this._config = JSON.parse(JSON.stringify(config));
    if (!this._config.tabs) this._config.tabs = [];
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    (this._forms || []).forEach((f) => (f.hass = hass));
    (this._yamls || []).forEach((y) => (y.hass = hass));
  }

  _emit() {
    const out = JSON.parse(JSON.stringify(this._config));
    this._lastEmitted = this._norm(out);
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config: out },
        bubbles: true,
        composed: true,
      })
    );
  }

  /* --- petits constructeurs --- */

  _form(schema, data, onChange) {
    const f = document.createElement("ha-form");
    f.hass = this._hass;
    f.schema = schema;
    f.computeLabel = (s) => PTC_LABELS[s.name] || s.name;
    f.data = data;
    f.addEventListener("value-changed", (ev) => {
      ev.stopPropagation();
      f.data = ev.detail.value; // garde le formulaire synchronisé avec la saisie
      onChange(ev.detail.value);
    });
    this._forms.push(f);
    return f;
  }

  _yaml(value, onChange) {
    const y = document.createElement("ha-yaml-editor");
    y.hass = this._hass;
    y.defaultValue = value ?? {};
    y.addEventListener("value-changed", (ev) => {
      ev.stopPropagation();
      if (ev.detail.isValid === false) return;
      onChange(ev.detail.value);
    });
    this._yamls.push(y);
    return y;
  }

  _block(title, key) {
    const det = document.createElement("details");
    det.className = "ptc-block";
    det.open = !!this._open[key];
    det.addEventListener("toggle", () => (this._open[key] = det.open));
    const sum = document.createElement("summary");
    sum.textContent = title;
    det.appendChild(sum);
    return { det, sum };
  }

  _title(txt) {
    const t = document.createElement("div");
    t.className = "ptc-card-title";
    t.textContent = txt;
    return t;
  }

  _buttons(det, arr, i, prefix) {
    const row = document.createElement("div");
    row.className = "ptc-row";
    const mk = (txt, cls, fn) => {
      const b = document.createElement("button");
      b.textContent = txt;
      if (cls) b.className = cls;
      b.addEventListener("click", fn);
      row.appendChild(b);
    };
    const move = (d) => {
      const j = i + d;
      if (j < 0 || j >= arr.length) return;
      [arr[i], arr[j]] = [arr[j], arr[i]];
      delete this._open[`${prefix}-${i}`];
      this._open[`${prefix}-${j}`] = true;
      this._emit();
      this._render();
    };
    mk("↑ Monter", "", () => move(-1));
    mk("↓ Descendre", "", () => move(1));
    mk("Supprimer", "danger", () => {
      if (prefix === "tab" && arr.length <= 1 && !(this._config.children || []).length) return;
      arr.splice(i, 1);
      this._open = {};
      if (prefix === "child" && !arr.length) delete this._config.children;
      this._emit();
      this._render();
    });
    det.appendChild(row);
  }

  _addButton(txt, fn) {
    const b = document.createElement("button");
    b.textContent = txt;
    b.style.cssText =
      "width:100%;padding:10px;margin-top:8px;border-radius:8px;cursor:pointer;background:var(--secondary-background-color);color:var(--primary-text-color);border:1px solid var(--divider-color);";
    b.addEventListener("click", fn);
    return b;
  }

  /* --- rendu --- */

  _render() {
    this._rendered = true;
    this._open = this._open || {};
    this._forms = [];
    this._yamls = [];
    this.innerHTML = "";

    const style = document.createElement("style");
    style.textContent = `
      .ptc-block { border: 1px solid var(--divider-color); border-radius: 12px; padding: 4px 12px 12px; margin: 12px 0; }
      .ptc-block summary { cursor: pointer; font-weight: 500; padding: 10px 0; }
      .ptc-row { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
      .ptc-row button {
        background: var(--secondary-background-color); color: var(--primary-text-color);
        border: 1px solid var(--divider-color); border-radius: 8px; padding: 8px 12px; cursor: pointer;
      }
      .ptc-row button.danger { color: var(--error-color); }
      .ptc-card-title { margin: 14px 0 6px; font-weight: 500; }
      .ptc-h { margin: 22px 0 4px; font-size: 1.1em; font-weight: 600; }
      .ptc-hint { font-size: 0.85em; color: var(--secondary-text-color); margin-bottom: 6px; }
    `;
    this.appendChild(style);

    // --- options globales
    const cfg = this._config;
    const data = { default_tab: cfg.default_tab ?? 0, show_icons: cfg.show_icons !== false, show_version: cfg.show_version === true };
    PTC_GLOBAL_SCHEMA.forEach((s) => {
      if (!(s.name in data)) data[s.name] = cfg[s.name];
    });
    this.appendChild(
      this._form(PTC_GLOBAL_SCHEMA, data, (v) => {
        PTC_GLOBAL_SCHEMA.forEach((s) => {
          const val = v[s.name];
          if (val === "" || val === undefined || val === null) delete cfg[s.name];
          else cfg[s.name] = val;
        });
        if (cfg.show_icons === true) delete cfg.show_icons;
        if (cfg.show_version === false) delete cfg.show_version;
        this._emit();
      })
    );

    // --- enfants
    const h1 = document.createElement("div");
    h1.className = "ptc-h";
    h1.textContent = "Enfants";
    this.appendChild(h1);
    const hint = document.createElement("div");
    hint.className = "ptc-hint";
    hint.textContent =
      "Dans le YAML des cartes, ${slug}, ${name} et les variables ci-dessous sont remplacés pour chaque enfant.";
    this.appendChild(hint);

    (cfg.children || []).forEach((kid, i) => this.appendChild(this._childBlock(kid, i)));
    this.appendChild(
      this._addButton("+ Ajouter un enfant", () => {
        cfg.children = cfg.children || [];
        cfg.children.push({ name: "Nouvel enfant", slug: "" });
        this._open[`child-${cfg.children.length - 1}`] = true;
        this._emit();
        this._render();
      })
    );

    // --- en-tête commun
    const h2 = document.createElement("div");
    h2.className = "ptc-h";
    h2.textContent = "Carte d'en-tête (commune)";
    this.appendChild(h2);
    const hb = this._block("En-tête (YAML, ex. mushroom-template-card)", "header");
    hb.det.appendChild(
      this._yaml(cfg.header, (v) => {
        if (v && Object.keys(v).length) cfg.header = v;
        else delete cfg.header;
        this._emit();
      })
    );
    this.appendChild(hb.det);

    // --- résumé commun
    const hs = this._block("Résumé de l'enfant (YAML : heures du jour / prochain jour, cours modifiés)", "summary");
    hs.det.appendChild(
      this._yaml(cfg.summary, (v) => {
        if (v && Object.keys(v).length) cfg.summary = v;
        else delete cfg.summary;
        this._emit();
      })
    );
    this.appendChild(hs.det);

    // --- onglets
    const h3 = document.createElement("div");
    h3.className = "ptc-h";
    h3.textContent = "Onglets (communs)";
    this.appendChild(h3);
    cfg.tabs.forEach((tab, i) => this.appendChild(this._tabBlock(tab, i)));
    this.appendChild(
      this._addButton("+ Ajouter un onglet", () => {
        cfg.tabs.push({ label: "Nouvel onglet", card: { type: "markdown", content: "..." } });
        this._open[`tab-${cfg.tabs.length - 1}`] = true;
        this._emit();
        this._render();
      })
    );
  }

  _childBlock(kid, i) {
    const { det, sum } = this._block(`${i + 1}. ${kid.name || "Enfant"}`, `child-${i}`);
    det.appendChild(
      this._form(
        PTC_CHILD_SCHEMA,
        {
          name: kid.name,
          slug: kid.slug,
          icon: kid.icon,
          badge_entity: kid.badge?.entity,
          badge_attribute: kid.badge?.attribute,
          badge_unread: !!kid.badge?.unread,
        },
        (v) => {
          kid.name = v.name || "";
          if (v.slug) kid.slug = v.slug;
          else delete kid.slug;
          if (v.icon) kid.icon = v.icon;
          else delete kid.icon;
          if (v.badge_entity) {
            kid.badge = { entity: v.badge_entity };
            if (v.badge_attribute) kid.badge.attribute = v.badge_attribute;
            if (v.badge_unread) kid.badge.unread = true;
          } else if (!kid.badge || !kid.badge.entities) delete kid.badge;
          sum.textContent = `${i + 1}. ${kid.name || "Enfant"}`;
          this._emit();
        }
      )
    );
    det.appendChild(this._title("Variables (YAML, facultatif) — ex. duolingo: sensor.xxx"));
    det.appendChild(
      this._yaml(kid.vars, (v) => {
        if (v && Object.keys(v).length) kid.vars = v;
        else delete kid.vars;
        this._emit();
      })
    );
    det.appendChild(this._title("Carte unique (YAML, facultatif) — remplace en-tête et onglets"));
    det.appendChild(
      this._yaml(kid.card, (v) => {
        if (v && Object.keys(v).length) kid.card = v;
        else delete kid.card;
        this._emit();
      })
    );
    this._buttons(det, this._config.children, i, "child");
    return det;
  }

  _tabBlock(tab, i) {
    const { det, sum } = this._block(`${i + 1}. ${tab.label || "Onglet"}`, `tab-${i}`);
    det.appendChild(
      this._form(
        PTC_TAB_SCHEMA,
        {
          label: tab.label,
          icon: tab.icon,
          badge_entity: tab.badge?.entity,
          badge_attribute: tab.badge?.attribute,
          badge_unread: !!tab.badge?.unread,
        },
        (v) => {
          tab.label = v.label || "";
          if (v.icon) tab.icon = v.icon;
          else delete tab.icon;
          if (v.badge_entity) {
            tab.badge = { entity: v.badge_entity };
            if (v.badge_attribute) tab.badge.attribute = v.badge_attribute;
            if (v.badge_unread) tab.badge.unread = true;
          } else delete tab.badge;
          sum.textContent = `${i + 1}. ${tab.label || "Onglet"}`;
          this._emit();
        }
      )
    );
    det.appendChild(this._title("Carte affichée (YAML)"));
    det.appendChild(
      this._yaml(tab.card, (v) => {
        tab.card = v;
        this._emit();
      })
    );
    this._buttons(det, this._config.tabs, i, "tab");
    return det;
  }
}

console.info(`%c PRONOTE-EVOLUTION-TABS-CARD %c v${PTC_VERSION} `, "color:white;background:#2e7d32;font-weight:700", "color:#2e7d32");

customElements.define("pronote-evolution-tabs-card", PronoteTabsCard);
customElements.define("pronote-evolution-tabs-card-editor", PronoteTabsCardEditor);
window.customCards = window.customCards || [];
window.customCards.push({
  type: "pronote-evolution-tabs-card",
  name: "Pronote Tabs",
  description: "Sélecteur d'enfants, en-tête et onglets segmentés (icônes, badges)",
  preview: false,
});
})();
