// ============================================================
// pagamenti.js — Pagamento della tessera: da pagare o pagato, a chi, e la nota nella scheda
// ============================================================
// Lo vedono solo admin e direttivo. Le regole sono in lib/pagamenti.js

import { state } from './state.js';
import { escapeHtml, fmtData, ico } from './utils.js';
import { conferma } from './finestre.js';

// A chi si può pagare: admin e direttivo, lo dice il server insieme agli elenchi
let incassano = [];
export function aChiSiPaga(persone) { incassano = persone || []; }

const sceltaIncasso = () => `<div class="name-field"><label for="f-incassa">Ha pagato a</label>
      <select id="f-incassa">${incassano.map(p => `<option value="${escapeHtml(String(p.id))}"${String(p.id) === String(state.loggedUser.id) ? ' selected' : ''}>${
        escapeHtml((p.nome || '') + ' ' + (p.cognome || ''))}</option>`).join('')}</select></div>`;

export const campoPagamento = () => `
    <div class="pagamento" role="group" aria-label="Pagamento">
      <b>Pagamento</b>
      <div class="scelta"><button type="button" data-pagato="">Da pagare</button><button type="button" data-pagato="si">Pagato</button></div>
      ${sceltaIncasso()}
      <p aria-live="polite"></p>
    </div>`;

// daPagare e pagato: cosa succede scegliendo l'uno o l'altro. Risponde con la funzione che legge la scelta,
// anche a finestra chiusa: l'id di chi ha preso i soldi, null se è da pagare
export function collegaPagamento(dove, daPagare, pagato) {
  const campo = dove && dove.querySelector('.pagamento');
  if (!campo) return () => null;
  const chi = campo.querySelector('.name-field');
  const scegli = si => {
    campo.querySelectorAll('[data-pagato]').forEach(b => {
      const questo = !!b.dataset.pagato === si;
      b.classList.toggle('active', questo);
      b.setAttribute('aria-pressed', questo);
    });
    chi.hidden = !si;
    campo.querySelector('p').textContent = si ? pagato : daPagare;
  };
  campo.querySelectorAll('[data-pagato]').forEach(b => b.addEventListener('click', () => scegli(!!b.dataset.pagato)));
  scegli(false); // «Da pagare» è già scelto: l'accesso non si apre mai per una dimenticanza
  return () => chi.hidden ? null : chi.querySelector('select').value;
}

// Risponde con l'id di chi ha preso i soldi, null se si rinuncia
export async function chiediIncasso(titolo, testo) {
  const risposta = conferma({ titolo, testo, extra: sceltaIncasso(), si: 'Segna pagato' });
  const chi = document.querySelector('.domanda #f-incassa');
  return await risposta ? (chi ? chi.value : String(state.loggedUser.id)) : null;
}

// La nota nella scheda del tesserato: quando e a chi ha pagato
export function notaPagamenti({ daPagare, pagati, scadenza }) {
  const riga = (icona, titolo, testo) => `<div class="riga">${ico(icona)}<span class="riga-testo"><b>${titolo}</b><small>${testo}</small></span></div>`;
  const cosa = p => (p.nuova ? 'Tessera' : 'Rinnovo') + (p.scadenza ? ' fino al ' + fmtData(p.scadenza) : '');
  // Chi aveva già la tessera ha pagato, ma non ha una riga nei pagamenti: la sua scadenza è quella di prima del primo rinnovo
  const diPrima = !pagati.concat(daPagare || []).some(p => p.nuova);
  const vecchia = { nuova: true, scadenza: pagati.length ? pagati[pagati.length - 1].prima_scadenza : scadenza };
  return '<div class="lista-piena nota-pagamenti">' + (daPagare ? riga('orologio', 'Da pagare', cosa(daPagare)) : '')
    + pagati.map(p => riga('ok', 'Pagato il ' + fmtData(p.pagato_il) + ' a ' + escapeHtml(p.pagato_a),
      cosa(p) + (p.segnato_da !== p.pagato_a ? ', segnato da ' + escapeHtml(p.segnato_da) : ''))).join('')
    + (diPrima ? riga('ok', 'Pagato', cosa(vecchia) + ', di quando data e nome non si segnavano') : '') + '</div>';
}
