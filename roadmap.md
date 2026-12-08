# Configuration Google Search Console

- [x] Vérifier la connexion Google et les propriétés accessibles.
- [x] Préparer la balise META et le sitemap sur le domaine principal.
- [x] Publier les corrections après approbation, valider www.rifelegance.com et soumettre son sitemap (31 URLs, aucune erreur signalée par Google).

# Génération de descriptions produits

- [x] Ajouter une génération AI Gateway réservée aux administrateurs, avec validation des détails.
- [x] Intégrer un aperçu modifiable aux formulaires de création et de modification, sans publication automatique.
- [x] Tester les droits, les erreurs et l’application de la description ; déployer la fonction.
- [ ] Vérifier le parcours complet dans l’application avec une session administrateur réelle — accès indisponible pour ce Supabase externe.

# Fiche du chapeau berbère

- [x] Remplacer les photos dominées par le sac par des vues centrées sur le chapeau.
- [x] Compléter et harmoniser les descriptions française et anglaise avec les données vérifiables.
- [x] Vérifier le rendu public de la fiche et de sa galerie.
- [ ] Ajouter de vrais avis clients — en attente de témoignages authentiques ; aucun avis fictif ne sera publié.

# Vérification du formulaire de contact

- [ ] Désactiver le blocage des adresses IP inconnues dans Brevo — la page de sécurité exige une connexion au compte ; l’API ne propose pas ce réglage.
- [x] Envoyer un message de test depuis /contact.
- [x] Vérifier son enregistrement avec le statut « new ».
- [x] Ajouter l’écran admin des messages avec liste masquée, détail audité et changement de statut super-admin.
- [ ] Vérifier sa réception dans l’interface admin avec une session administrateur réelle — accès indisponible pour ce Supabase externe.

# Commande test et confirmation

- [x] Reconnecter Brevo et vérifier la clé ainsi que l’expéditeur.
- [x] Créer une commande réelle du cabas avec remise ABO, total 31,50 € et paiement à la livraison.
- [x] Corriger le statut des commandes à la livraison et déclencher leur e-mail de confirmation.
- [x] Vérifier l’acceptation et la remise de l’e-mail par Brevo pour la commande créée.
- [ ] Désactiver le blocage des adresses IP inconnues dans Brevo — connexion au compte Brevo requise.
- [x] Confirmer la remise et l’ouverture de l’e-mail via les événements Brevo.

# Motifs d’attente dans les historiques

- [x] Partager les raisons liées au statut et au paiement à la livraison entre les deux historiques.
- [x] Masquer les confirmations inaccessibles sans modifier les droits d’accès.
- [x] Vérifier les cas paiement, validation, livraison et statut inconnu : 39 tests réussis ; aperçu navigateur vérifié avec des données fictives (sans session client réelle).
- [x] Confirmer que le commit `a41f6ad3` est publié et que les nouveaux libellés sont servis sur www.rifelegance.com.
- [x] Contrôler la règle avec la vraie commande `006FB793` : « Commande validée. En attente de préparation par la boutique. » et montant dû au livreur ; 37 tests ciblés réussis.
- [ ] Vérifier l’historique publié dans une session client réelle — Supabase externe ne permet pas à Lovable de créer cette session.

## Cohérence du catalogue (8 décembre 2026)

- [x] Corriger le texte anglais du sac Premium et retirer les photos de panier de « Chapeaux Soleil ».
- [x] Cabas : photos du cabas uni ; Chapeau de Soleil Tressé : catégorie Chapeaux et photos du chapeau.
- [x] Masquer « Pochette Brodée à la Main » — à réafficher quand le propriétaire envoie les photos de la pochette.
- [x] Un seul modèle de chapeau : le propriétaire garde les trois fiches visibles ; rien à masquer.

## Aperçu animé Apple Messages

- [x] Créer une boucle avec les photos réelles de la boutique, sans son.
- [x] Ajouter la vidéo de partage et les textes français, conserver la photo fixe et le domaine principal.
- [x] Vérifier la vidéo et les balises : lecture navigateur réussie, MP4 1200×630 de 6 secondes, 868 Ko, sans son.
- [ ] Publier l’aperçu sur www.rifelegance.com — en attente de l’approbation du propriétaire.
