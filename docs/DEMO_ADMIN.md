# Démo du 14 décembre – préparation admin
Base : archive main b18749d716f3db99bf0564fa72b5596d31c23508. Ne remplacez pas main après les changements d'Amir : appliquez le patch sur une nouvelle branche depuis main actualisé.

## Local (PowerShell)
```powershell
npm ci
$env:COMCLICK_DEMO_TOKEN = 'choisir-un-code-prive'
npm run dev
```
Ouvrir http://localhost:5173/admin, entrer le code, cliquer Initialiser le scénario, confirmer. Ne pas exécuter demo:prepare en plus. Utiliser un serveur de démonstration isolé. Le bouton refuse les tables non démo occupées, couplées ou avec une réservation installée. Une seconde initialisation remplace les sept tables de démo et leurs liens téléphone; actualiser les mobiles. Si une table de démo a été libérée et réoccupée par un vrai groupe, le bouton refuse. Les comptes, réservations, avis et autres tables ne sont pas remis à zéro. Les réservations peuvent chevaucher les tables fictives : utiliser une instance de test exclusivement.

## Déploiement mono-service Node
Build : `npm ci && npm run build`. Start : `npm start`. Configurer `COMCLICK_DEMO_TOKEN` comme secret du service (pas VITE_...). Le serveur utilise PORT fourni par l'hébergeur. Ouvrir https://votre-domaine/admin. Socket.IO doit être supporté; garder une seule instance serveur. Si déploiement séparé existant, conserver le proxy /socket.io et /api. QR : domaine courant hors localhost. Ne pas utiliser un site public réel avec les données fictives. Les tables sont en mémoire; réinitialiser après redémarrage.

## Vérification
`node --test tests/demo-state.test.js` puis `npm run build`. Répéter sur navigateur avec les deux serveurs et trois postes cuisine. Le test unitaire ne remplace pas un test de bout en bout. Voir le PDF séparé pour le conducteur.
