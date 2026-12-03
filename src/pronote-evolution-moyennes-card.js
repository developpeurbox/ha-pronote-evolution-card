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
 *   (clic sur une matière : affiche toutes ses notes de la période)
 *   show_version: false          # true = affiche la version en bas de la carte
 */

const PMC_VERSION = '0.1.1';

const pmcN = (s) => parseFloat(String(s).replace(',', '.'));
const pmcFr = (x, d = 1) => (isNaN(x) ? '–' : x.toFixed(d).replace('.', ','));
const pmcCap = (s) =>
  String(s).toLowerCase().replace(/(^|[\s\-&.'’])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
const pmcPretty = (k) => String(k).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const pmcEsc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pmcPct = (v) => Math.max(0, Math.min(100, (v / 20) * 100));
const pmcFrAuto = (x) => (isNaN(x) ? '–' : String(Math.round(x * 100) / 100).replace('.', ','));
// Clé de comparaison des matières (sans accents ni ponctuation)
const pmcNorm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const pmcDay = (iso) => {
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : 0;
};
const pmcDate = (iso) => {
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso || '');
  return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};

class PronoteMoyennesCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._period = null;
    this._sig = '';
    this._open = new Set(); // matières dépliées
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
    this._open = new Set();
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
      this._period +
      '#' +
      [...this._open].join(',')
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

  // Une note dans le détail d'une matière
  _gradeRow(g) {
    const raw = String(g.grade ?? '').trim();
    const val = pmcN(raw);
    let of = pmcN(g.out_of);
    if (isNaN(of) || of <= 0) of = pmcN(g.default_out_of);
    if (isNaN(of) || of <= 0) of = 20;
    const k = 20 / of; // ramène tout sur 20 pour les barres
    const numeric = !isNaN(val);
    const cls = pmcN(g.class_average);
    const mn = pmcN(g.min);
    const mx = pmcN(g.max);
    const hasBand = !isNaN(mn) && !isNaN(mx);
    const tone = numeric ? this._tone(val * k, cls * k) : 'var(--secondary-text-color)';

    const parts = [];
    if (!isNaN(mn)) parts.push(`min ${pmcFrAuto(mn)}`);
    if (!isNaN(cls)) {
      const d = numeric ? Math.round((val - cls) * 100) / 100 : NaN;
      parts.push(`classe ${pmcFr(cls, 2)}${isNaN(d) ? '' : ` (${d >= 0 ? '+' : ''}${pmcFrAuto(d)})`}`);
    }
    if (!isNaN(mx)) parts.push(`max ${pmcFrAuto(mx)}`);
    const coef = pmcN(g.coefficient);
    if (!isNaN(coef) && coef !== 1) parts.push(`coef ${pmcFrAuto(coef)}`);
    if (g.is_bonus) parts.push('bonus');
    if (g.is_optionnal) parts.push('optionnelle');

    return `
      <div class="g">
        <div class="gl">
          <span class="gt"><span class="gd">${pmcEsc(pmcDate(g.date))}</span>${
            g.comment ? `<span class="gc">${pmcEsc(g.comment)}</span>` : ''
          }</span>
          <span class="gv"><b style="color:${tone}">${pmcEsc(numeric ? pmcFrAuto(val) : raw || '–')}</b>${
            numeric ? `<span class="mut">/${pmcFrAuto(of)}</span>` : ''
          }</span>
        </div>
        ${
          numeric
            ? `<div class="track sm">
                ${hasBand ? `<div class="band" style="left:${pmcPct(mn * k)}%;width:${Math.max(0, pmcPct(mx * k) - pmcPct(mn * k))}%"></div>` : ''}
                <div class="fill" style="width:${pmcPct(val * k)}%;background:${tone}"></div>
                ${!isNaN(cls) ? `<div class="tick cls" style="left:calc(${pmcPct(cls * k)}% - 1px)"></div>` : ''}
                ${!isNaN(mn) ? `<div class="tick min" style="left:${pmcPct(mn * k)}%"></div>` : ''}
                ${!isNaN(mx) ? `<div class="tick max" style="left:calc(${pmcPct(mx * k)}% - 2px)"></div>` : ''}
              </div>`
            : ''
        }
        <div class="sub">${parts.join(' · ')}</div>
      </div>`;
  }

  _row(a, subjectGrades, truncatedNote) {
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

    const key = pmcNorm(a.subject);
    const n = subjectGrades.length;
    const open = this._open.has(key);

    return `
      <div class="row ${open ? 'open' : ''}">
        <div class="main" data-s="${pmcEsc(key)}" role="button" tabindex="0" aria-expanded="${open}">
          <div class="line">
            <span class="subject"><i style="background:${pmcEsc(dot)}"></i>${pmcEsc(pmcCap(a.subject))}<span class="cnt">${n}</span></span>
            <span class="val"><b style="color:${tone}">${pmcFr(e, 2)}</b><span class="mut">/20</span><ha-icon class="chev" icon="mdi:chevron-down"></ha-icon></span>
          </div>
          <div class="track">
            ${hasBand ? `<div class="band" style="left:${pmcPct(mn)}%;width:${Math.max(0, pmcPct(mx) - pmcPct(mn))}%"></div>` : ''}
            <div class="fill" style="width:${pmcPct(e)}%;background:${tone}"></div>
            ${!isNaN(c) ? `<div class="tick cls" title="Moyenne de la classe" style="left:calc(${pmcPct(c)}% - 1px)"></div>` : ''}
            ${!isNaN(mn) ? `<div class="tick min" title="Moyenne la plus basse" style="left:${pmcPct(mn)}%"></div>` : ''}
            ${!isNaN(mx) ? `<div class="tick max" title="Moyenne la plus haute" style="left:calc(${pmcPct(mx)}% - 2px)"></div>` : ''}
          </div>
          <div class="sub">${parts.join(' · ')}</div>
        </div>
        ${
          open
            ? `<div class="grades">${
                n
                  ? subjectGrades.map((g) => this._gradeRow(g)).join('')
                  : `<div class="none">Aucune note dans cette matière sur la période.</div>`
              }${truncatedNote}</div>`
            : ''
        }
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

    // Notes de la période regroupées par matière (plus récentes d'abord)
    const allGrades = (h.states[sel.gradesId]?.attributes.grades || []).slice();
    const bySubject = {};
    allGrades.forEach((g) => {
      const k = pmcNorm(g.subject);
      (bySubject[k] = bySubject[k] || []).push(g);
    });
    Object.keys(bySubject).forEach((k) => bySubject[k].sort((x, y) => pmcDay(y.date) - pmcDay(x.date)));
    const totalN = parseInt(nbNotes, 10);
    const truncatedNote =
      !isNaN(totalN) && totalN > allGrades.length
        ? `<div class="none">Home Assistant ne transmet que ${allGrades.length} notes sur ${totalN} : la liste peut être incomplète.</div>`
        : '';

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
        .main { cursor:pointer; outline:none; border-radius:6px; }
        .main:focus-visible { box-shadow:0 0 0 2px var(--primary-color); }
        .cnt { font-size:11px; line-height:1; padding:3px 7px; border-radius:999px; color:var(--secondary-text-color);
               background:var(--secondary-background-color, rgba(128,128,128,.15)); }
        .chev { --mdc-icon-size:20px; margin-left:4px; color:var(--secondary-text-color); transition:transform .2s; }
        .row.open .chev { transform:rotate(180deg); }
        .val { display:flex; align-items:baseline; }
        .val .chev { align-self:center; }
        .grades { margin:8px 0 2px 4px; padding-left:12px; border-left:2px solid var(--divider-color); }
        .g { padding:6px 0; }
        .g + .g { border-top:1px dashed var(--divider-color); }
        .gl { display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:13px; }
        .gt { display:flex; flex-direction:column; min-width:0; }
        .gd { color:var(--secondary-text-color); font-size:12px; }
        .gc { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .gv b { font-size:18px; font-weight:600; }
        .gv .mut { font-size:12px; }
        .track.sm { height:8px; margin:6px 0 3px; border-radius:4px; }
        .track.sm .band { height:8px; border-radius:4px; }
        .track.sm .fill { top:2px; height:4px; }
        .track.sm .tick.cls { top:-2px; height:12px; }
        .track.sm .tick.min, .track.sm .tick.max { height:8px; }
        .none { font-size:12px; color:var(--secondary-text-color); padding:6px 0 2px; }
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
               ${list.map((a) => this._row(a, bySubject[pmcNorm(a.subject)] || [], truncatedNote)).join('')}
               ${legend}`
            : `<div class="empty">Aucune moyenne disponible pour cette période.</div>`
        }
        ${this._config.show_version === true ? `<div class="version">v${pmcEsc(PMC_VERSION)}</div>` : ''}
      </ha-card>`;

    this.shadowRoot.querySelectorAll('.chip').forEach((el) =>
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this._period = el.dataset.p;
        this._open = new Set();
        this._sig = '';
        this._render();
      })
    );
    const toggle = (key) => {
      if (this._open.has(key)) this._open.delete(key);
      else this._open.add(key);
      this._sig = '';
      this._render();
    };
    this.shadowRoot.querySelectorAll('.main[data-s]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        toggle(el.dataset.s);
      });
      el.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          toggle(el.dataset.s);
        }
      });
    });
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
