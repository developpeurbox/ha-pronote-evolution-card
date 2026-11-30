/*
 * pronote-evolution-messagerie-card.js  v0.2.1
 * Messagerie Pronote multi-enfants : informations, sondages et discussions, onglets par enfant (+ « Tous »),
 * popup de lecture (ou de conversation pour les discussions) centrée au clic.
 *
 * Ressource : /hacsfiles/ha-pronote-evolution-card/ha-pronote-evolution-card.js (type: module)
 *
 * type: custom:pronote-evolution-messagerie-card
 * title: Messagerie
 * max_items: 5
 * default_child: all          # all (défaut) ou le nom d'un enfant
 * show_version: false        # true = affiche la version en bas de la carte
 * show_discussions: true     # false = masquer les discussions (capteur « Messagerie »)
 * default_filter: all        # all (défaut) | messages | discussions (filtres Tout / Messages / Discussions avec compteurs)
 * children:
 *   - child: pronote_nom_enfant1     # préfixe des capteurs (sensor.<child>_information_and_surveys)
 *     name: Enfant 1                 # optionnel (sinon le surnom Pronote)
 *   - child: pronote_nom_enfant2
 *
 * Un seul enfant : child: pronote_nom_enfant1   (à la racine de la carte)
 * Le capteur des discussions est détecté automatiquement ; sinon : messages_entity: sensor.xxx (dans l'enfant)
 * Éditeur visuel disponible (liste des enfants détectés, ajout / suppression).
 *
 * Bouton « Lu ✓ » / « Marquer comme lu » (messages et discussions non lus) -> action pronote.mark_as_read
 * (hass-pronote 2.8+ : kind = information | discussion, key, read, acknowledge). Marquer une discussion la marque
 * en entier. Pour une information qui demande un accusé de réception, il est envoyé en même temps.
 * mark_as_read_service: pronote.mark_as_read      # défaut
 * mark_as_read_data:                              # facultatif : surcharge des champs envoyés
 *   acknowledge: false                            # variables : {key} {entity} {title} {author} {date} {kid} {kind}
 *
 * Anciennes syntaxes toujours acceptées : entity: sensor.xxx_information_and_surveys (à la racine ou dans un enfant)
 */
const VERSION = "0.2.1";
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
    if (!children && (config.child || config.entity))
      children = [{ child: config.child, entity: config.entity, messages_entity: config.messages_entity, name: config.name }];
    if (!children || !children.length) throw new Error("Renseigne 'child' (ex. pronote_nom_prenom) ou 'children'");
    // child: pronote_nom_prenom  ->  entity: sensor.pronote_nom_prenom_information_and_surveys
    children = children.map((c) => {
      const o = typeof c === "string" ? { child: c } : { ...c };
      if (o.child) {
        const k = String(o.child).replace(/^sensor\./, "").replace(/_information_and_surveys$/, "");
        o.entity = `sensor.${k}_information_and_surveys`;
      }
      return o;
    });
    this._config = { title: "Messagerie", max_items: 5, default_child: "all", show_discussions: true, default_filter: "all", ...config, children };
    this._sel = this._config.default_child;
    this._filter = this._config.default_filter === "messages" ? "infos" : this._config.default_filter;
    this._open = null;
    this._expanded = false;
    this._done = this._done || new Set();
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
  }

  set hass(hass) {
    this._hass = hass;
    const ids = this._config.children.flatMap((c) => [c.entity, this._msgEntity(c)]).filter(Boolean);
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

  // Capteur des discussions : explicite, sinon « sensor.<enfant>_messagerie », sinon n'importe quel capteur
  // du même enfant qui porte un attribut « discussions » (le nom varie selon les versions de hass-pronote)
  _msgEntity(c) {
    if (this._config.show_discussions === false) return null;
    if (c.messages_entity) return c.messages_entity;
    const states = this._hass?.states || {};
    const m = String(c.entity || "").match(/^sensor\.(.+)_information_and_surveys$/);
    if (!m) return null;
    const guess = [`sensor.${m[1]}_discussions`, `sensor.${m[1]}_messagerie`].find((id) => states[id]);
    if (guess) return guess;
    this._msgCache = this._msgCache || {};
    const hit = this._msgCache[c.entity];
    if (hit && (hit.id ? states[hit.id] : Date.now() - hit.t < 30000)) return hit.id;
    const has = (id) => Array.isArray(states[id]?.attributes?.discussions);
    const full = states[c.entity]?.attributes?.full_name;
    const ids = Object.keys(states);
    const id =
      ids.find((i) => i.startsWith(`sensor.${m[1]}_`) && has(i)) ||
      ids.find((i) => full && has(i) && states[i].attributes.full_name === full) ||
      null;
    this._msgCache[c.entity] = { id, t: Date.now() };
    return id;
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
      ackRequired: !!i.acknowledgment_required,
      category: i.category || "",
      attachments: i.attachments || [],
    }));
    const mid = this._msgEntity(c);
    const b = (mid && this._hass?.states[mid]?.attributes) || {};
    const msgs = (b.discussions || []).map((d) => {
      const thread = (d.messages || [])
        .map((x) => ({ mine: !x.author, author: x.author || name, date: x.date, content: x.content || "" }))
        .sort((p, q) => new Date(p.date || 0) - new Date(q.date || 0));
      const last = thread[thread.length - 1];
      // Interlocuteur : celui qui a créé la discussion, sinon le dernier correspondant qui a écrit
      const peer = d.creator || [...thread].reverse().find((x) => !x.mine)?.author || name;
      const uid = `${mid}|${d.key}|${d.unread}`; // le nombre de non lus change -> nouvelle entrée, le « lu » local ne colle pas
      return {
        kid: name,
        entity: mid,
        key: d.key ?? "",
        uid,
        ackRequired: false,
        discussion: true,
        title: d.subject || d.title || "(sans objet)",
        author: peer,
        date: d.last_date || last?.date || d.date,
        content: last ? (last.mine ? `${name} : ` : "") + last.content : d.last_message || "",
        thread,
        count: Number(d.message_count) || thread.length,
        closed: !!d.closed,
        read: !(Number(d.unread) > 0 || d.unread === true) || this._done.has(uid),
        confirmable: true,
        survey: false,
        category: "",
        attachments: [],
      };
    });
    return [...infos, ...msgs];
  }

  async _confirm(m, btn) {
    const cfg = this._config;
    if (!m.key) {
      this.dispatchEvent(
        new CustomEvent("hass-notification", {
          detail: { message: "Pronote : attribut « key » absent sur ce message (voir les attributs du capteur)" },
          bubbles: true,
          composed: true,
        })
      );
      return;
    }
    // L'action pronote.mark_as_read exige « kind » ; l'accusé de réception n'est envoyé que pour les
    // informations qui en demandent un (sinon elles restent non lues).
    const kind = m.discussion ? "discussion" : "information";
    const vars = { key: m.key, entity: m.entity, title: m.title, author: m.author, date: m.date, kid: m.kid, kind };
    const fill = (v) => (typeof v === "string" ? v.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "") : v);
    const over = Object.fromEntries(Object.entries(cfg.mark_as_read_data || {}).map(([k, v]) => [k, fill(v)]));
    const data = { kind, key: String(m.key), read: true, acknowledge: !!m.ackRequired, ...over };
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
    const withDisc = this._config.show_discussions !== false;
    const flt = withDisc ? this._filter : "all";
    const items = pool
      .filter((i) => flt === "all" || (flt === "discussions" ? i.discussion : !i.discussion))
      .sort((x, y) => new Date(y.date || 0) - new Date(x.date || 0));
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

    const fchip = (id, label, list) => {
      const nu = unread(list);
      return `<button class="fchip ${flt === id ? "on" : ""}" data-filter="${id}">${label}<span class="n">${list.length}</span>${
        nu ? `<span class="badge">${nu}</span>` : ""
      }</button>`;
    };
    const filters = withDisc
      ? `<div class="filters">${fchip("all", "Tout", pool)}${fchip("infos", "Messages", pool.filter((i) => !i.discussion))}${fchip(
          "discussions",
          "Discussions",
          pool.filter((i) => i.discussion)
        )}</div>`
      : "";
    const missing = withDisc
      ? this._config.children.filter((c) => !this._msgEntity(c)).map((c) => this._childName(c))
      : [];
    const warn = missing.length
      ? `<div class="warn">Capteur des discussions introuvable pour : ${esc(missing.join(", "))}. Ajoute <code>messages_entity</code> (capteur « Messagerie », attribut <code>discussions</code>).</div>`
      : "";

    const rows = shown
      .map((m, idx) => {
        const initial = esc(initialOf(m.author));
        const btn = m.confirmable && !m.read ? `<button class="confirm">Lu ✓</button>` : "";
        const cnt = m.discussion ? `<span class="cnt"><ha-icon icon="mdi:forum-outline"></ha-icon>${m.count}</span>` : "";
        const kid = showKid
          ? `<span class="kid" style="color:${colorOf(m.kid)};background:${colorOf(m.kid)}22">${esc(m.kid)}</span>`
          : "";
        return `<div class="row ${m.read ? "" : "unread"}" data-idx="${idx}">
          <div class="avatar" style="background:${colorOf(m.author)}">${initial}</div>
          <div class="body">
            <div class="l1"><span class="author">${esc(m.author)}</span><span class="right">${kid}<span class="date">${this._fmt(m.date)}</span></span></div>
            <div class="subline"><span class="subject">${esc(m.title)}</span>${cnt}${btn}</div>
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
        .filters{display:flex;gap:6px;margin:0 0 4px}
        .fchip{flex:none;background:none;border:1px solid var(--divider-color,color-mix(in srgb,var(--primary-text-color,#fff) 20%,transparent));color:var(--primary-text-color,#fff);border-radius:12px;padding:3px 10px;font-size:11px;font-weight:600;cursor:pointer;opacity:.65;display:inline-flex;align-items:center}
        .fchip.on{opacity:1;background:color-mix(in srgb,var(--primary-text-color,#fff) 15%,transparent)}
        .fchip .badge{height:14px;min-width:14px;font-size:9px;margin-left:5px}
        .fchip .n{opacity:.6;margin-left:5px;font-weight:700}
        .warn{font-size:11px;opacity:.75;padding:8px 4px 0;line-height:1.4;color:color-mix(in srgb,var(--warning-color,#ff9800) 70%,var(--primary-text-color,#fff))}
        .warn code{font-size:11px}
        .cnt{flex:none;display:inline-flex;align-items:center;gap:3px;font-size:11px;opacity:.6}
        .cnt ha-icon{--mdc-icon-size:14px}
      </style>
      <ha-card>
        <div class="head">
          <ha-icon icon="mdi:email-outline"></ha-icon>
          <span class="title">${esc(this._config.title)}</span>
          ${!multi && totalUnread ? `<span class="badge">${totalUnread}</span>` : ""}
        </div>
        ${tabs}
        ${filters}
        ${rows || `<div class="empty">Aucun message</div>`}
        ${more}
        ${warn}
        ${this._config.show_version === true ? `<div class="version">v${VERSION}</div>` : ""}
      </ha-card>`;

    this.shadowRoot.querySelectorAll(".tab").forEach((b) =>
      b.addEventListener("click", () => {
        this._sel = b.dataset.tab;
        this._expanded = false;
        this._render();
      })
    );
    this.shadowRoot.querySelectorAll(".fchip").forEach((b) =>
      b.addEventListener("click", () => {
        this._filter = b.dataset.filter;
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

  // Conversation d'une discussion : messages dans l'ordre, ceux de l'enfant à droite
  _threadHtml(m) {
    const t = (d) => {
      const dt = new Date(d);
      return isNaN(dt) ? esc(d || "") : dt.toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    };
    const hidden = m.count - m.thread.length;
    const older =
      hidden > 0
        ? `<div class="older">${hidden} message${hidden > 1 ? "s" : ""} plus ancien${hidden > 1 ? "s" : ""} non fourni${hidden > 1 ? "s" : ""} par l'intégration</div>`
        : "";
    const bubbles = m.thread
      .map(
        (x) => `<div class="msg ${x.mine ? "mine" : "peer"}">
          <div class="who">${esc(x.author)} · ${t(x.date)}</div>
          <div class="bubble">${linkify(clean(x.content)) || "<i>(vide)</i>"}</div>
        </div>`
      )
      .join("");
    return `${older}<div class="thread">${bubbles}</div>`;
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
        .thread{display:flex;flex-direction:column;gap:10px}
        .msg{max-width:88%;display:flex;flex-direction:column}
        .msg.mine{align-self:flex-end;align-items:flex-end}
        .who{font-size:11px;opacity:.6;margin:0 6px 3px}
        .bubble{white-space:pre-wrap;word-break:break-word;line-height:1.45;font-size:14px;padding:9px 12px;border-radius:14px;background:color-mix(in srgb,var(--primary-text-color,#fff) 10%,transparent)}
        .msg.mine .bubble{background:color-mix(in srgb,var(--primary-color,#03a9f4) 28%,transparent)}
        .older{font-size:11px;opacity:.55;text-align:center;margin-bottom:10px}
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
          ${m.closed ? `<span class="chip">Discussion close</span>` : ""}
          <h3>${esc(m.title)}</h3>
          ${m.confirmable && !m.read ? `<button class="confirm">Marquer comme lu</button>` : ""}
          ${m.discussion ? this._threadHtml(m) : `<div class="txt">${linkify(clean(m.content)) || "<i>Pas de contenu disponible.</i>"}</div>`}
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
    if (m.discussion) {
      const bd = root.querySelector(".sh-body");
      if (bd) bd.scrollTop = bd.scrollHeight; // on arrive sur le dernier message
    }
    document.addEventListener("keydown", this._onKey);
  }

  static getConfigElement() {
    return document.createElement("pronote-evolution-messagerie-card-editor");
  }

  static getStubConfig(hass) {
    const kid = Object.keys(hass?.states || {})
      .map((id) => id.match(/^sensor\.(.+)_information_and_surveys$/)?.[1])
      .find(Boolean);
    return { children: [{ child: kid || "pronote_nom_prenom" }] };
  }
}

/* ---------- Éditeur visuel ---------- */
const KID_RE = /^sensor\.(.+)_information_and_surveys$/;

class PronoteMessagerieCardEditor extends HTMLElement {
  setConfig(config) {
    // Modification venant de l'éditeur lui-même : on ne reconstruit pas (sinon le champ perd le focus)
    if (this._emitted && JSON.stringify(config) === this._emitted) return;
    this._config = this._normalize(config);
    this._build();
  }

  set hass(h) {
    const first = !this._hass;
    this._hass = h;
    if (this._main) this._main.hass = h;
    (this._rows || []).forEach((f) => (f.hass = h));
    if (first && this._config) this._build(); // les enfants détectés ne sont connus qu'avec hass
  }

  _normalize(config) {
    const c = { ...config };
    let kids = Array.isArray(c.children) ? c.children.map((k) => ({ ...k })) : [];
    if (!kids.length && (c.child || c.entity)) {
      kids = [{ name: c.name, child: c.child, entity: c.entity, messages_entity: c.messages_entity }];
      delete c.child;
      delete c.entity;
      delete c.messages_entity;
      delete c.name;
    }
    c.children = kids.map((k) => {
      if (!k.child && k.entity) {
        const m = String(k.entity).match(KID_RE);
        if (m) {
          k.child = m[1];
          delete k.entity;
        }
      }
      Object.keys(k).forEach((key) => k[key] === undefined && delete k[key]);
      return k;
    });
    return c;
  }

  _detected() {
    return Object.keys(this._hass?.states || {})
      .map((id) => id.match(KID_RE)?.[1])
      .filter(Boolean)
      .sort();
  }

  _displayName(k) {
    return k.name || this._hass?.states[`sensor.${k.child}_information_and_surveys`]?.attributes?.nickname || k.child || "";
  }

  _mainSchema() {
    const names = this._config.children.map((k) => this._displayName(k)).filter(Boolean);
    return [
      { name: "title", selector: { text: {} } },
      {
        type: "grid",
        name: "",
        schema: [
          { name: "max_items", selector: { number: { min: 1, max: 50, mode: "box" } } },
          {
            name: "default_filter",
            selector: {
              select: {
                mode: "dropdown",
                options: [
                  { value: "all", label: "Tout" },
                  { value: "messages", label: "Messages" },
                  { value: "discussions", label: "Discussions" },
                ],
              },
            },
          },
        ],
      },
      {
        name: "default_child",
        selector: {
          select: {
            mode: "dropdown",
            custom_value: true,
            options: [{ value: "all", label: "Tous" }, ...names.map((n) => ({ value: n, label: n }))],
          },
        },
      },
      {
        type: "grid",
        name: "",
        schema: [
          { name: "show_discussions", selector: { boolean: {} } },
          { name: "show_version", selector: { boolean: {} } },
        ],
      },
    ];
  }

  _build() {
    if (!this._config) return;
    this._root = this.shadowRoot || this.attachShadow({ mode: "open" });
    this._root.innerHTML = `
      <style>
        .wrap{display:flex;flex-direction:column;gap:12px}
        .sect{font-weight:600;margin-top:4px}
        .kids{display:flex;flex-direction:column;gap:10px}
        .kid{display:flex;align-items:flex-start;gap:8px;border:1px solid var(--divider-color,#8883);border-radius:12px;padding:10px 12px}
        .kid ha-form{flex:1;min-width:0}
        button{font:inherit;cursor:pointer}
        .del{background:none;border:none;color:var(--secondary-text-color);padding:8px;border-radius:8px}
        .del:hover:not(:disabled){background:var(--divider-color,#8883)}
        .del:disabled{opacity:.3;cursor:default}
        .add{display:inline-flex;align-items:center;justify-content:center;gap:6px;background:none;color:var(--primary-color);border:1px dashed var(--primary-color);border-radius:12px;padding:10px}
        .hint{font-size:12px;opacity:.7}
      </style>
      <div class="wrap">
        <ha-form class="main"></ha-form>
        <div class="sect">Enfants</div>
        <div class="kids"></div>
        <button class="add" type="button"><ha-icon icon="mdi:plus"></ha-icon> Ajouter un enfant</button>
        <div class="hint">Le capteur des discussions est détecté automatiquement.</div>
      </div>`;

    this._main = this._root.querySelector(".main");
    this._main.hass = this._hass;
    this._main.computeLabel = (s) =>
      ({
        title: "Titre",
        max_items: "Nombre de lignes affichées",
        default_filter: "Filtre au démarrage",
        default_child: "Enfant affiché au démarrage",
        show_discussions: "Afficher les discussions",
        show_version: "Afficher la version",
      }[s.name] || s.name);
    this._refreshMain();
    this._main.addEventListener("value-changed", (ev) => {
      ev.stopPropagation();
      const v = ev.detail.value || {};
      const c = { ...this._config };
      const put = (key, val, def) => {
        if (val === undefined || val === "" || val === def) delete c[key];
        else c[key] = val;
      };
      put("title", v.title, "Messagerie");
      put("max_items", v.max_items, 5);
      put("default_filter", v.default_filter, "all");
      put("default_child", v.default_child, "all");
      put("show_discussions", v.show_discussions, true);
      put("show_version", v.show_version, false);
      this._config = c;
      this._emit();
    });

    this._root.querySelector(".add").addEventListener("click", () => {
      const used = new Set(this._config.children.map((k) => k.child));
      const next = this._detected().find((d) => !used.has(d)) || "";
      this._config = { ...this._config, children: [...this._config.children, { child: next }] };
      this._buildRows();
      this._refreshMain();
      this._emit();
    });
    this._buildRows();
  }

  _refreshMain() {
    const c = this._config;
    this._main.schema = this._mainSchema();
    this._main.data = {
      title: c.title ?? "Messagerie",
      max_items: c.max_items ?? 5,
      default_filter: c.default_filter === "infos" ? "messages" : c.default_filter ?? "all",
      default_child: c.default_child ?? "all",
      show_discussions: c.show_discussions !== false,
      show_version: c.show_version === true,
    };
  }

  _buildRows() {
    const box = this._root.querySelector(".kids");
    box.innerHTML = "";
    this._rows = [];
    const detected = this._detected();
    this._config.children.forEach((k, i) => {
      const row = document.createElement("div");
      row.className = "kid";
      const form = document.createElement("ha-form");
      const opts = [...new Set([...detected, ...(k.child ? [k.child] : [])])].map((v) => ({ value: v, label: v }));
      form.hass = this._hass;
      form.schema = [
        { name: "child", required: true, selector: { select: { mode: "dropdown", custom_value: true, options: opts } } },
        { name: "name", selector: { text: {} } },
      ];
      form.computeLabel = (s) => ({ child: "Enfant (préfixe des capteurs)", name: "Nom affiché (facultatif)" }[s.name] || s.name);
      form.computeHelper = (s) => (s.name === "child" ? "Ex. pronote_nom_prenom" : "");
      form.data = { child: k.child || "", name: k.name || "" };
      form.addEventListener("value-changed", (ev) => {
        ev.stopPropagation();
        const v = ev.detail.value || {};
        const kids = this._config.children.map((x) => ({ ...x }));
        const cur = kids[i];
        if (v.child) {
          cur.child = String(v.child).replace(/^sensor\./, "").replace(/_information_and_surveys$/, "");
          delete cur.entity;
        } else delete cur.child;
        if (v.name) cur.name = v.name;
        else delete cur.name;
        this._config = { ...this._config, children: kids };
        this._main.schema = this._mainSchema();
        this._emit();
      });
      const del = document.createElement("button");
      del.className = "del";
      del.type = "button";
      del.title = "Supprimer cet enfant";
      del.disabled = this._config.children.length <= 1;
      del.innerHTML = '<ha-icon icon="mdi:delete-outline"></ha-icon>';
      del.addEventListener("click", () => {
        this._config = { ...this._config, children: this._config.children.filter((_, j) => j !== i) };
        this._buildRows();
        this._refreshMain();
        this._emit();
      });
      row.append(form, del);
      box.appendChild(row);
      this._rows.push(form);
    });
  }

  _emit() {
    const c = { ...this._config, children: this._config.children.filter((k) => k.child || k.entity).map((k) => ({ ...k })) };
    this._emitted = JSON.stringify(c);
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: c }, bubbles: true, composed: true }));
  }
}

console.info(`%c PRONOTE-EVOLUTION-MESSAGERIE-CARD %c v${VERSION} `, "color:#fff;background:#5c6bc0;font-weight:700", "color:#5c6bc0;background:#fff;font-weight:700");
customElements.define("pronote-evolution-messagerie-card", PronoteMessagerieCard);
customElements.define("pronote-evolution-messagerie-card-editor", PronoteMessagerieCardEditor);
window.customCards = window.customCards || [];
window.customCards.push({
  type: "pronote-evolution-messagerie-card",
  name: "Pronote – Messagerie",
  description: "Informations, sondages et discussions Pronote de tous les enfants, avec écran de lecture",
});