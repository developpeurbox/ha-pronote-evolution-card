/*
 * pronote-evolution-tabs-card.js  (v0.3.2)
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
 *     # badge: { entities: [...], unread: true }   => nombre de NON LUS (éléments dont read = false, ou discussions avec unread > 0)
 *     #     `entities` accepte aussi un préfixe d'enfant (ex. pronote_nom_prenom) : informations + discussions non lues
 *     # Pastille ou onglet dont la carte est une carte messagerie (custom:pronote-evolution-messagerie-card) : le badge est
 *     # AUTOMATIQUE = informations non lues + discussions non lues des enfants de cette carte. `badge: false` le masque.
 * summary:                    # résumé intégré, AUTOMATIQUE : tout est calculé à partir des capteurs hass-pronote
 *                             # trouvés avec le slug (sensor.xxx_${slug}_today_s_timetable). Rien à renseigner.
 *   prefix: pronote_nom_${slug}   # facultatif, si la détection automatique ne convient pas
 *   alert_tab: Cours          # onglet ouvert au clic sur « cours modifié » (libellé, id ou index)
 *   navigation_path: /dashboard/xxx   # facultatif : tap sur le résumé
 *                             # `summary: false` masque le résumé
 * header:                     # (facultatif) carte supplémentaire sous le résumé
 *   type: custom:mushroom-template-card
 *   ...
 * default_tab: 0
 * show_icons: true           # icônes des onglets (false = libellés seuls)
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
 * debug: true          => console du navigateur : détail du calcul des badges des cartes messagerie
 *
 * Style (facultatif) : bar_color, active_color, text_color, active_text_color,
 *                      badge_color, chip_color, chip_active_color, radius
 *
 * Sans `children` : fonctionne comme avant (une seule vue, pas de sélecteur).
 */

const PTC_VERSION = "0.3.2";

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
      summary: this._summaryConfig(child, vars),
      header: this._subst(child.header || this._config.header || null, vars),
      tabs: this._subst(child.tabs || this._config.tabs || [], vars),
      badge: this._subst(child.badge || null, vars),
    };
  }

  _summaryConfig(child, vars) {
    const s = child.summary ?? this._config.summary;
    if (s === false) return null;
    return this._subst(s && typeof s === "object" ? s : {}, vars);
  }

  // Préfixe des capteurs hass-pronote d'un enfant, ex. « pronote_nom_prenom »
  _findPrefix(slug) {
    if (!slug || !this._hass) return null;
    const re = new RegExp(`^sensor\\.((?:.+_)?${slug.replace(/[^a-z0-9_]/gi, "_")})_today_s_timetable$`, "i");
    const hits = Object.keys(this._hass.states)
      .map((id) => id.match(re))
      .filter(Boolean)
      .map((m) => m[1]);
    return hits.find((p) => p.startsWith("pronote_")) || hits[0] || null;
  }

  // Heures et changements d'un capteur d'emploi du temps (today_s_timetable / next_day_s_timetable)
  _dayInfo(entity, onlyToday) {
    const a = (this._hass.states[entity] && this._hass.states[entity].attributes) || {};
    const date = (v) => {
      const d = v ? new Date(v) : null;
      return d && !isNaN(d) ? d : null;
    };
    const isToday = (d) => !!d && d.toDateString() === new Date().toDateString();
    let lessons = Array.isArray(a.lessons) ? a.lessons : [];
    let start = date(a.day_start_at);
    let end = date(a.day_end_at);
    if (onlyToday) {
      // capteur pas encore rafraîchi : on ignore les cours d'un autre jour
      lessons = lessons.filter((l) => isToday(date(l.start_at)));
      if (!isToday(start)) start = end = null;
    }

    // un cours annulé mais remplacé par le même cours à la même heure ne compte pas
    const cancelled = lessons.filter(
      (l) => l.canceled && !lessons.some((o) => !o.canceled && o.start_at === l.start_at && o.lesson === l.lesson)
    ).length;
    const modified = lessons.filter((l) => !l.canceled && l.status).length;

    const hm = (d) => d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    const hours = lessons.length && start && end ? `${hm(start)} – ${hm(end)}` : "Pas cours";

    const ref = start || date(lessons[0] && lessons[0].start_at);
    const wd = ref ? ref.toLocaleDateString("fr-FR", { weekday: "long" }) : "";
    const weekday = wd ? wd[0].toUpperCase() + wd.slice(1) : "";

    return { hours, cancelled, modified, weekday };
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
        .summary[hidden], .s-class[hidden], .s-upd[hidden], .s-avg[hidden], .s-pill[hidden] { display: none; }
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

    let prefix = null; // ex. « pronote_nom_prenom »

    const avgCandidates = () => {
      const out = [];
      const add = (id) => {
        if (id && !out.includes(id)) out.push(id);
      };
      const avgPrefix = `sensor.${prefix}_overall_average`;
      if (this._hass) {
        const num = (id) => {
          const m =
            id.match(/(\d+)$/) || String((this._hass.states[id].attributes || {}).period_key || "").match(/(\d+)$/);
          return m ? Number(m[1]) : -1;
        };
        Object.keys(this._hass.states)
          .filter((id) => id.startsWith(avgPrefix))
          .sort((x, y) => num(y) - num(x))
          .forEach(add);
      }
      return out;
    };

    const block = (k, info, label) => {
      const b = q(`.s-block[data-k="${k}"]`);
      b.querySelector(".s-day").textContent = label;
      b.querySelector(".s-hours").textContent = info.hours;

      const pl = (n, w) => `${n} ${w}${n > 1 ? "s" : ""}`;
      const parts = [];
      if (info.cancelled) parts.push(pl(info.cancelled, "annulé"));
      if (info.modified) parts.push(pl(info.modified, "modifié"));
      const n = info.cancelled + info.modified;

      const al = b.querySelector(".s-pill");
      al.hidden = n <= 0;
      al.classList.toggle("bad", n >= 2);
      al.classList.toggle("warn", n === 1);
      al.querySelector(".s-pill-t").textContent = parts.join(", ");
      b.title = parts.join(", ");
    };

    const update = () => {
      if (!this._hass) return;
      if (!prefix) prefix = cfg.prefix ? String(cfg.prefix).replace(/^sensor\./, "") : this._findPrefix(vars.slug);
      el.hidden = !prefix;
      if (el.parentElement) el.parentElement.hidden = !prefix;
      if (!prefix) return;

      const cls = st(`sensor.${prefix}_class`);
      const c = q(".s-class");
      c.hidden = !cls;
      c.textContent = cls || "";

      const upd = st(`sensor.${prefix}_derniere_mise_a_jour`);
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

      block("today", this._dayInfo(`sensor.${prefix}_today_s_timetable`, true), "Aujourd'hui");
      const next = this._dayInfo(`sensor.${prefix}_next_day_s_timetable`, false);
      block("next", next, next.weekday || "Prochain cours");
    };

    return { el, update };
  }

  /* ---------- badges ---------- */

  _unreadCount(entity, attribute) {
    const st = this._hass && this._hass.states[entity];
    if (!st) return 0;
    // élément « lisible » : read / is_read (informations) ou unread (discussions : nombre de messages non lus)
    const isItem = (x) => x && typeof x === "object" && ("read" in x || "is_read" in x || "unread" in x);
    const list = attribute
      ? st.attributes[attribute]
      : Object.values(st.attributes).find((v) => Array.isArray(v) && v.some(isItem));
    if (!Array.isArray(list)) return 0;
    return list.filter((x) => {
      if (!isItem(x)) return false;
      if (!("read" in x) && !("is_read" in x)) return Number(x.unread) > 0 || x.unread === true;
      const r = "read" in x ? x.read : x.is_read;
      return r === false || r === "false" || r === 0; // comme la carte messagerie : seul « read: false » est non lu
    }).length;
  }

  /* ----- badge automatique des cartes messagerie ----- */

  _isMessagerie(card) {
    return /^custom:pronote-(evolution-)?messagerie-card$/.test(String((card && card.type) || ""));
  }

  _countLabel(n) {
    return n > 0 ? (n > 99 ? "99+" : String(n)) : null;
  }

  // Capteur des discussions d'un enfant : _discussions (hass-pronote 2.8), _messagerie, sinon celui qui porte « discussions »
  _discussionsEntity(k) {
    const states = (this._hass && this._hass.states) || {};
    const guess = [`sensor.${k}_discussions`, `sensor.${k}_messagerie`].find((id) => states[id]);
    if (guess) return guess;
    this._discCache = this._discCache || {};
    const hit = this._discCache[k];
    if (hit && (hit.id ? states[hit.id] : Date.now() - hit.t < 30000)) return hit.id;
    const id =
      Object.keys(states).find((i) => i.startsWith(`sensor.${k}_`) && Array.isArray(states[i].attributes?.discussions)) || null;
    this._discCache[k] = { id, t: Date.now() };
    return id;
  }

  // Non lus d'une carte messagerie, avec le détail : informations non lues + discussions non lues, par enfant
  _messagerieStats(card) {
    const stats = { total: 0, infos: 0, discussions: 0, per: [] };
    if (!this._hass || !card) return stats;
    const list = Array.isArray(card.children) && card.children.length ? card.children : [card];
    list.forEach((c) => {
      const o = typeof c === "string" ? { child: c } : c || {};
      const raw = o.child || o.entity;
      if (!raw) return;
      const k = String(raw).replace(/^sensor\./, "").replace(/_(information_and_surveys|discussions|messagerie)$/, "");
      const infos = this._unreadCount(`sensor.${k}_information_and_surveys`, "information_and_surveys");
      let disc = 0;
      let dEnt = null;
      if (card.show_discussions !== false) {
        dEnt = o.messages_entity || this._discussionsEntity(k);
        if (dEnt) disc = this._unreadCount(dEnt, "discussions");
      }
      stats.infos += infos;
      stats.discussions += disc;
      stats.per.push({ child: k, infos, discussions: disc, discussions_entity: dEnt });
    });
    stats.total = stats.infos + stats.discussions;
    return stats;
  }

  _messagerieUnread(card) {
    return this._messagerieStats(card).total;
  }

  // Badge automatique + info-bulle (survol / appui long) ; `debug: true` détaille dans la console
  _autoBadge(card, label) {
    const st = this._messagerieStats(card);
    if (this._config && this._config.debug) {
      this._dbg = this._dbg || {};
      const sig = JSON.stringify(st);
      if (this._dbg[label] !== sig) {
        this._dbg[label] = sig;
        console.info(`[pronote-evolution-tabs-card] badge ${label}`, st);
      }
    }
    const pl = (n, w) => `${n} ${w}${n > 1 ? "s" : ""}`;
    return {
      v: this._countLabel(st.total),
      title: `${pl(st.total, "non lu")} : ${pl(st.infos, "information")}, ${pl(st.discussions, "discussion")}`,
    };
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
      const total = ents.reduce((sum, e) => {
        // « pronote_nom_prenom » (ni entité existante, ni « sensor.… ») : préfixe d'enfant -> informations + discussions non lues
        if (typeof e === "string" && !this._hass.states[e] && !e.startsWith("sensor.")) return sum + this._messagerieUnread({ child: e });
        return sum + this._unreadCount(e, b.attribute);
      }, 0);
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

  _setBadge(el, v, title) {
    if (!el) return;
    el.hidden = v === null;
    el.textContent = v === null ? "" : v;
    el.title = title || "";
  }

  _updateBadges() {
    if (!this._built) return;
    this._children.forEach((kid, i) => {
      const vars = this._vars(kid);
      let v;
      let title;
      if (kid.badge == null && kid.card && this._isMessagerie(kid.card)) {
        ({ v, title } = this._autoBadge(this._subst(kid.card, vars), `pastille « ${kid.name || i} »`));
      } else {
        v = this._badgeValue(this._subst(kid.badge || null, vars));
      }
      this._setBadge(this.shadowRoot.querySelector(`.chip[data-i="${i}"] .badge`), v, title);
    });
    Object.entries(this._views).forEach(([vk, view]) =>
      view.tabs.forEach((t, j) => {
        let v;
        let title;
        if (t.badge == null && t.card && this._isMessagerie(t.card)) {
          ({ v, title } = this._autoBadge(t.card, `onglet « ${t.label || j} » (vue ${vk})`));
        } else {
          v = this._badgeValue(t.badge);
        }
        this._setBadge(view.tabsEl.children[j]?.querySelector(".badge"), v, title);
      })
    );
  }
}

/* ---------------------------------------------------------------- */
/*                         Éditeur visuel                            */
/* ---------------------------------------------------------------- */

// Personnalisation : design et couleurs
const PTC_STYLE_SCHEMA = [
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
  default_tab: "Onglet par défaut",
  bar_color: "Couleur de la barre",
  active_color: "Couleur de l'onglet actif",
  text_color: "Couleur du texte",
  active_text_color: "Couleur du texte actif",
  badge_color: "Couleur du badge",
  chip_color: "Couleur des pastilles du sélecteur",
  chip_active_color: "Couleur de la pastille sélectionnée",
  radius: "Arrondi (ex. 18px)",
  label: "Libellé",
  icon: "Icône",
  badge_entity: "Badge : entité",
  badge_attribute: "Badge : attribut (facultatif)",
  badge_unread: "Badge : non lus seulement",
  name: "Nom (prénom de l'enfant ou titre de la vue)",
  show_summary: "Afficher le résumé",
  alert_tab: "Onglet ouvert au clic sur « Aujourd'hui » ou le prochain jour",
  navigation_path: "Page ouverte au clic sur le haut du résumé (facultatif)",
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
      .ptc-toggles { margin: 4px 0 16px; }
      .ptc-toggles label { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 36px; cursor: pointer; }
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

    // --- affichage
    const cfg = this._config;
    const data = {};
    PTC_STYLE_SCHEMA.forEach((s) => (data[s.name] = cfg[s.name]));
    const onGlobal = (schema) => (v) => {
      schema.forEach((s) => {
        const val = v[s.name];
        if (val === "" || val === undefined || val === null) delete cfg[s.name];
        else cfg[s.name] = val;
      });
      this._emit();
    };

    // --- affichage : onglet par défaut (liste des onglets)
    const hDisp = document.createElement("div");
    hDisp.className = "ptc-h";
    hDisp.textContent = "Affichage";
    this.appendChild(hDisp);
    const tabSchema = () => [
      {
        name: "default_tab",
        selector: {
          select: {
            mode: "dropdown",
            options: cfg.tabs.map((t, i) => ({ value: String(i), label: t.label || `Onglet ${i + 1}` })),
          },
        },
      },
    ];
    const tabForm = this._form(tabSchema(), { default_tab: String(cfg.default_tab ?? 0) }, (v) => {
      const n = Number(v.default_tab);
      if (n > 0) cfg.default_tab = n;
      else delete cfg.default_tab;
      this._emit();
    });
    this._refreshTabList = () => (tabForm.schema = tabSchema());
    this.appendChild(tabForm);

    // --- personnalisation (design et couleurs)
    const sb = this._block("Personnalisation (design et couleurs)", "style");
    sb.det.appendChild(
      this._hintEl("Couleurs au format CSS (ex. #03a9f4, rgba(0,0,0,.3), var(--primary-color)) et arrondi (ex. 18px). Vide = couleurs du thème.")
    );
    const toggles = document.createElement("div");
    toggles.className = "ptc-toggles";
    // [clé, libellé, valeur par défaut]
    [
      ["show_icons", "Afficher les icônes des onglets", true],
      ["show_version", "Afficher la version", false],
    ].forEach(([key, text, def]) => {
      const row = document.createElement("label");
      const span = document.createElement("span");
      span.textContent = text;
      const sw = document.createElement("ha-switch");
      sw.checked = cfg[key] ?? def;
      sw.addEventListener("change", () => {
        if (sw.checked === def) delete cfg[key];
        else cfg[key] = sw.checked;
        this._emit();
      });
      row.append(span, sw);
      toggles.appendChild(row);
    });
    sb.det.appendChild(toggles);
    sb.det.appendChild(this._form(PTC_STYLE_SCHEMA, data, onGlobal(PTC_STYLE_SCHEMA)));
    this.appendChild(sb.det);

    // --- enfants
    const h1 = document.createElement("div");
    h1.className = "ptc-h";
    h1.textContent = "Sélecteur (enfants et vues)";
    this.appendChild(h1);
    const hint = document.createElement("div");
    hint.className = "ptc-hint";
    hint.textContent =
      "Chaque entrée est une pastille du sélecteur : un enfant (avec ses onglets) ou une vue à carte unique (ex. Messages). Dans le YAML des cartes, ${slug}, ${name} et les variables de l'entrée sont remplacés.";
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
    this.appendChild(
      this._addButton("+ Ajouter une vue (ex. Messages)", () => {
        cfg.children = cfg.children || [];
        cfg.children.push({
          name: "Messages",
          icon: "mdi:message-text",
          card: { type: "custom:pronote-evolution-messagerie-card", children: [{ child: "pronote_nom_prenom" }] },
        });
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
    const h4 = document.createElement("div");
    h4.className = "ptc-h";
    h4.textContent = "Résumé de l'enfant";
    this.appendChild(h4);
    this.appendChild(this._hintEl("Classe, horaires, cours annulés ou modifiés et moyenne sont calculés automatiquement."));

    const sum = cfg.summary && typeof cfg.summary === "object" ? cfg.summary : {};
    const tabNames = cfg.tabs.map((t) => t.label).filter(Boolean);
    const schema = [
      { name: "show_summary", selector: { boolean: {} } },
      { name: "alert_tab", selector: { select: { mode: "dropdown", custom_value: true, options: tabNames } } },
      { name: "navigation_path", selector: { navigation: {} } },
    ];
    const sumData = {
      show_summary: cfg.summary !== false,
      alert_tab: sum.alert_tab ?? tabNames.find((n) => n.toLowerCase() === "cours"),
      navigation_path: sum.navigation_path,
    };
    this.appendChild(
      this._form(schema, sumData, (v) => {
        if (v.show_summary === false) cfg.summary = false;
        else {
          const out = cfg.summary && typeof cfg.summary === "object" ? { ...cfg.summary } : {};
          ["alert_tab", "navigation_path"].forEach((k) => {
            if (v[k] === undefined || v[k] === null || v[k] === "") delete out[k];
            else out[k] = v[k];
          });
          if (Object.keys(out).length) cfg.summary = out;
          else delete cfg.summary;
        }
        this._emit();
      })
    );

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

  _hintEl(txt) {
    const d = document.createElement("div");
    d.className = "ptc-hint";
    d.textContent = txt;
    return d;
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
          } else if (kid.badge !== false && (!kid.badge || !kid.badge.entities)) delete kid.badge;
          sum.textContent = `${i + 1}. ${kid.name || "Enfant"}`;
          this._emit();
        }
      )
    );
    det.appendChild(
      this._hintEl("Badge : pour une carte messagerie en « Carte unique », les non lus (informations + discussions) sont comptés automatiquement. Renseigne une entité seulement pour un autre compteur ; « badge: false » (YAML) le masque.")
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
          } else if (tab.badge !== false) delete tab.badge;
          sum.textContent = `${i + 1}. ${tab.label || "Onglet"}`;
          this._refreshTabList();
          this._emit();
        }
      )
    );
    det.appendChild(this._hintEl("Badge : si la carte affichée est une carte messagerie, les non lus sont comptés automatiquement."));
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
