# COMCLICK — Démonstration du lundi 14 décembre 2026

**Objectif :** montrer un système interactif distribué (SID) : espace privé (téléphone) ↔ collectif (table tactile) ↔ métiers (tablettes serveurs et écrans Cuisine).

## 1. Préparation technique (avant 9 h)

1. Dans le dossier du projet : `git fetch origin`, puis `git switch hiba/cuisine-ui-demo` et `git pull origin hiba/cuisine-ui-demo`.
2. Démarrer `npm run dev` et vérifier que le serveur écoute bien sur **3001** et que le site est accessible sur **5173**.
3. **Sur un serveur vierge**, dans un autre terminal : `npm run demo:prepare`.
4. Vérifier : `npm run demo:verifier`.
5. Ouvrir les fenêtres/écrans listés ci-dessous. **Ne pas redémarrer Node.js : les commandes sont en mémoire.**
6. Si le script refuse car les tables sont occupées : **ne pas forcer**. Préparer un nouveau serveur vierge, ou libérer explicitement seulement les tables de démonstration après avoir confirmé qu'il n'y a aucune donnée à conserver.

### État créé automatiquement

| Table | Zone | Entrées | Plats | Desserts | Au démarrage |
|---|---|---|---|---|---|
| T1 | Serveur 1 | 2 burratas | 2 bœufs | 2 fondants | Entrées servies, clients en train de manger |
| T2 | Serveur 1 | 2 tartares | 2 risottos | 2 tartes citron | Entrées terminées, **débarassage demandé** |
| T11 | Serveur 2 | Carpaccio + chèvre chaud | Poulet + pâtes truffe | Tiramisu + crème brûlée | **Entrées et plats servis, débarrassés ; desserts à préparer** |
| T12 | Serveur 2 | 2 veloutés | 2 bars | 2 pavlovas | Entrées à préparer, 2 boissons commandées |

**Important :** le script n'ajoute pas de faux téléphone sur les places : les véritables téléphones peuvent se connecter aux places 1 et 2, lire leurs commandes et renseigner les allergies.

### Fenêtres à afficher

- Table tactile 1 : http://localhost:5173/table/1
- Table tactile 2 : http://localhost:5173/table/2
- Table tactile 11 : http://localhost:5173/table/11
- Table tactile 12 : http://localhost:5173/table/12
- Table tactile 3 (commande en direct optionnelle) : http://localhost:5173/table/3
- Téléphones : ouvrir le QR de la table, ou directement `http://IP-DU-PC:5173/m/1/1` et `/m/1/2`.
- Accueil/réservations : http://localhost:5173/app
- Serveur 1 : http://localhost:5173/serveur/1
- Serveur 2 : http://localhost:5173/serveur/2
- Cuisine : http://localhost:5173/cuisine/entrees, /cuisine/plats, /cuisine/desserts

## 2. Scénario principal — environ 8 à 10 minutes de démonstration

| Temps indicatif | Dispositif / acteur | Actions visibles | Ce que l'on argumente (cours) |
|---|---|---|---|
| 0:00–1:00 | Tous les postes | Afficher T1, T2, T11 et T12 déjà commandées et leur répartition S1/S2. | **SID et complémentarité** : même état, tâches différentes, pas de simple duplication d'écran. |
| 1:00–2:10 | Téléphone T1 place 1 + Table T1 | Scanner le QR ; retrouver son repas sur téléphone. Modifier régime/allergie si besoin. | **Espace personnel / données privées** ; couplage par QR, association à une place. |
| 2:10–3:20 | Cuisine Plats | Montrer T1 « À anticiper » (bœuf 15 min). Appuyer « Commencer » pour T1. Montrer T2 « À anticiper » et T12 selon leur état. | **Supervision et priorisation** : état du repas + durée + attente. Anticiper ≠ servir trop tôt. |
| 3:20–4:30 | Table T2 + Serveur 1 | Déjà « clients terminés ». Sur le serveur 1, confirmer « Débarrassée » ; retourner à Cuisine Plats : T2 devient à traiter. | **Transition inter-dispositifs** et retour d'état en temps réel. |
| 4:30–5:40 | Cuisine Entrées + Serveur 2 | Préparer 2 veloutés T12 → marquer prêts ; sur iPad serveur 2, « Servir » puis « Servi ». | **Séparation des zones** et coordination cuisine / salle. |
| 5:40–6:30 | Serveur 2 | Confirmer les deux boissons de T12 comme servies. | Ordres indépendants : boissons envoyées au serveur et non au poste Cuisine. |
| 6:30–8:10 | Cuisine Plats + Serveur 1 | Préparer puis marquer prêts les risottos T2 ; serveur 1 les sert (2 actions). Puis table 2 signale la fin du plat ; serveur 1 débarrasse. | **Machine à états** : choisi → envoyé → préparation → prêt → servi, et Entrées → Plats → Desserts. |
| 8:10–9:30 | Cuisine Desserts + Serveur 2 | **Table 11 : desserts déjà attendus.** Commencer tiramisu et crème brûlée, marquer prêts puis servir depuis l'iPad Serveur 2. | **Continuité** du scénario complet et **espace privé** pour le paiement. |

**Attention** : la fin du repas, la facture et le paiement doivent être vérifiés sur l'application lors de la répétition ; selon la logique actuelle, le téléphone peut n'afficher automatiquement l'addition que lorsque ses plats sont servis et qu'un dessert a été commandé.

## 3. Fonctionnalités complémentaires à montrer brièvement (si le temps le permet)

Pour couvrir le maximum de fonctionnalités sans compromettre le scénario principal, ouvrir la **Table 3**, restée vierge :

1. **Accueil / réservation :** sur `/app`, créer une réservation à une date et un créneau futurs ; sur l'iPad serveur, aller dans **Réservations** puis retrouver l'arrivée / l'attribution de table. Ne pas installer cette réservation si elle perturbe les tables utilisées par le scénario.
2. **QR et présélection :** ouvrir deux téléphones sur `/m/3/1` et `/m/3/2` après avoir ouvert T3 dans l'accueil serveur ; présélectionner des plats sur mobile, faire le choix final sur la table et valider à deux.
3. **Partage :** proposer une burrata depuis le téléphone de la place 1 ; depuis la table tactile, la place 2 rejoint le partage. **Un seul plat, montant réparti entre participants**. Ne pas ajouter la même burrata deux fois.
4. **Personnalisation :** sur un plat `choisi`, utiliser **Modifier** puis sélectionner la cuisson ou retirer un ingrédient : ces options sont gérées automatiquement.
5. **Demande libre :** sur un plat non encore envoyé, ajouter une précision au chef. Le serveur peut accepter/refuser ou **transmettre à la cuisine** ; la cuisine peut répondre. Attention : les demandes expirent en **60 secondes** à chaque étape ; prévoir ce test avant la démonstration.
6. **Boissons :** sélectionner les boissons par place depuis la table tactile et observer leur apparition chez le serveur concerné.
7. **Paiement et avis :** en fin de repas sur un téléphone lié, consulter l'addition individuelle ; tester paiement et avis si le parcours a été répété.

## 4. Points d'attention / limites à expliquer honnêtement

- Les **commandes ne persistent pas au redémarrage** du serveur : il faut réexécuter `npm run demo:prepare` après un redémarrage sur un état vierge (tables 1, 2, 11 et 12 inoccupées).
- Le serveur est **un point central de synchronisation** (Socket.IO) : la reconnexion est gérée côté client mais la robustesse aux coupures longues reste à éprouver.
- Les **durées Cuisine sont indicatives**, pas une prédiction exacte du temps d'attente.
- Les **régimes et allergies** déclenchent des avertissements d'interface : ils ne garantissent pas la sécurité alimentaire.
- La démo repose sur des rôles et des appareils simulés via des navigateurs lorsque les vrais dispositifs ne sont pas disponibles ; ne pas prétendre avoir testé une grande table tactile physique si ce n'est pas le cas.
- Ne pas promettre « toutes les fonctionnalités en 10 minutes » : les capacités réservations, partage, demandes spéciales, addition et avis peuvent être montrées en bonus ou préparées comme variantes.

## 5. Script oral argumenté très court

> « Nous avons réparti les tâches selon les territoires et les rôles. Le téléphone constitue l'espace personnel du client ; la table tactile, l'espace collaboratif du groupe ; l'iPad sert à la mobilité des serveurs ; les trois postes de cuisine permettent la supervision. Lorsqu'une table valide, le serveur central relaie les changements par Socket.IO. Nous montrons maintenant quatre tables à des étapes différentes pour illustrer la continuité d'action et la priorisation. »

**Test final indispensable :** faire une répétition chronométrée sur les vrais dispositifs, vérifier chaque bouton et conserver une personne chargée du serveur Node.js pendant toute la démonstration.
