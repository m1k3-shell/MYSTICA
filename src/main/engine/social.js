'use strict';
// Formati consigliati (2026) per foto profilo e copertine dei principali social.
// Dove la piattaforma mostra l'immagine piccola si esporta a risoluzione più alta
// (stesso rapporto) per non perdere nitidezza sugli schermi ad alta densità.

const LIST = [
  ['instagram', 'Instagram', [['profile', 1080, 1080], ['post', 1080, 1080], ['portrait', 1080, 1350], ['story', 1080, 1920]]],
  ['facebook', 'Facebook', [['profile', 720, 720], ['cover', 1702, 630], ['post', 1200, 630]]],
  ['x', 'X', [['profile', 400, 400], ['cover', 1500, 500], ['post', 1600, 900]]],
  ['linkedin', 'LinkedIn', [['profile', 400, 400], ['cover', 1584, 396], ['company', 1128, 191]]],
  ['youtube', 'YouTube', [['profile', 800, 800], ['cover', 2560, 1440], ['thumbnail', 1280, 720]]],
  ['tiktok', 'TikTok', [['profile', 720, 720], ['story', 1080, 1920]]],
  ['whatsapp', 'WhatsApp', [['profile', 640, 640]]],
  ['twitch', 'Twitch', [['profile', 512, 512], ['cover', 1200, 480]]],
  ['pinterest', 'Pinterest', [['profile', 600, 600], ['pin', 1000, 1500]]],
  ['discord', 'Discord', [['profile', 512, 512], ['cover', 960, 540]]],
];

const PRESETS = {};
const GROUPS = LIST.map(([id, name, items]) => ({
  id, name,
  items: items.map(([kind, w, h]) => {
    const pid = `${id}-${kind}`;
    PRESETS[pid] = { w, h, kind, network: name };
    return { id: pid, kind, w, h };
  }),
}));

module.exports = { PRESETS, GROUPS };
