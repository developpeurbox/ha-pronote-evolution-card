# Pronote Evolution (ha-pronote-evolution-card)

Cartes Lovelace pour Home Assistant, destinées à l'intégration [hass-pronote](https://github.com/delphiki/hass-pronote) (delphiki, version 2.0 ou plus). Elles affichent les données Pronote des enfants : notes, moyennes, devoirs, messagerie, absences et retards.

## Les cartes

| Type | Rôle | Éditeur visuel |
|---|---|---|
| `custom:pronote-evolution-tabs-card` | Sélecteur d'enfants, résumé et onglets qui regroupent les autres cartes | oui |
| `custom:pronote-evolution-notes-card` | Liste des notes par période (min, max, moyenne de classe) | oui |
| `custom:pronote-evolution-moyennes-card` | Moyennes par matière, par période | oui |
| `custom:pronote-evolution-messagerie-card` | Informations et sondages, écran de lecture, marquage « lu » | non (YAML) |
| `custom:pronote-evolution-devoirs-card` | Devoirs à faire, popup avec texte complet et pièces jointes | non (YAML) |
| `custom:pronote-evolution-absences-retards-card` | Absences et retards, par période (T1, T2, Tout) | oui |

## Installation

### Avec HACS (recommandé)

1. HACS → menu ⋮ → **Dépôts personnalisés**.
2. Ajoute l'URL de ce dépôt, catégorie **Tableau de bord** (Dashboard).
3. Télécharge **Pronote Evolution**, puis recharge la page.

HACS ajoute normalement la ressource tout seul. Si ce n'est pas le cas, ajoute-la à la main (Paramètres → Tableaux de bord → ⋮ → Ressources) :

```
URL : /hacsfiles/ha-pronote-evolution-card/ha-pronote-evolution-card.js
Type : Module JavaScript
```

Une seule ressource suffit pour toutes les cartes.

### Manuelle

1. Copie `dist/ha-pronote-evolution-card.js` dans `/config/www/`.
2. Ajoute la ressource `/local/ha-pronote-evolution-card.js` (type : module).
3. À chaque mise à jour, ajoute `?v=2`, `?v=3`… à l'URL pour forcer le rechargement du cache.

## Configuration

Dans les exemples, remplace `pronote_nom_prenom` par le préfixe des capteurs de ton enfant (par exemple `sensor.pronote_nom_prenom_overall_average` donne `pronote_nom_prenom`).

### Option commune : `show_version`

Toutes les cartes acceptent `show_version: true` pour afficher leur numéro de version en bas. Elle est décochée par défaut.

### Notes

```yaml
type: custom:pronote-evolution-notes-card
child: pronote_nom_prenom
default_period: current   # ou trimestre_1, trimestre_2…
max_items: 8              # 0 = tout afficher
show_legend: true
ok_threshold: 10          # en dessous (sur 20) : rouge
```

### Moyennes

```yaml
type: custom:pronote-evolution-moyennes-card
child: pronote_nom_prenom
default_period: current
show_legend: true
ok_threshold: 10
```

### Devoirs

```yaml
type: custom:pronote-evolution-devoirs-card
entity: sensor.pronote_nom_prenom_homework
title: Devoirs à faire    # facultatif
max_days: 4               # nombre de jours affichés (case décochée)
show_all: false           # état initial de la case « tout afficher »
```

### Messagerie

```yaml
type: custom:pronote-evolution-messagerie-card
title: Messagerie
max_items: 5
default_child: all        # all ou le nom d'un enfant
children:
  - name: Enfant 1        # facultatif (sinon le surnom Pronote)
    entity: sensor.pronote_nom_enfant1_information_and_surveys
    messages_entity: sensor.pronote_nom_enfant1_discussions   # facultatif
  - name: Enfant 2
    entity: sensor.pronote_nom_enfant2_information_and_surveys
```

Le bouton « Marquer comme lu » appelle l'action `pronote.mark_as_read` (réglable avec `mark_as_read_service` et `mark_as_read_data`, voir l'en-tête de `src/pronote-evolution-messagerie-card.js`).

### Absences et retards

```yaml
type: custom:pronote-evolution-absences-retards-card
child: pronote_nom_prenom   # ou entity: sensor.pronote_nom_prenom_absences_trimestre_1
default_period: all         # all | current | trimestre_1 | semestre_1 …
title: Absences et retards  # facultatif
```

Les boutons de période (T1, T2, S1…) sont créés automatiquement à partir des capteurs `…_absences_*` et `…_delays_*` trouvés.

### Onglets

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

`${name}`, `${slug}` et les variables `vars` sont remplacés dans toute la configuration. Toutes les options (résumé, badges, couleurs…) sont décrites en tête de `src/pronote-evolution-tabs-card.js` et dans l'éditeur visuel.

> `show_version` d'une carte à onglets n'affiche pas la version des cartes qu'elle contient : chaque carte a sa propre option.

## Migration depuis les anciens noms

| Ancien type | Nouveau type |
|---|---|
| `pronote-tabs-card` | `pronote-evolution-tabs-card` |
| `pronote-notes-card` | `pronote-evolution-notes-card` |
| `pronote-moyennes-card` | `pronote-evolution-moyennes-card` |
| `pronote-messagerie-card` | `pronote-evolution-messagerie-card` |
| `pronote-homework-card-perso` | `pronote-evolution-devoirs-card` |
| `pronote-absences-retards-card` | `pronote-evolution-absences-retards-card` |

Retire les anciennes ressources avant d'ajouter la nouvelle, et remplace les `type: custom:…` dans les dashboards (y compris dans les onglets).

## Développement

```
src/    une carte par fichier : c'est ici qu'on modifie le code
dist/   le bundle généré (ha-pronote-evolution-card.js), celui que HACS installe
scripts/build.mjs   assemble src/ en dist/
```

```bash
npm run build     # régénère dist/ha-pronote-evolution-card.js
```

Chaque carte est enfermée dans sa propre fonction dans le bundle, donc deux cartes peuvent utiliser les mêmes noms de variables sans conflit.

### Versions

- **Version du dépôt** : `version` dans `package.json`, égale au tag git (`v0.1.1`). C'est elle que HACS suit.
- **Version d'une carte** : la constante `…VERSION` en haut de son fichier dans `src/`, affichée avec `show_version: true`. On l'incrémente quand cette carte change.

### Modifier une carte et publier

1. Modifie le fichier de la carte dans `src/`.
2. Incrémente la constante de version de cette carte.
3. Incrémente `version` dans `package.json` et ajoute une ligne dans `CHANGELOG.md`.
4. `npm run build`, puis commite `src/` **et** `dist/`.
5. Crée et pousse le tag :

   ```bash
   git tag v0.1.1
   git push origin main --tags
   ```

Seul le fichier modifié change dans `src/`. Le bundle est regénéré en entier, mais ce n'est qu'une étape de build.

### Workflows GitHub

| Fichier | Quand | Rôle |
|---|---|---|
| `ci.yml` | push sur `main`, pull request | vérifie la syntaxe, construit le bundle, échoue si `dist/` n'est pas à jour |
| `release.yml` | push d'un tag `v*` | vérifie que le tag correspond à `package.json`, reconstruit, publie la release avec le bundle en pièce jointe |
| `validate.yml` | push, chaque lundi | validation HACS (le dépôt doit être public, avec une description et des topics) |

Le dépôt s'appelle `ha-pronote-evolution-card` : le bundle `ha-pronote-evolution-card.js` porte le même nom, comme HACS l'attend (`hacs.json` le précise aussi).
