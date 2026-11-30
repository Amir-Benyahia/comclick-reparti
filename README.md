# COMCLICK réparti

Table tactile de restaurant reliée au téléphone des clients et aux écrans du personnel.

## Lancer

```bash
npm install
npm run dev
```

- Accueil général : `http://localhost:5173/`
- Appli client (compte, menus, réservation) : `http://localhost:5173/app`
- Réception (demandes, disponibilités, salle) : `http://localhost:5173/reception`
- Table tactile : `http://localhost:5173/table/1`
- Téléphone à table : scanner le QR code de sa zone sur la table
- Cuisine : `http://localhost:5173/cuisine`

Pour tester sans les écrans réception et cuisine : `npm run simuler -- ouvrir 1` (ou `ouvrir 1 2` pour coupler deux tables), `installer CODE` pour une réservation, puis `accepter`, `refuser`, `pret` ou `liberer 1`.

## Module serveur de salle (Waiter)

Interface : `http://localhost:5173/serveur`. Le travail de réception reste intact.

- Les réservations confirmées/attribuées et installées sont envoyées via `waiter:reservations` au salon `serveur`. Les coordonnées privées ne figurent pas dans ce message.
- Le bouton Installer utilise `resa:seat` déjà présent : ouvre les tables et synchronise la réception. Le serveur et la réception peuvent installer, selon le workflow existant ; une seconde installation est refusée.
- `all:state` contient les tables et plats : le serveur de salle détecte les transitions vers `envoye` et `pret` et affiche les notifications. Le message `dish:ready` existant reste disponible. Les états courants sont récupérés à la reconnexion ; l'historique des notifications est local à la page.
- `dish:served` accepte uniquement un plat prêt et renvoie un accusé de réception. L'état `servi` est diffusé à la table et au personnel.
- `assist:request` est émis par la table ouverte ; un seul appel actif par table. `assist:resolve` est émis par le serveur de salle. L'état est partagé par `table:state` et `all:state`.

### Démonstration manuelle
1. Ouvrir `/reception`, `/serveur`, `/table/1`, `/cuisine` dans des onglets distincts (adapter le numéro de table à la réservation).
2. Depuis `/app`, créer une réservation pour aujourd'hui ; l'accepter dans la réception et attribuer une table libre. Vérifier la notification et la réservation côté serveur de salle.
3. Depuis l'onglet Réservations du serveur, installer le groupe. Vérifier l'ouverture de la table et le statut Installée côté réception.
4. Sur la table, appeler le serveur. Traiter l'appel dans Service & tables ; vérifier le retour du bouton à son état initial.
5. Ouvrir une place, ajouter un plat, valider, envoyer la commande. Vérifier la notification et l'état En cuisine.
6. En cuisine, commencer la préparation, puis marquer la commande prête. Vérifier l'état Prêt et la notification côté serveur.
7. Marquer chaque plat Servi. Vérifier la synchronisation sur la table et la disparition des plats servis de la liste de cuisine.
8. Recharger l'interface serveur : les réservations, commandes et appels actifs sont récupérés. Le journal de notifications de la page repart à zéro.

Limites : prototype avec état central en mémoire et rôles déclaratifs, sans authentification réelle ni stockage durable. Les dépendances npm n'étaient pas disponibles dans l'environnement de préparation ; la validation syntaxique ne remplace pas un test de bout en bout.
