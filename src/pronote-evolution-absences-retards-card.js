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
