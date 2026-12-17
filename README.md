# Pronote Card Évolution

Pronote Card Évolution — Cartes HACS (tableau de bord) pour Home Assistant.

[![PayPal](https://img.shields.io/badge/paypal-me-blue.svg?style=for-the-badge&color=purple&logo=paypal&logoColor=ccc&link=https%3A%2F%2Fpaypal.me%2Fhlaissus%2F5)](https://paypal.me/hlaissus/5)
[![GitHub Release](https://img.shields.io/github/v/release/developpeurbox/ha-pronote-evolution-card?style=for-the-badge&color=blue)](https://github.com/developpeurbox/ha-pronote-evolution-card/releases)
[![hacs_badge](https://img.shields.io/badge/HACS-Custom-41BDF5.svg?style=for-the-badge&color=blue)](https://github.com/hacs/integration)
[![Community Forum](https://img.shields.io/badge/community-forum-brightgreen.svg?style=for-the-badge&color=pink)](https://forum.hacf.fr/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg?style=for-the-badge)](https://github.com/developpeurbox/ha-pronote-evolution-card/blob/main/LICENSE)

![Téléchargements](https://img.shields.io/github/downloads/developpeurbox/ha-pronote-evolution-card/total?label=T%C3%A9l%C3%A9chargements)
[![Validation HACS](https://github.com/developpeurbox/ha-pronote-evolution-card/actions/workflows/validate.yml/badge.svg)](https://github.com/developpeurbox/ha-pronote-evolution-card/actions/workflows/validate.yml)
[![CI](https://github.com/developpeurbox/ha-pronote-evolution-card/actions/workflows/ci.yml/badge.svg)](https://github.com/developpeurbox/ha-pronote-evolution-card/actions/workflows/ci.yml)

Cartes personnalisées pour Home Assistant permettant de suivre les données Pronote de la famille (notes, moyennes, devoirs, messagerie, absences et retards, onglets), à partir de l'intégration [hass-pronote](https://github.com/delphiki/hass-pronote) (version 2.0 ou plus).

## 🎴 Les cartes

| Type | Rôle | Éditeur visuel |
|---|---|---|
| 🗂️ `custom:pronote-evolution-tabs-card` | Sélecteur (enfants et vues), résumé et onglets qui regroupent les autres cartes, badge de non lus | oui |
| 📝 `custom:pronote-evolution-notes-card` | Liste des notes par période (min, max, moyenne de classe) | oui |
| 📊 `custom:pronote-evolution-moyennes-card` | Moyennes par matière, par période | oui |
| ✉️ `custom:pronote-evolution-messagerie-card` | Informations, sondages et discussions, écran de lecture, marquage « lu » | oui |
| 📒 `custom:pronote-evolution-devoirs-card` | Devoirs à faire, popup avec texte complet et pièces jointes | oui |
| ⏰ `custom:pronote-evolution-absences-retards-card` | Absences et retards, par période (T1, T2, Tout) | oui |

> 🧱 **Les cartes sont indépendantes.** Chacune fonctionne seule, avec ses propres capteurs : tu peux n'en utiliser qu'une, sans les autres.
> **Seule la carte à onglets (🗂️) regroupe d'autres cartes** : elle les affiche dans ses onglets.

## 📦 Installation

### 🧩 Avec HACS (recommandé)

1. HACS → menu ⋮ → **Dépôts personnalisés**.
2. Ajoute `https://github.com/developpeurbox/ha-pronote-evolution-card`, catégorie **Tableau de bord** (Dashboard).
3. Télécharge **Pronote Card Évolution**, puis recharge la page.

HACS ajoute normalement la ressource tout seul. Si ce n'est pas le cas, ajoute-la à la main (Paramètres → Tableaux de bord → ⋮ → Ressources) :

```
URL : /hacsfiles/ha-pronote-evolution-card/ha-pronote-evolution-card.js
Type : Module JavaScript
```

Une seule ressource suffit pour toutes les cartes.

### 🛠️ Manuelle

1. Copie `dist/ha-pronote-evolution-card.js` dans `/config/www/`.
2. Ajoute la ressource `/local/ha-pronote-evolution-card.js` (type : module).
3. À chaque mise à jour, ajoute `?v=2`, `?v=3`… à l'URL pour forcer le rechargement du cache.

## ⚙️ Configuration

Dans les exemples, remplace `pronote_nom_prenom` par le préfixe des capteurs de ton enfant (par exemple `sensor.pronote_nom_prenom_overall_average` donne `pronote_nom_prenom`).

### 🔖 Option commune : `show_version`

Toutes les cartes acceptent `show_version: true` pour afficher leur numéro de version en bas. Elle est décochée par défaut.

### 📝 Notes

```yaml
type: custom:pronote-evolution-notes-card
child: pronote_nom_prenom
default_period: current   # ou trimestre_1, trimestre_2…
max_items: 8              # 0 = tout afficher
show_legend: true
ok_threshold: 10          # en dessous (sur 20) : rouge
```

### 📊 Moyennes

```yaml
type: custom:pronote-evolution-moyennes-card
child: pronote_nom_prenom
default_period: current
show_legend: true
ok_threshold: 10
```

### 📒 Devoirs

```yaml
type: custom:pronote-evolution-devoirs-card
child: pronote_nom_prenom   # ou entity: sensor.pronote_nom_prenom_homework
title: Devoirs à faire    # facultatif
max_days: 4               # nombre de jours affichés (case décochée)
show_all: false           # état initial de la case « tout afficher »
```

### ✉️ Messagerie

```yaml
type: custom:pronote-evolution-messagerie-card
title: Messagerie
max_items: 5
default_child: all        # all ou le nom d'un enfant
show_discussions: true    # false = masquer les discussions
default_filter: all       # all | messages | discussions
children:
  - child: pronote_nom_enfant1   # préfixe des capteurs, comme pour les autres cartes
    name: Enfant 1               # facultatif (sinon le surnom Pronote)
  - child: pronote_nom_enfant2
```

Pour un seul enfant, `child: pronote_nom_enfant1` à la racine suffit. L'ancienne syntaxe `entity: sensor.…_information_and_surveys` reste acceptée.

La carte affiche les informations et sondages **et** les discussions. Le capteur des discussions est détecté automatiquement (`sensor.pronote_…_discussions`, `…_messagerie`, ou tout capteur du même enfant qui porte l'attribut `discussions`) ; sinon ajoute `messages_entity: sensor.xxx` dans l'enfant. Si rien n'est trouvé, la carte l'indique en bas.

- **Filtres** : « Tout / Messages / Discussions » sont toujours affichés, avec le nombre d'éléments et une pastille de non lus.
- **Conversation** : un clic sur une discussion l'ouvre, avec les messages de l'enfant à droite. Le capteur ne fournit que les derniers messages de chaque discussion : la carte indique combien de messages plus anciens ne sont pas disponibles.
- **Marquer comme lu** : le bouton « Lu ✓ » appelle l'action `pronote.mark_as_read` (`kind`, `key`, `read`, `acknowledge`) pour les informations comme pour les discussions. Pour une information qui demande un accusé de réception, il est envoyé en même temps. Réglable avec `mark_as_read_service` et `mark_as_read_data` (voir l'en-tête de `src/pronote-evolution-messagerie-card.js`).

> Les discussions et l'action `pronote.mark_as_read` avec `kind` nécessitent une version de hass-pronote qui fournit le capteur « Discussions » (testé avec 2.8.0-messagerie.1).

### ⏰ Absences et retards

```yaml
type: custom:pronote-evolution-absences-retards-card
child: pronote_nom_prenom   # ou entity: sensor.pronote_nom_prenom_absences_trimestre_1
default_period: all         # all | current | trimestre_1 | semestre_1 …
title: Absences et retards  # facultatif
```

Les boutons de période (T1, T2, S1…) sont créés automatiquement à partir des capteurs `…_absences_*` et `…_delays_*` trouvés.

## 🗂️ Onglets

La carte à onglets regroupe les autres cartes, avec un sélecteur d'enfants. Exemple minimal :

```yaml
type: custom:pronote-evolution-tabs-card
children:
  - name: Enfant 1
    slug: enfant1
  - name: Enfant 2
    slug: enfant2
tabs:
  - label: Notes
    icon: mdi:school
    card: { type: custom:pronote-evolution-moyennes-card, child: "pronote_nom_${slug}" }
  - label: Vie sco.
    icon: mdi:account-clock
    card: { type: custom:pronote-evolution-absences-retards-card, child: "pronote_nom_${slug}" }
```

`${name}`, `${slug}` et les variables `vars` sont remplacés dans toute la configuration. Toutes les options sont décrites en tête de `src/pronote-evolution-tabs-card.js`.

- **Sélecteur (enfants et vues)** : chaque entrée est une pastille, soit un enfant avec ses onglets, soit une vue à carte unique (ex. une pastille « Messages » avec `card:`).
- **Résumé de l'enfant** : affiché automatiquement, sans capteur à renseigner. La carte retrouve les capteurs hass-pronote grâce au `slug` (classe, horaires du jour et du prochain jour, cours annulés ou modifiés, moyenne). `prefix:` permet de forcer le préfixe des capteurs, et `summary: false` masque le résumé.
- **Clic sur le résumé** : « Aujourd'hui » ou le prochain jour ouvre l'onglet `alert_tab` (par défaut `Cours`, s'il existe). `navigation_path` ouvre une page au clic sur le haut du résumé.
- **Badge de non lus automatique** : une pastille ou un onglet dont la carte est la carte messagerie affiche le nombre de non lus (informations et discussions). `badge: false` le masque et un `badge:` explicite reste prioritaire (avec `unread: true`, il accepte des entités ou des préfixes d'enfant comme `pronote_nom_prenom`). `debug: true` détaille le calcul dans la console.
- **Éditeur visuel** : l'onglet par défaut se choisit dans une liste (« Affichage »). Les icônes des onglets, la version, les couleurs et l'arrondi sont dans « Personnalisation ». La section « Résumé de l'enfant » permet de l'afficher ou non, et de choisir l'onglet et la page ouverts au clic.


## 💻 Développement

```
src/    une carte par fichier : c'est ici qu'on modifie le code
dist/   le bundle généré (ha-pronote-evolution-card.js), celui que HACS installe
scripts/build.mjs   assemble src/ en dist/
```

```bash
npm run build     # régénère dist/ha-pronote-evolution-card.js
```

Chaque carte est enfermée dans sa propre fonction dans le bundle, donc deux cartes peuvent utiliser les mêmes noms de variables sans conflit.
