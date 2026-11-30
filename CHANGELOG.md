# Changelog

## 0.2.1

- `pronote-evolution-tabs-card` : un `badge:` avec `unread: true` accepte aussi des préfixes d'enfant (ex. `pronote_nom_prenom`) en plus des entités
- Nom affiché dans HACS : « Pronote Card Évolution » (le nom du dépôt et des cartes ne change pas)

## 0.2.0

- `pronote-evolution-messagerie-card` (0.2.1) : discussions (liste, conversation, filtres Tout / Messages / Discussions avec compteurs), configuration par `child`, éditeur visuel, bouton « lu » compatible avec `pronote.mark_as_read` (`kind`), marquage des discussions
- `pronote-evolution-tabs-card` (0.2.1) : badge de non lus automatique pour les cartes messagerie, vues à carte unique dans le sélecteur, éditeur avec Affichage et Personnalisation séparés, option `debug`
- `pronote-evolution-devoirs-card` (0.2.0) : éditeur visuel, configuration par `child` comme les autres cartes

## 0.1.0

Première version publiée. Toutes les cartes démarrent en 0.1.0 :

- `pronote-evolution-tabs-card` : sélecteur d'enfants, résumé et onglets
- `pronote-evolution-notes-card` : liste des notes par période
- `pronote-evolution-moyennes-card` : moyennes par matière (min, max, classe)
- `pronote-evolution-messagerie-card` : informations et sondages, écran de lecture
- `pronote-evolution-devoirs-card` : devoirs à faire, popup de détail
- `pronote-evolution-absences-retards-card` : absences et retards par période
- Option `show_version` (décochée par défaut) sur toutes les cartes
