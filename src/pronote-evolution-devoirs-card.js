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
