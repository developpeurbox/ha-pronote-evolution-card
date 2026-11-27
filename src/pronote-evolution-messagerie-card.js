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