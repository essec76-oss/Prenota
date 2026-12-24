// ============================================================
// admin-richieste.js — Pannello richieste di contatto (admin/direttivo)
// ============================================================

import { state } from './state.js';
import { GIORNI_RICHIESTE_CHIUSE } from './config.js';
import { dateKey, showToast, escapeHtml, ico, copiaTesto } from './utils.js';
import { apriFinestra, conferma, sorveglia } from './finestre.js';
import { contaRichieste, segnalaModuloChiuso, conAdmin } from './auth.js';
import { loadRichieste, aggiornaRichiesta } from './api.js';

const STATI = { nuova: 'Nuova', lavorata: 'Lavorata', respinta: 'Respinta' };
const SPORT = { tennis: 'Tennis', padel: 'Padel', both: 'Tennis e padel' };
const etichetta = r => '<span class="stato ' + (STATI[r.stato] ? r.stato : 'lavorata') + '">' + (STATI[r.stato] || STATI.lavorata) + '</span>';
const quando = r => r.created_at ? new Date(r.created_at).toLocaleString('it-IT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';

// Giorno in cui una richiesta chiusa sparirà da sola
const giornoPulizia = r => {
  if (r.stato === 'nuova' || !r.gestita_il) return '';
  const g = new Date(r.gestita_il);
  g.setDate(g.getDate() + GIORNI_RICHIESTE_CHIUSE);
  return g > new Date() ? g.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }) : 'a breve';
};

export async function openRichiestePanel() {
  apriFinestra(`
    <h2>Richieste di contatto</h2>
    <p class="meta">Apri una richiesta, chiama la persona e poi segnala come lavorata. Quelle chiuse si cancellano da sole dopo ${GIORNI_RICHIESTE_CHIUSE} giorni.</p>
    <div id="richieste-avviso"></div>
    <div class="barra-strumenti">
      <select id="richieste-filtro" aria-label="Quali richieste mostrare">
        <option value="nuova">Da lavorare</option>
        <option value="lavorata">Già lavorate</option>
        <option value="respinta">Respinte</option>
        <option value="">Tutte</option>
      </select>
      <button class="clean-btn" id="richieste-stampa">${ico('stampa')}Stampa</button>
      <button class="clean-btn" id="richieste-csv">${ico('csv')}CSV</button>
    </div>
    <div id="richieste-list-container"></div>
  `, { classe: 'pagina', larga: 820 });

  const filtro = document.getElementById('richieste-filtro');
  filtro.value = state.filtroStatoRichieste;
  filtro.addEventListener('change', function () {
    state.filtroStatoRichieste = this.value;
    caricaRichieste();
  });
  document.getElementById('richieste-stampa').addEventListener('click', stampaRichieste);
  document.getElementById('richieste-csv').addEventListener('click', esportaCSVRichieste);
  await caricaRichieste();
}

// Troppe richieste in un giorno: il modulo pubblico si chiude da solo. Qui si vede e si può riaprire
function mostraModuloChiuso(fino) {
  segnalaModuloChiuso(fino);
  const avviso = document.getElementById('richieste-avviso');
  avviso.innerHTML = '';
  if (!fino) return;
  const d = new Date(fino);
  const quandoRiapre = d.toLocaleDateString('it-IT', { weekday: 'long' }) + ' alle ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  avviso.innerHTML = '<div class="nota attenzione" style="align-items:center"><span style="flex:1">Modulo chiuso: troppe richieste in un giorno. Riapre da solo ' + quandoRiapre + '.</span><button class="clean-btn" id="richieste-riapri">Riapri</button></div>';
  document.getElementById('richieste-riapri').addEventListener('click', async () => {
    if (await conferma({ titolo: 'Riaprire il modulo?', testo: 'Chiunque potrà di nuovo inviare richieste.', si: 'Riapri' })) azioneRichiesta(null, 'riapri');
  });
}

async function caricaRichieste() {
  const container = document.getElementById('richieste-list-container');
  if (!container) return;
  const messaggio = t => { container.innerHTML = '<div class="user-list-empty">' + escapeHtml(t) + '</div>'; };
  messaggio('Carico le richieste…');

  if (!state.loggedUser || !state.loggedUser.accessToken) { messaggio('Sessione scaduta. Esci e rientra con il PIN.'); return; }
  try {
    const filtro = state.filtroStatoRichieste;
    const { ok, data } = await loadRichieste(filtro, state.loggedUser.accessToken);
    if (!ok || !data.success) throw new Error(data.error || 'Non riesco a caricare le richieste. Riprova.');
    state.richiesteCache = data.richieste || [];
    if (filtro === 'nuova') contaRichieste(state.richiesteCache.length);
    mostraModuloChiuso(data.chiuso_fino);

    if (!state.richiesteCache.length) { messaggio(filtro === 'nuova' ? 'Nessuna richiesta da lavorare.' : 'Nessuna richiesta qui.'); return; }

    container.innerHTML = '<div class="lista-piena">' + state.richiesteCache.map(r => `
      <button class="persona" data-apri="${escapeHtml(r.id)}">
        <span class="riga-testo"><b>${escapeHtml(r.nome + ' ' + r.cognome)}</b><small>${escapeHtml((SPORT[r.sport] || SPORT.both) + ', ' + quando(r))}</small>${r.messaggio ? '<small>' + escapeHtml(r.messaggio) + '</small>' : ''}</span>
        ${etichetta(r)}
      </button>`).join('') + '</div>';
    container.querySelectorAll('[data-apri]').forEach(riga => riga.addEventListener('click', () => apriDettaglioRichiesta(riga.dataset.apri)));
  } catch (e) {
    messaggio(e instanceof TypeError ? 'Connessione assente. Riprova.' : e.message);
  }
}

function apriDettaglioRichiesta(id) {
  const r = state.richiesteCache.find(x => String(x.id) === String(id));
  if (!r) return;
  const telPulito = String(r.telefono || '').replace(/[^\d+]/g, '');

  const box = document.createElement('div');
  box.id = 'richiesta-dettaglio';
  box.innerHTML = `
    <div class="rd-top">
      <button class="tondo" id="rd-indietro" aria-label="Indietro">${ico('sinistra')}</button>
      <div class="rd-top-title">Richiesta</div>
    </div>
    <div class="rd-body">
      ${etichetta(r)}
      <h2 class="rd-name">${escapeHtml(r.nome + ' ' + r.cognome)}</h2>
      <p class="rd-meta">${escapeHtml(SPORT[r.sport] || SPORT.both)}, ricevuta il ${escapeHtml(quando(r))}</p>
      ${r.messaggio ? '<div class="rd-messaggio">' + escapeHtml(r.messaggio) + '</div>' : ''}
      <div class="gruppo">
        ${telPulito ? `<a class="riga" href="tel:${escapeHtml(telPulito)}" style="color:inherit;text-decoration:none;">${ico('telefono')}<span class="riga-testo"><b>Chiama</b><small>${escapeHtml(r.telefono)}</small></span></a>
        <button class="riga" id="rd-contatta">${ico('copia')}<span class="riga-testo"><b>Copia il numero</b></span></button>` : '<div class="riga">Nessun numero di telefono</div>'}
      </div>
      ${state.loggedUser.is_admin && r.stato !== 'respinta' ? `<div class="gruppo">
        <button class="riga" id="rd-tessera">${ico('nuovo')}<span class="riga-testo"><b>Crea la tessera</b><small>Con i dati già compilati. Se è già tesserato propone il rinnovo</small></span></button>
      </div>` : ''}
      ${r.note_direttivo ? '<p class="nota">' + escapeHtml(r.note_direttivo) + '</p>' : ''}
      ${giornoPulizia(r) ? '<p class="nota">Cancellazione automatica: ' + giornoPulizia(r) + '</p>' : ''}
    </div>
    ${r.stato === 'nuova' ? `<div class="rd-actions">
      <button class="btn-cancel btn-pericolo" id="rd-respingi">Respingi</button>
      <button class="btn-confirm" id="rd-lavorata">Segna come lavorata</button>
    </div>` : `<div class="rd-actions">
      <button class="btn-cancel btn-pericolo" id="rd-elimina">Elimina</button>
    </div>`}`;
  document.body.appendChild(box);
  sorveglia();
  const chiudi = () => { box.remove(); sorveglia(); };
  document.getElementById('rd-indietro').addEventListener('click', chiudi);

  const al = (idBtn, fn) => { const b = document.getElementById(idBtn); if (b) b.addEventListener('click', () => fn(b)); };
  al('rd-contatta', async () => showToast(await copiaTesto(telPulito) ? 'Numero copiato' : 'Copia non riuscita'));
  al('rd-tessera', () => { chiudi(); conAdmin(() => tesseraDallaRichiesta(r)); });
  const segna = (azione, titolo, si, pericolo, avviso = '') => async b => {
    if (!await conferma({ titolo, testo: r.nome + ' ' + r.cognome + avviso, si, pericolo })) return;
    b.disabled = true;
    // Se il salvataggio non riesce la scheda resta aperta: chiudendola sembrerebbe tutto a posto
    if (await azioneRichiesta(id, azione)) chiudi(); else b.disabled = false;
  };
  al('rd-respingi', segna('respinta', 'Respingere la richiesta?', 'Respingi', true));
  al('rd-lavorata', segna('lavorata', 'Segnarla come lavorata?', 'Sì, lavorata', false));
  al('rd-elimina', segna('elimina', 'Eliminare la richiesta?', 'Elimina', true, '\nNome, telefono e messaggio spariscono per sempre.'));
}

// Creata o rinnovata la tessera, la richiesta passa tra le lavorate con una nota
async function tesseraDallaRichiesta(r) {
  let fatto = null;
  try {
    fatto = await (await import('./admin-users.js')).tesseraDa(r);
  } catch (e) {
    showToast(e instanceof TypeError ? 'Connessione assente. Riprova.' : e.message);
  }
  await openRichiestePanel();
  if (fatto) azioneRichiesta(r.id, 'lavorata', [r.note_direttivo, fatto + ' (' + new Date().toLocaleDateString('it-IT') + ')'].filter(Boolean).join('. '));
}

// Risponde true solo se la richiesta è stata salvata
async function azioneRichiesta(id, azione, nota) {
  if (!state.loggedUser || !state.loggedUser.accessToken) {
    showToast('Sessione scaduta. Esci e rientra con il PIN.');
    return false;
  }
  try {
    const { ok, data } = await aggiornaRichiesta(id, azione, state.loggedUser.accessToken, nota);
    if (!ok || !data.success) throw new Error(data.error || 'Errore');
    showToast({ elimina: 'Richiesta eliminata', riapri: 'Modulo riaperto' }[azione] || 'Richiesta aggiornata');
    await caricaRichieste();
    return true;
  } catch (e) {
    showToast(e instanceof TypeError ? 'Connessione assente. Riprova.' : e.message);
    return false;
  }
}

function stampaRichieste() {
  if (!state.richiesteCache.length) { showToast('Nessuna richiesta da stampare.'); return; }
  const area = document.getElementById('print-are-richieste');
  const dataOra = new Date().toLocaleString('it-IT');
  let html = '<h1>Richieste di contatto — Tennis Club Nulvi</h1>';
  html += '<div class="meta-stampa">Stampato il ' + dataOra + ' — Totale: ' + state.richiesteCache.length + '</div>';
  state.richiesteCache.forEach((r, i) => {
    const data = r.created_at ? new Date(r.created_at).toLocaleDateString('it-IT') : '';
    const sportLbl = r.sport === 'tennis' ? 'Tennis' : r.sport === 'padel' ? 'Padel' : 'Tennis + Padel';
    html += `<div class="rich-item">
      <strong>${i + 1}. ${escapeHtml(r.nome + ' ' + r.cognome)} — ${escapeHtml(r.telefono)}</strong>
      <div class="dett">📅 ${data} · Sport: ${sportLbl}</div>
      ${r.messaggio ? '<div class="dett">💬 ' + escapeHtml(r.messaggio) + '</div>' : ''}
      ${r.note_direttivo ? '<div class="dett">📝 Nota: ' + escapeHtml(r.note_direttivo) + '</div>' : ''}
    </div>`;
  });
  area.innerHTML = html;
  // Si svuota solo a stampa finita: sul telefono l'anteprima si apre con un attimo di ritardo
  window.addEventListener('afterprint', function () { area.innerHTML = ''; }, { once: true });
  window.print();
}

function esportaCSVRichieste() {
  if (!state.richiesteCache.length) { showToast('Nessuna richiesta da esportare.'); return; }
  const header = ['Data', 'Nome', 'Cognome', 'Telefono', 'Sport', 'Messaggio', 'Stato', 'Nota', 'Gestita da', 'Gestita il'];
  const rows = state.richiesteCache.map(r => [
    r.created_at ? new Date(r.created_at).toLocaleString('it-IT') : '',
    r.nome, r.cognome, r.telefono,
    r.sport || '',
    (r.messaggio || '').replace(/[\r\n]+/g, ' '),
    r.stato || '',
    (r.note_direttivo || '').replace(/[\r\n]+/g, ' '),
    r.gestita_da || '',
    r.gestita_il ? new Date(r.gestita_il).toLocaleString('it-IT') : ''
  ]);
  const csv = [header, ...rows].map(row =>
    row.map(cell => '"' + String(cell).replace(/"/g, '""') + '"').join(',')
  ).join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'richieste_' + dateKey(new Date()) + '.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('File CSV scaricato');
}
