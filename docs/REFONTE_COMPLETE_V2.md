# ABIDJAN LIFE ONLINE — Refonte complète V2

## Objectif
Refondre l'expérience entière sans effacer les comptes, les sauvegardes ni les systèmes déjà utiles. La version V2 doit rester jouable sur mobile et PC, viser les appareils de 4 Go de RAM et être livrée d'abord en aperçu Vercel, jamais directement en production.

## Règles de ville et de progression

### Communes
- Au lancement V2, seules **Le Plateau** et **Adjamé** sont ouvertes.
- Les autres communes restent visibles sur la carte avec un état « bientôt disponible » et une indication de mise à jour future.
- Le contrôle d'accès est autoritaire côté serveur : spawn, position, sauvegarde, véhicule, Yango, entrée/sortie d'intérieur et téléportation.
- Les limites doivent provenir des véritables polygones de communes / données géographiques du monde, et non de rectangles approximatifs qui se chevauchent.
- Les coordonnées intérieures sont séparées des coordonnées extérieures ; une porte ne peut être utilisée que depuis une parcelle autorisée.

### PNJ et circulation
- Le graphe routier de circulation est construit uniquement à partir des segments autorisés.
- Les routes, points de prise en charge et destinations Yango sont validés sur tout leur trajet, pas seulement à leurs extrémités.
- Les véhicules sont créés et réinitialisés sur des routes accessibles ; aucun itinéraire ne traverse une commune verrouillée.
- Les PNJ piétons sont générés près des zones de vie, commerces, écoles, arrêts et lieux d'activité accessibles.
- Le budget de population et de véhicules est réparti par secteur chargé, densité utile et distance au joueur. Les communes verrouillées ne consomment pas le budget de simulation.
- Les véhicules et PNJ éloignés passent en LOD simplifié ou sont désactivés ; le trafic ne doit pas se concentrer sur un seul point.

## Cohérence géographique et urbaine
- Le Plateau et Adjamé doivent suivre la carte et la structure réelle d'Abidjan : axes, carrefours, rues secondaires, ponts, lagune, relief, quartiers, parcelles et points de repère.
- Les bâtiments suivent l'orientation et l'alignement des rues et des parcelles ; les maisons, commerces, bureaux, écoles et équipements publics ont des gabarits cohérents avec leur environnement.
- Les trottoirs sont séparés des chaussées ; les intersections et passages piétons sont continus ; les routes restent visuellement distinctes du terrain.
- Conserver les infrastructures et bâtiments déjà corrects. Ne remplacer un élément que si son successeur est vérifié et raccordé au monde.
- Les façades et intérieurs visitables partagent un identifiant de bâtiment et une position de retour exacte.

## Fonctionnalités : règles de cohérence
- Travail, études, logement, commerces, transport, téléphone, banque/Wave, factures et services Internet utilisent une même horloge de jeu et un même profil de joueur.
- Chaque transaction financière est validée côté serveur, idempotente et enregistrée avant d'afficher le nouveau solde.
- Les offres d'emploi et de logement vérifient propriété, qualification, disponibilité, commune et solde.
- Les achats, ventes, véhicules, propriétés, appareils, factures et progression sont restaurés depuis les données persistantes.
- Le client ne peut pas imposer librement son argent, ses objets, ses droits, sa commune ou son état de mission au serveur.
- Les systèmes non disponibles affichent un état clair plutôt que de simuler une réussite.

## Comptes et sécurité
- Conserver les comptes existants et migrer les anciens formats de manière vérifiée ; aucune suppression globale ni réinitialisation de comptes.
- Le serveur utilise un secret JWT stable et obligatoire, stocké uniquement dans les variables d'environnement Render. Pas de secret aléatoire différent à chaque redémarrage.
- Les mots de passe sont hachés exclusivement côté serveur avec bcrypt (ou un mécanisme équivalent éprouvé), jamais stockés en clair ni dans localStorage.
- Limiter les tentatives de connexion et d'inscription par IP et par numéro, utiliser des messages qui ne révèlent pas l'existence d'un compte, et faire expirer les codes de récupération.
- Les jetons et sessions doivent pouvoir être révoqués ; les secrets Supabase restent exclusivement côté backend.
- Vérifier les règles RLS et les privilèges avant toute migration de base de données.

## Multijoueur
- Authentifier la connexion Socket.IO avec un jeton vérifié côté serveur.
- Le serveur reste l'autorité pour l'identité, la position, les communes, les transactions et les événements persistants.
- Les joueurs ne reçoivent que les entités de leur secteur et des secteurs voisins nécessaires à la continuité visuelle.
- Synchroniser les mouvements, véhicules utilisés, messages, présence et événements partagés sans diffuser les numéros de téléphone.
- Tester au minimum deux comptes distincts dans deux navigateurs/appareils, avec reconnexion, déplacement, messages et restauration de sauvegarde.

## Architecture et performances
- Découper le monde en secteurs spatiaux ; charger/décharger les bâtiments, véhicules, PNJ, éclairages et détails autour du joueur.
- Employer des LOD cohérents, des instanciations pour les objets répétés, des limites de mémoire et des mises à jour à fréquence réduite pour les entités éloignées.
- Réduire les allocations dans la boucle de rendu et éviter de recalculer tout le monde à chaque image.
- Prévoir des profils mobile / PC et tester sur un budget mémoire cible de 4 Go.

## Parcours de livraison
1. Audit et sauvegarde des branches / données existantes.
2. Implémentation isolée dans `refonte/complete-game-v2`.
3. Tests unitaires de zones, routes, identité, transactions et synchronisation.
4. Aperçu Vercel sur le projet `abidjan-life` (équipe AF_GAMER_ci), sans promotion production.
5. Tests navigateur PC/mobile et test multijoueur à deux comptes.
6. Publication uniquement après validation explicite.

## Critères d'acceptation minimaux
- Impossible pour un joueur standard d'entrer, se déplacer, sauvegarder, téléporter ou conduire dans une commune verrouillée.
- PNJ, circulation et Yango restent dans les communes ouvertes et utilisent des itinéraires valides.
- Aucun compte existant ni sauvegarde n'est perdu.
- Inscription, connexion, récupération et reconnexion fonctionnent avec le secret JWT stable.
- Deux joueurs voient leur présence et leurs interactions partagées, sans accès aux données privées de l'autre.
- Les systèmes d'argent et d'inventaire ne peuvent pas être modifiés en falsifiant les données client.
- Le jeu se charge et reste utilisable sur mobile et PC avec un budget mémoire de 4 Go.
