'use strict';
// Référence des façons de marquer : ce que suivent la progression et la page Référence.
const c = (r, s) => ({ r, s });

const ELEMENTS = [
  { id: 'jeu-quinze', cat: 'jeu', name: 'Quinze', pts: '2', text: 'Le total des cartes posées sur la table fait exactement 15.', example: [c(7, 'H'), c(8, 'S')] },
  { id: 'jeu-31', cat: 'jeu', name: 'Trente-et-un', pts: '2', text: 'Le total atteint exactement 31. Le compte repart ensuite de zéro.', example: [c(10, 'S'), c(12, 'H'), c(5, 'D'), c(6, 'C')] },
  { id: 'jeu-paire', cat: 'jeu', name: 'Paire', pts: '2', text: 'Tu poses une carte de même rang que la précédente.', example: [c(9, 'C'), c(9, 'H')] },
  { id: 'jeu-brelan', cat: 'jeu', name: 'Brelan', pts: '6', text: 'Trois cartes de même rang posées à la suite.', example: [c(4, 'S'), c(4, 'D'), c(4, 'C')] },
  { id: 'jeu-carre', cat: 'jeu', name: 'Carré', pts: '12', text: 'Quatre cartes de même rang à la suite. Rare et très payant.', example: [c(2, 'S'), c(2, 'D'), c(2, 'C'), c(2, 'H')] },
  { id: 'jeu-suite', cat: 'jeu', name: 'Suite', pts: '3 et plus', text: 'Les dernières cartes posées forment une suite, dans n\'importe quel ordre. Un point par carte.', example: [c(5, 'S'), c(3, 'H'), c(4, 'D')] },
  { id: 'jeu-go', cat: 'jeu', name: 'Go', pts: '1', text: 'Plus personne ne peut poser sans dépasser 31 : le dernier à avoir posé marque 1 point.', example: [] },
  { id: 'jeu-derniere', cat: 'jeu', name: 'Dernière carte', pts: '1', text: 'Celui qui pose la toute dernière carte de la manche marque 1 point.', example: [] },
  { id: 'jeu-valet-retourne', cat: 'jeu', name: 'Valet retourné', pts: '2', text: 'La carte de départ coupée est un valet : le donneur marque 2 points tout de suite.', example: [c(11, 'D')] },
  { id: 'main-quinze', cat: 'main', name: 'Quinze', pts: '2', text: 'Chaque groupe de cartes dont le total fait 15, carte de départ comprise. Les figures valent 10.', example: [c(5, 'H'), c(13, 'S')] },
  { id: 'main-paire', cat: 'main', name: 'Paire', pts: '2', text: 'Deux cartes de même rang.', example: [c(8, 'S'), c(8, 'D')] },
  { id: 'main-brelan', cat: 'main', name: 'Brelan', pts: '6', text: 'Trois cartes de même rang, soit trois paires.', example: [c(6, 'S'), c(6, 'D'), c(6, 'H')] },
  { id: 'main-carre', cat: 'main', name: 'Carré', pts: '12', text: 'Quatre cartes de même rang, soit six paires.', example: [c(12, 'S'), c(12, 'D'), c(12, 'H'), c(12, 'C')] },
  { id: 'main-suite', cat: 'main', name: 'Suite', pts: '3 à 5', text: 'Trois cartes ou plus qui se suivent. Chaque suite différente compte, d\'où les doubles suites.', example: [c(9, 'S'), c(10, 'H'), c(11, 'C')] },
  { id: 'main-couleur4', cat: 'main', name: 'Couleur de 4', pts: '4', text: 'Les quatre cartes de ta main sont de la même couleur. Ne compte pas dans le crib.', example: [c(2, 'H'), c(6, 'H'), c(9, 'H'), c(12, 'H')] },
  { id: 'main-couleur5', cat: 'main', name: 'Couleur de 5', pts: '5', text: 'Ta main et la carte de départ sont toutes de la même couleur. Seule couleur valable au crib.', example: [c(1, 'S'), c(4, 'S'), c(7, 'S'), c(10, 'S'), c(13, 'S')] },
  { id: 'main-nobs', cat: 'main', name: 'Valet de la couleur', pts: '1', text: 'Tu as en main le valet de la même couleur que la carte de départ.', example: [c(11, 'C'), c(4, 'C')] },
  { id: 'fin-victoire', cat: 'fin', name: 'Victoire', pts: '121 ou 61', text: 'Le premier camp à atteindre l\'objectif gagne, même au milieu d\'une manche.', example: [] },
  { id: 'fin-skunk', cat: 'fin', name: 'Skunk', pts: 'Partie double', text: 'Tu gagnes alors que l\'adversaire n\'a pas passé 91 (31 en partie courte).', example: [] },
  { id: 'fin-double', cat: 'fin', name: 'Double skunk', pts: 'Partie triple', text: 'Tu gagnes en 121 alors que l\'adversaire n\'a pas passé 61.', example: [] },
];

const LABELS = { Quinze: 'quinze', 'Trente-et-un': '31', Paire: 'paire', Brelan: 'brelan', 'Carré': 'carre', Suite: 'suite', Go: 'go', 'Dernière carte': 'derniere', 'Valet retourné': 'valet-retourne', 'Valet (nobs)': 'nobs' };

// Identifiant de l'élément pour un point marqué au jeu, en main ou au crib.
function elementId(kind, item) {
  if (item.label === 'Couleur') return item.pts === 5 ? 'main-couleur5' : 'main-couleur4';
  const slug = LABELS[item.label];
  if (!slug) return null;
  return (kind === 'peg' ? 'jeu-' : 'main-') + slug;
}

// Statut d'un élément selon le nombre de fois où le joueur l'a marqué.
function statusOf(count) {
  if (!count) return 'jamais';
  if (count < 5) return 'decouvert';
  if (count < 25) return 'habitue';
  return 'maitrise';
}

module.exports = { ELEMENTS, elementId, statusOf };
