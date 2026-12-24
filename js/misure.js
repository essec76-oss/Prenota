// ============================================================
// misure.js — Disegno dei campi con le misure regolamentari
// ============================================================

import { apriFinestra } from './finestre.js';

// Misure in metri. quote: [da, a, etichetta] lungo il campo, a partire dal fondo di sinistra
const CAMPI = {
  tennis: {
    lungo: 23.77, largo: 10.97, quote: [[0, 5.485, '5,49'], [5.485, 11.885, '6,40'], [11.885, 18.285, '6,40'], [18.285, 23.77, '5,49']],
    righe: [['Lunghezza', '23,77 m'], ['Larghezza in doppio', '10,97 m'], ['Larghezza in singolo', '8,23 m'], ['Rete al centro', '0,91 m'], ['Rete ai paletti', '1,07 m']]
  },
  padel: {
    lungo: 20, largo: 10, quote: [[0, 3.05, '3,05'], [3.05, 10, '6,95'], [10, 16.95, '6,95'], [16.95, 20, '3,05']],
    righe: [['Lunghezza', '20 m'], ['Larghezza', '10 m'], ['Dalla rete alla linea di battuta', '6,95 m'], ['Rete al centro', '0,88 m'], ['Rete ai lati', '0,92 m']]
  }
};

export function apriMisure(campo) {
  const c = CAMPI[campo];
  const s = 318 / c.lungo, x0 = 16, y0 = 18, sotto = y0 + c.largo * s + 24;
  const quote = c.quote.map(([a, b, t]) => {
    const xa = x0 + a * s, xb = x0 + b * s;
    return `<path d="M${xa + 1.5} ${sotto - 5}v10M${xb - 1.5} ${sotto - 5}v10M${xa + 1.5} ${sotto}H${xb - 1.5}"/><text x="${(xa + xb) / 2}" y="${sotto + 19}">${t}</text>`;
  }).join('');
  apriFinestra(`
    <h2>Campo da ${campo}</h2>
    <p class="meta">Le misure regolamentari, in metri.</p>
    <svg class="disegno-misure" viewBox="0 0 350 ${Math.round(sotto + 30)}" role="img" aria-label="Il campo da ${campo} visto dall'alto">
      <g transform="translate(${x0} ${y0}) scale(${s})"><use href="#campo-${campo}"/></g>
      <g class="quote">${quote}</g>
    </svg>
    <dl class="tabella-misure">${c.righe.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
  `, { classe: 'del-' + campo, larga: 480 });
}
