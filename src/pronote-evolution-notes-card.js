/*
 * pronote-evolution-notes-card.js
 * Carte Home Assistant : liste des notes Pronote (intégration hass-pronote, delphiki >= 2.0)
 * Même principe que pronote-evolution-moyennes-card : choix de période, barre min/max/classe.
 *
 * Exemple :
 *   type: custom:pronote-evolution-notes-card
 *   child: pronote_nom_prenom
 *   default_period: auto         # auto (défaut) = dernière période ayant des notes, ou current, trimestre_1...
 *   max_items: 8                 # 0 = tout afficher
 *   sort: date                   # tri par défaut : date (date de la note) ou received (date de réception)
 *   show_legend: true
 *   ok_threshold: 10             # en dessous (sur 20) : rouge
 *   show_version: false          # true = affiche la version en bas de la carte
 */

const PNC_VERSION = '0.3.0';

const pncN = (s) => parseFloat(String(s).replace(',', '.'));
const pncFr = (x, d = 1) => (isNaN(x) ? '–' : x.toFixed(d).replace('.', ','));
const pncFrAuto = (x) => (isNaN(x) ? '–' : String(Math.round(x * 100) / 100).replace('.', ','));
const pncCap = (s) =>
  String(s).toLowerCase().replace(/(^|[\s\-&.'’])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
const pncPretty = (k) => String(k).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const pncEsc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pncPct = (v) => Math.max(0, Math.min(100, (v / 20) * 100));
// Jour de la note (minuit, heure locale) pour le tri
const pncDay = (iso) => {
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : 0;
};
const pncDateTs = (ts) => new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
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
    this._auto = true;
    this._sig = '';
    this._expanded = false;
    this._sort = 'date';
    this._hist = {};
  }

  static getConfigElement() {
    return document.createElement('pronote-evolution-notes-card-editor');
  }

  static getStubConfig(hass) {
    const id = Object.keys(hass.states).find((e) => /^sensor\..+_overall_average$/.test(e));
    const child = id ? id.replace(/^sensor\./, '').replace(/_overall_average$/, '') : 'pronote_nom_prenom';
    return { child, default_period: 'auto' };
  }

  setConfig(config) {
    let child = config.child;
    if (!child && config.entity) {
      const m = String(config.entity).match(/^sensor\.(.+?)_grades(_.+)?$/);
      if (m) child = m[1];
    }
    if (!child) throw new Error('Renseigne "child" (ex. pronote_nom_prenom)');
    this._config = {
      default_period: 'auto',
      show_legend: true,
      max_items: 8,
      ok_threshold: 10,
      sort: 'date',
      ...config,
      child,
    };
    this._sort = this._config.sort === 'received' ? 'received' : 'date';
    this._auto = (this._config.default_period || 'auto') === 'auto';
    this._period = this._auto ? 'current' : this._config.default_period;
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
    const ids = [
      `sensor.${c}_current_period`,
      `sensor.${c}_active_periods`,
      `sensor.${c}_grades`,
      `sensor.${c}_averages`,
    ];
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
      this._expanded +
      '#' +
      this._sort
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

  // Noms normalisés des périodes actives (sensor.<child>_active_periods), lecture tolérante des attributs
  _activePeriodNames() {
    const out = new Set();
    const st = this._hass.states[`sensor.${this._config.child}_active_periods`];
    if (!st) return out;
    const norm = (x) =>
      String(x || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');
    Object.values(st.attributes || {}).forEach((v) => {
      if (!Array.isArray(v)) return;
      v.forEach((it) => {
        if (typeof it === 'string') out.add(norm(it));
        else if (it && typeof it === 'object') {
          ['name', 'period_name', 'key', 'period_key'].forEach((f) => it[f] && out.add(norm(it[f])));
        }
      });
    });
    return out;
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

  /*
   * Pronote ne fournit que la date de la note, pas sa date de publication.
   * La "date de réception" est donc la première fois où cette carte a vu la note,
   * mémorisée dans le navigateur (localStorage). Les notes déjà présentes lors de la
   * toute première ouverture n'ont pas de date de réception connue (0) : on les trie
   * alors d'après leur date de note.
   */
  _stamps(grades, periodKey, gradesId) {
    const storeKey = `pronote-evolution-notes-card:${this._config.child}:${periodKey}`;
    let store = null;
    try {
      store = JSON.parse(localStorage.getItem(storeKey) || 'null');
    } catch (e) {
      store = null;
    }
    const baseline = store === null || typeof store !== 'object';
    if (baseline && !grades.length) return grades.map(() => 0);
    if (baseline) store = {};
    const now = Date.now();
    let dirty = false;
    const keys = this._noteKeys(grades);
    const out = grades.map((g, i) => {
      const k = keys[i];
      if (!(k in store)) {
        store[k] = baseline ? 0 : now;
        dirty = true;
      }
      return store[k];
    });
    if (dirty) {
      try {
        localStorage.setItem(storeKey, JSON.stringify(store));
      } catch (e) {
        /* stockage indisponible : on ignore */
      }
    }
    // Si l'historique du capteur est disponible, il prime : il donne le vrai moment d'arrivée de la note
    const hist = this._hist[gradesId];
    if (hist && hist.ok) return keys.map((k, i) => (k in hist.map ? hist.map[k] : out[i]));
    return out;
  }

  _noteKeys(grades) {
    const seen = {};
    return grades.map((g) => {
      const base = [g.subject, g.date, g.grade, g.out_of, g.comment].map((x) => String(x ?? '')).join('|');
      seen[base] = (seen[base] || 0) + 1;
      return seen[base] > 1 ? `${base}#${seen[base]}` : base;
    });
  }

  /*
   * Date de réception d'après l'historique du recorder : pour chaque note, premier état du capteur
   * qui la contient. Les notes déjà présentes au début de la fenêtre (45 jours) valent 0 (date inconnue).
   * Fonctionne sur tous les appareils, sans dépendre du localStorage.
   */
  _loadHistory(gradesId, lu) {
    const prev = this._hist[gradesId];
    if (prev && prev.lu === lu) return;
    const entry = { lu, map: prev ? prev.map : {}, ok: prev ? prev.ok : false };
    this._hist[gradesId] = entry;
    if (!this._hass || !this._hass.callWS) return;
    const startMs = Date.now() - 45 * 864e5;
    this._hass
      .callWS({
        type: 'history/history_during_period',
        start_time: new Date(startMs).toISOString(),
        entity_ids: [gradesId],
        include_start_time_state: true,
        significant_changes_only: false,
        minimal_response: false,
        no_attributes: false,
      })
      .then((res) => {
        const rows = (res && res[gradesId]) || [];
        const map = {};
        let ok = false;
        rows.forEach((r, i) => {
          const gl = r && r.a && r.a.grades;
          if (!Array.isArray(gl)) return;
          ok = true;
          const ts = typeof r.lu === 'number' ? r.lu * 1000 : Date.parse(r.last_updated);
          const baselineRow = i === 0 && (isNaN(ts) || ts <= startMs + 60000);
          this._noteKeys(gl).forEach((k) => {
            if (!(k in map)) map[k] = baselineRow || isNaN(ts) ? 0 : ts;
          });
        });
        entry.map = map;
        entry.ok = ok;
        this._sig = '';
        this._render();
      })
      .catch(() => {
        /* historique indisponible : on garde le repli localStorage */
      });
  }

  _row(g, colors, rec) {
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

    const recTxt = this._sort === 'received' && rec > 0 ? `reçue le ${pncDateTs(rec)}` : '';
    const meta = [pncDate(g.date), recTxt, g.comment ? pncEsc(g.comment) : ''].filter(Boolean).join(' · ');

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
    if (this._auto) {
      const hasGrades = (p) => {
        const s = h.states[p.gradesId];
        if (!s) return false;
        const n = parseInt(s.state, 10);
        return (Array.isArray(s.attributes.grades) && s.attributes.grades.length > 0) || (!isNaN(n) && n > 0);
      };
      // Périodes actives (précédentes + en cours) d'après sensor.<child>_active_periods
      const names = this._activePeriodNames();
      const norm = (x) =>
        String(x || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]/g, '');
      let cands = all;
      if (names.size) {
        const f = all.filter((p) => p.key === 'current' || names.has(norm(p.key)) || names.has(norm(p.label)));
        if (f.length) cands = f;
      }
      // Dernière période active ayant des notes, sinon la période active la plus récente
      const found = [...cands].reverse().find(hasGrades);
      this._period = (found || cands[cands.length - 1] || cur).key;
    }
    const sel = all.find((p) => p.key === this._period) || cur;

    const st = h.states[sel.gradesId];
    const raw = ((st && st.attributes.grades) || []).slice();
    if (st) this._loadHistory(sel.gradesId, st.last_updated);
    const stamps = this._stamps(raw, sel.key, sel.gradesId);
    const items = raw.map((g, i) => ({ g, rec: stamps[i] || 0, day: pncDay(g.date) }));
    const eff = (it) => (it.rec > 0 ? it.rec : it.day);
    items.sort((a, b) =>
      this._sort === 'received' ? eff(b) - eff(a) || b.day - a.day : b.day - a.day || eff(b) - eff(a)
    );
    const list = items.map((it) => it.g);
    const recs = new Map(items.map((it) => [it.g, it.rec]));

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

    const sortbar =
      list.length > 1
        ? `<div class="sortbar">
            <span class="mut">Tri</span>
            <button class="seg ${this._sort === 'date' ? 'on' : ''}" data-s="date">Date de la note</button>
            <button class="seg ${this._sort === 'received' ? 'on' : ''}" data-s="received">Date de réception</button>
          </div>`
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
        .sortbar { display:flex; align-items:center; gap:6px; margin:0 0 8px; font-size:12px; }
        .seg { font:inherit; font-size:12px; padding:3px 10px; border-radius:6px; cursor:pointer;
               border:1px solid var(--divider-color); background:transparent; color:var(--secondary-text-color); }
        .seg.on { border-color:var(--primary-color); color:var(--primary-color); font-weight:500; }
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
        ${sortbar}
        ${
          list.length
            ? `${shown.map((g) => this._row(g, colors, recs.get(g))).join('')}${more}${legend}`
            : `<div class="empty">Aucune note pour cette période.</div>`
        }
        ${this._config.show_version === true ? `<div class="version">v${pncEsc(PNC_VERSION)}</div>` : ''}
      </ha-card>`;

    this.shadowRoot.querySelectorAll('.chip').forEach((el) =>
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this._auto = false;
        this._period = el.dataset.p;
        this._expanded = false;
        this._sig = '';
        this._render();
      })
    );
    this.shadowRoot.querySelectorAll('.seg').forEach((el) =>
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this._sort = el.dataset.s === 'received' ? 'received' : 'date';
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
      const periodOpts = [
        { value: 'auto', label: 'Automatique (dernière période avec notes)' },
        { value: 'current', label: 'Période en cours' },
      ].concat(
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
        sort: 'Tri par défaut',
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
        {
          name: 'sort',
          selector: {
            select: {
              mode: 'dropdown',
              options: [
                { value: 'date', label: 'Date de la note' },
                { value: 'received', label: 'Date de réception' },
              ],
            },
          },
        },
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
