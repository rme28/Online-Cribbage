'use strict';
// Configuration lue dans l'environnement, avec des valeurs par défaut sûres.
const path = require('path');

const ROOT = path.join(__dirname, '..');

module.exports = {
  ROOT,
  PUBLIC_DIR: path.join(ROOT, 'public'),
  PORT: Number(process.env.PORT || 8080),
  DATA_DIR: path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data')),
  ROOT_PASSWORD: process.env.ROOT_PASSWORD || '',
  TIME_SCALE: Number(process.env.TIME_SCALE || 1),
  SESSION_DAYS: 180,
};
