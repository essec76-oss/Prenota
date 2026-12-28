// ============================================================
// foglio-prenota.js — Prenotazione: i giocatori si mettono in campo
// ============================================================

import { FIELDS } from './config.js';
import { state } from './state.js';
import { dateKey, escapeHtml, showToast, ico, iniziali, giornoVicino, fmtTime } from './utils.js';
import { apriFinestra, closeModal } from './finestre.js';
import { loadAllPlayers, loadAlLimite, createBooking } from './api.js';
import { canBookField, tesseraVale } from './ui.js';
import { renderSlots } from './slots.js';
import { updateBookingDots } from './calendar.js';

const norm = s => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Posti in campo (percentuali), nell'ordine in cui si salvano i nomi: tu, chi gioca con te, i due avversari
const POSTI = {
  singolo: { 0: [23, 50], 2: [77, 50] },
  doppio: { 0: [21, 27], 1: [21, 73], 2: [79, 27], 3: [79, 73] }
};
const VUOTO = { 1: 'Con te', 2: 'Contro', 3: 'Contro' };
const MODI = { '': 'Partita', torneo: 'Torneo', allenamento: 'Allenamento' };

// Chi non è entrato mette prima il PIN, poi si riparte da qui
export function prenota(slot, timeId) {
  if (!state.loggedUser) {
    import('./auth.js').then(m => m.apriAccesso(() => prenota(slot, timeId)));
    return;
  }
  if (!canBookField(state.currentField)) {
    showToast('La tua tessera non comprende il ' + FIELDS[state.currentField].label.toLowerCase() + '.');
    return;
  }
  if (!tesseraVale(state.selectedDate)) {
    showToast('Quel giorno la tua tessera sarà scaduta: prima devi rinnovarla.');
    return;
  }
  apriFoglio(slot, timeId);
}

function apriFoglio(slot, timeId) {
  const campo = state.currentField;
  const io = state.loggedUser.nome + ' ' + state.loggedUser.cognome;
  const quando = giornoVicino(state.selectedDate) + ', dalle ' + timeId + ' alle ' + fmtTime(slot.end);
  const posti = [io, null, null, null];
  let formato = campo === 'padel' ? 'doppio' : 'singolo';
  let scelto = null;      // posto toccato per primo; altrimenti si riempie il primo libero
  let modalita = '';
  let soci = null;
  let alLimite = null;    // chi non si può scegliere perché ha già 4 attività in programma

  // Regola (il server la ricontrolla): in allenamento si va da soli, nel tennis tutti e nel padel solo il direttivo.
  // I tornei li prenota solo il direttivo
  const direttivo = state.loggedUser.is_direttivo;
  const modi = Object.keys(MODI).filter(m => !m || direttivo || (m === 'allenamento' && campo === 'tennis'));
  const speciali = modi.length > 1 ? '<div class="scelta" id="mode-selector">' + modi.map(m =>
    `<button type="button"${m ? '' : ' class="active"'} data-mode="${m}">${MODI[m]}</button>`).join('') + '</div>' : '';
  // Anche gli ospiti (chi non è tesserato, pure senza nome) li mette in campo solo il direttivo
  const ospite = direttivo ? `<form class="giocatore ospite" id="ospite">
      <span class="faccia">${ico('nuovo')}</span>
      <input id="nome-ospite" placeholder="Ospite (nome facoltativo)" aria-label="Nome dell'ospite, facoltativo" maxlength="30" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done">
      <button class="tondo" aria-label="Aggiungi l'ospite">${ico('piu')}</button>
    </form>` : '';

  const foglio = apriFinestra(`
    <h2>Prenota ${FIELDS[campo].label.toLowerCase()}</h2>
    <p class="meta">${quando}</p>
    <div class="foglio-campo">
    ${speciali}
    ${campo === 'tennis' ? `<div class="scelta" id="formato">
      <button type="button" class="active" data-formato="singolo">Singolo</button>
      <button type="button" data-formato="doppio">Doppio</button>
    </div>` : ''}
    <div class="campo-gioco" id="campo-gioco">
      <svg class="righe" viewBox="0 0 ${campo === 'tennis' ? '23.77 10.97' : '20 10'}" preserveAspectRatio="none" aria-hidden="true"><use href="#campo-${campo}"/></svg>
      ${[0, 1, 2, 3].map(i => `<button type="button" class="posto" data-posto="${i}"><i></i><span></span></button>`).join('')}
    </div>
    </div>
    <div class="foglio-elenco">
    <div class="cerca" id="cerca" hidden>${ico('cerca')}<input id="cerca-giocatore" type="search" placeholder="Cerca un tesserato" aria-label="Cerca un tesserato" autocomplete="off" enterkeyhint="done"></div>
    <div class="giocatori" id="giocatori">${ospite}<div id="soci"><div class="user-list-empty">Carico i giocatori…</div></div></div>
    </div>
    <div class="form-error" id="form-error" role="alert"></div>
    <div class="modal-actions"><button class="btn-confirm" id="btn-confirm"></button></div>
  `, { classe: 'foglio-prenota' });
  const $ = sel => foglio.querySelector(sel);

  const inCampo = () => Object.keys(POSTI[formato]).map(Number);
  const nomi = () => modalita === 'allenamento' ? [io] : inCampo().map(i => posti[i]).filter(Boolean);
  const daRiempire = () => {
    const liberi = inCampo().filter(i => !posti[i]);
    return liberi.includes(scelto) ? scelto : liberi[0];
  };

  function disegna(arrivato) {
    const attivo = daRiempire();
    foglio.querySelectorAll('.posto').forEach(b => {
      const i = Number(b.dataset.posto);
      const dove = POSTI[formato][i];
      b.hidden = !dove || (modalita === 'allenamento' && i > 0);
      if (!dove) return;
      b.style.left = dove[0] + '%';
      b.style.top = dove[1] + '%';
      b.className = 'posto' + (posti[i] ? '' : ' vuoto') + (i === attivo && i > 0 ? ' attivo' : '') + (i === 0 ? ' fermo' : '') + (i === arrivato ? ' arriva' : '');
      b.firstElementChild.innerHTML = posti[i] ? escapeHtml(iniziali(posti[i])) : ico('piu');
      b.lastElementChild.textContent = i === 0 ? 'Tu' : posti[i] || VUOTO[i];
      b.setAttribute('aria-label', i === 0 ? io + ', tu' : posti[i] ? 'Togli ' + posti[i] : 'Aggiungi: ' + VUOTO[i].toLowerCase());
    });

    const solo = modalita === 'allenamento';
    $('#giocatori').hidden = solo;
    $('#cerca').hidden = solo || !soci || soci.length < 8;
    if ($('#formato')) $('#formato').hidden = solo;
    foglio.querySelectorAll('#ospite input,#ospite button').forEach(e => { e.disabled = attivo === undefined; });
    disegnaElenco();

    // In una partita i posti vanno riempiti tutti: 2 nel singolo, 4 nel doppio e nel padel
    const servono = solo ? 1 : modalita ? FIELDS[campo].minNames : inCampo().length;
    const mancano = servono - nomi().length;
    const btn = $('#btn-confirm');
    btn.disabled = mancano > 0;
    btn.textContent = mancano > 0 ? (mancano === 1 ? 'Scegli ancora un giocatore' : 'Scegli ' + (mancano === 3 ? '' : 'altri ') + mancano + ' giocatori')
      : nomi().length === 1 ? 'Prenota solo per me' : 'Conferma prenotazione';
  }

  function disegnaElenco() {
    if (!soci) return;
    const cerca = norm($('#cerca-giocatore').value);
    const pieno = daRiempire() === undefined;
    const visti = soci.filter(n => !cerca || norm(n).includes(cerca));
    $('#soci').innerHTML = visti.map(n => {
      const gioca = inCampo().some(i => posti[i] === n);
      const attivita = alLimite.get(n);
      return '<button type="button" class="giocatore' + (gioca ? ' scelto' : attivita ? ' al-limite' : '') + '" data-nome="' + escapeHtml(n) + '" aria-pressed="' + gioca + '"' + ((pieno || attivita) && !gioca ? ' disabled' : '') + '>'
        + '<span class="faccia">' + escapeHtml(iniziali(n)) + '</span><span>' + escapeHtml(n) + '</span>' + (attivita ? '<small>già ' + attivita + ' attività</small>' : ico(gioca ? 'ok' : 'piu')) + '</button>';
    }).join('') || '<div class="user-list-empty">Nessun tesserato ' + (cerca ? 'con questo nome.' : 'da scegliere.') + (direttivo ? ' Se è un ospite, scrivilo qui sopra.' : '') + '</div>';
  }

  // Tocco su un posto: vuoto lo sceglie, occupato lo libera
  foglio.querySelectorAll('.posto').forEach(b => b.addEventListener('click', () => {
    const i = Number(b.dataset.posto);
    posti[i] = null;
    scelto = i;
    disegna();
  }));

  // Tocco su un nome: entra nel posto libero, o esce se era già in campo
  $('#soci').addEventListener('click', e => {
    const b = e.target.closest('.giocatore');
    if (!b) return;
    const era = inCampo().find(i => posti[i] === b.dataset.nome);
    const dove = era !== undefined ? era : daRiempire();
    if (dove === undefined) return;
    posti[dove] = era !== undefined ? null : b.dataset.nome;
    scelto = null;
    if ($('#cerca-giocatore').value) $('#cerca-giocatore').value = '';
    disegna(era !== undefined ? undefined : dove);
  });
  $('#cerca-giocatore').addEventListener('input', disegnaElenco);

  // Un ospite entra nel posto libero come «Luca (ospite)», o solo «Ospite». Niente virgole: separano i giocatori
  if ($('#ospite')) $('#ospite').addEventListener('submit', e => {
    e.preventDefault();
    const dove = daRiempire();
    if (dove === undefined) return;
    const casella = $('#nome-ospite');
    const nome = casella.value.replace(/[^\p{L}\p{M}\p{N} .'’-]/gu, ' ').replace(/\s+/g, ' ').trim();
    posti[dove] = nome && norm(nome) !== 'ospite' ? nome + ' (ospite)' : 'Ospite';
    scelto = null;
    casella.value = $('#cerca-giocatore').value = $('#form-error').textContent = '';
    casella.blur();
    disegna(dove);
  });

  if ($('#formato')) $('#formato').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    formato = b.dataset.formato;
    if (formato === 'singolo') posti[1] = posti[3] = null;
    $('#formato').querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
    disegna();
  });
  if ($('#mode-selector')) $('#mode-selector').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    modalita = b.dataset.mode;
    $('#mode-selector').querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
    disegna();
  });

  $('#btn-confirm').addEventListener('click', async () => {
    const errorEl = $('#form-error');
    const btn = $('#btn-confirm');
    // In un torneo si conferma anche con posti liberi: un nome scritto e non aggiunto non deve andare perso
    const casella = $('#nome-ospite');
    if (casella && modalita !== 'allenamento' && !casella.disabled && casella.value.trim()) {
      errorEl.textContent = 'Per aggiungere «' + casella.value.trim() + '» tocca il + accanto al nome.';
      return;
    }
    errorEl.textContent = '';
    btn.disabled = true;
    btn.textContent = 'Salvo…';
    let esito;
    try {
      esito = await createBooking({ field: campo, date: state.selectedDate, time: timeId, names: nomi(), modalita: modalita || null }, state.loggedUser.accessToken);
    } catch (e) {
      esito = { ok: false, data: { error: 'Connessione assente: la prenotazione non è stata salvata. Riprova.' } };
    }
    const { ok, status, data } = esito;
    if (!ok || !data.success) {
      disegna();
      errorEl.textContent = (status === 401 && !data.error) ? 'Sessione scaduta. Esci e rientra con il PIN.' : (data.error || 'Non sono riuscito a salvare la prenotazione. Riprova.');
      // Orario preso da un altro: chiudendo si trovano gli orari aggiornati
      if (status === 409) { renderSlots(); updateBookingDots(); }
      return;
    }
    if (navigator.vibrate) navigator.vibrate([12, 70, 12]);
    mostraConfermata(quando, campo);
    renderSlots();
    updateBookingDots();
  });

  disegna();
  // Per l'anno dopo mancano quelli che devono ancora rinnovare: va detto, altrimenti sembrano spariti
  const giorno = state.selectedDate;
  const anno = giorno.slice(0, 4);
  if (anno > dateKey(state.today).slice(0, 4)) {
    $('#giocatori').insertAdjacentHTML('beforeend', '<div class="user-list-empty">Vedi solo chi ha già la tessera per il ' + anno + '.</div>');
  }
  const token = state.loggedUser.accessToken;
  Promise.all([loadAllPlayers(giorno, token), loadAlLimite(token)]).then(([{ tesserati, errore }, limite]) => {
    if (!foglio.isConnected) return;
    if (errore) {
      $('#giocatori').innerHTML = '';
      $('#form-error').textContent = 'Non riesco a caricare i giocatori. Esci e rientra con il PIN.';
      return;
    }
    const sport = campo === 'padel' ? 'is_padel_member' : 'is_tennis_member';
    soci = [...new Set(tesserati.filter(u => u[sport]).map(u => u.nome + ' ' + u.cognome))]
      .filter(n => norm(n) !== norm(io))
      .sort((a, b) => a.localeCompare(b, 'it'));
    alLimite = limite;
    disegna();
  });
}

function mostraConfermata(quando, campo) {
  apriFinestra(`
    <div class="fatto" aria-hidden="true"><svg><use href="#pallina"/></svg></div>
    <h2>Prenotazione confermata</h2>
    <p class="meta">${escapeHtml(quando)}. La ritrovi in Partite, dove puoi anche cancellarla. Il codice Key Box si vede da un'ora prima dell'inizio a mezz'ora dopo.</p>
    <div class="modal-actions"><button class="btn-confirm" id="btn-fatto">Fatto</button></div>
  `, { classe: 'del-' + campo });
  document.getElementById('btn-fatto').addEventListener('click', closeModal);
}
