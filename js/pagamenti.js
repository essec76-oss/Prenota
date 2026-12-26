// ============================================================
// pagamenti.js — Pagamento della tessera: da pagare, pagato (e a chi) o in prova, e la nota nella scheda
// ============================================================
// Lo vedono solo admin e direttivo. Le regole sono in lib/pagamenti.js e lib/prove.js

import { state } from './state.js';
import { escapeHtml, fmtData, ico } from './utils.js';
import { conferma } from './finestre.js';

// A chi si può pagare: admin e direttivo, lo dice il server insieme agli elenchi
let incassano = [];
export function aChiSiPaga(persone) { incassano = persone || []; }

const sceltaIncasso = () => `<div class="name-field"><label for="f-incassa">Ha pagato a</label>
      <select id="f-incassa">${incassano.map(p => `<option value="${escapeHtml(String(p.id))}"${String(p.id) === String(state.loggedUser.id) ? ' selected' : ''}>${
        escapeHtml((p.nome || '') + ' ' + (p.cognome || ''))}</option>`).join('')}</select></div>`;

// La prova si dà solo con una tessera nuova
export const campoPagamento = nuova => `
    <div class="pagamento" role="group" aria-label="Pagamento">
      <b>Pagamento</b>
      <div class="scelta"><button type="button" data-pagato="">Da pagare</button><button type="button" data-pagato="si">Pagato</button>${
        nuova ? '<button type="button" data-pagato="prova">Prova</button>' : ''}</div>
      ${sceltaIncasso()}
      <p aria-live="polite"></p>
    </div>`;

// testi: cosa succede scegliendo «Da pagare», «Pagato» o «Prova». quando: riceve ogni nuova scelta.
// Risponde con la funzione che legge la scelta, anche a finestra chiusa: l'id di chi ha preso i soldi, null se è da pagare, 'prova'
export function collegaPagamento(dove, testi, quando = () => {}) {
  const campo = dove && dove.querySelector('.pagamento');
  if (!campo) return () => null;
  const chi = campo.querySelector('.name-field');
  let scelta;
  const scegli = quale => {
    scelta = quale;
    campo.querySelectorAll('[data-pagato]').forEach(b => {
      b.classList.toggle('active', b.dataset.pagato === scelta);
      b.setAttribute('aria-pressed', b.dataset.pagato === scelta);
    });
    chi.hidden = scelta !== 'si';
    campo.querySelector('p').textContent = { '': testi.daPagare, si: testi.pagato, prova: testi.prova }[scelta];
    quando(scelta);
  };
  campo.querySelectorAll('[data-pagato]').forEach(b => b.addEventListener('click', () => scegli(b.dataset.pagato)));
  scegli(''); // «Da pagare» è già scelto: l'accesso non si apre mai per una dimenticanza
  return () => scelta === 'si' ? chi.querySelector('select').value : scelta || null;
}

// Risponde con l'id di chi ha preso i soldi, null se si rinuncia
export async function chiediIncasso(titolo, testo) {
  const risposta = conferma({ titolo, testo, extra: sceltaIncasso(), si: 'Segna pagato' });
  const chi = document.querySelector('.domanda #f-incassa');
  return await risposta ? (chi ? chi.value : String(state.loggedUser.id)) : null;
}

// La nota nella scheda del tesserato: quando e a chi ha pagato, e la prova se l'ha fatta.
// altriGiorni: chi può ancora allungarla, quando chi guarda non può
export function notaPagamenti({ daPagare, pagati, scadenza, prova }, altriGiorni = '') {
  const riga = (icona, titolo, testo) => `<div class="riga">${ico(icona)}<span class="riga-testo"><b>${titolo}</b><small>${testo}</small></span></div>`;
  const tutti = (daPagare ? [daPagare] : []).concat(pagati); // dal più recente
  // Dopo la prova il primo pagamento è della tessera, non di un rinnovo
  const cosa = p => (p.nuova || (prova && p === tutti[tutti.length - 1]) ? 'Tessera' : 'Rinnovo') + (p.scadenza ? ' fino al ' + fmtData(p.scadenza) : '');
  // Fino a quando valeva prima di pagare la prima volta
  const allora = pagati.length ? pagati[pagati.length - 1].prima_scadenza : scadenza;
  // Chi aveva già la tessera ha pagato, ma non ha una riga nei pagamenti
  const diPrima = !prova && !tutti.some(p => p.nuova);
  const vecchia = { nuova: true, scadenza: allora };
  return '<div class="lista-piena nota-pagamenti">' + (daPagare ? riga('orologio', 'Da pagare', cosa(daPagare)) : '')
    + pagati.map(p => riga('ok', 'Pagato il ' + fmtData(p.pagato_il) + ' a ' + escapeHtml(p.pagato_a),
      cosa(p) + (p.segnato_da !== p.pagato_a ? ', segnato da ' + escapeHtml(p.segnato_da) : ''))).join('')
    + (diPrima ? riga('ok', 'Pagato', cosa(vecchia) + ', di quando data e nome non si segnavano') : '')
    + (prova ? riga('prenota', 'Prova dal ' + fmtData(prova.data_il) + (allora ? ' al ' + fmtData(allora) : ''), 'Data da ' + escapeHtml(prova.data_da)
      + (prova.allungata_il ? ', allungata il ' + fmtData(prova.allungata_il) + ' da ' + escapeHtml(prova.allungata_da) : '') + '.' + altriGiorni) : '') + '</div>';
}
