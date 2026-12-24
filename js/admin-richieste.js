// ============================================================
// admin-richieste.js — Pannello richieste di contatto (admin/direttivo)
// ============================================================

import { state } from './state.js';
import { GIORNI_RICHIESTE_CHIUSE } from './config.js';
import { dateKey, showToast, escapeHtml, ico, copiaTesto, numeroWhatsApp } from './utils.js';
import { apriFinestra, conferma, sorveglia } from './finestre.js';
import { contaRichieste, segnalaModuloChiuso } from './auth.js';
import { loadRichieste, aggiornaRichiesta } from './api.js';

const STATI = { nuova: 'Nuova', lavorata: 'Lavorata', respinta: 'Respinta' };
const SPORT = { tennis: 'Tennis', padel: 'Padel', both: 'Tennis e padel' };
let direttivo = []; // a chi si può affidare una richiesta, lo dice il server insieme all'elenco

// Chi se ne occupa: conta solo finché la richiesta è da lavorare
const nomeDi = p => ((p.nome || '') + ' ' + (p.cognome || '')).replace(/\s+/g, ' ').trim();
const presa = r => r.stato === 'nuova' && !!r.assegnata;
const mia = r => presa(r) && r.assegnata.id === state.loggedUser.id;

const etichetta = r => presa(r) ? '<span class="stato ' + (mia(r) ? 'mia">Tua' : 'presa">Presa') + '</span>'
  : '<span class="stato ' + (STATI[r.stato] ? r.stato : 'lavorata') + '">' + (STATI[r.stato] || STATI.lavorata) + '</span>';
const quando = r => r.created_at ? new Date(r.created_at).toLocaleString('it-IT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';

// Giorno in cui una richiesta chiusa sparirà da sola
const giornoPulizia = r => {
  if (r.stato === 'nuova' || !r.gestita_il) return '';
  const g = new Date(r.gestita_il);
  g.setDate(g.getDate() + GIORNI_RICHIESTE_CHIUSE);
  return g > new Date() ? g.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }) : 'a breve';
};

// Le note, una per riga: le scrive così api/richieste.js. Le più vecchie sono senza nome e data.
// mia: chi l'ha scritta può toglierla, tranne quelle che scrive il server sulla tessera
const noteDi = r => (r.note_direttivo || '').split('\n').filter(Boolean).map(riga => {
  const [, giorno, ora, chi, testo] = riga.match(/^(\d\d\/\d\d)\/\d{4}, (\d\d:\d\d) (.+?): (.*)$/) || [];
  return chi ? { riga, testo, chi, quando: giorno + ' alle ' + ora, mia: chi === nomeDi(state.loggedUser) && !/^Tessera (creata|rinnovata)/.test(testo) } : { riga, testo: riga };
});
const ultimaNota = r => {
  const n = noteDi(r).pop();
  return n ? '<small>Nota' + (n.chi ? ' di ' + escapeHtml(n.chi.split(' ')[0]) : '') + ': ' + escapeHtml(n.testo) + '</small>' : '';
};

// Un nome scritto tutto maiuscolo o tutto minuscolo torna con la sola iniziale grande
const nomePulito = n => n === n.toUpperCase() || n === n.toLowerCase() ? n.toLowerCase().replace(/(^|[\s'’-])\p{L}/gu, c => c.toUpperCase()) : n;

// Messaggio già scritto per WhatsApp: si può cambiare prima di inviarlo. A richiesta chiusa resta solo il saluto
const saluto = r => 'Ciao ' + nomePulito(r.nome.trim()) + ', sono ' + nomePulito(state.loggedUser.nome.trim()) + ' del Tennis Club Nulvi.'
  + (r.stato === 'nuova' ? ' Abbiamo ricevuto la tua richiesta: quando possiamo sentirci?' : '');

const chiusaDa = r => r.stato === 'nuova' || !(r.gestita_da || '').trim() ? ''
  : (r.stato === 'respinta' ? 'Respinta da ' : 'Lavorata da ') + r.gestita_da.trim()
    + (r.gestita_il ? ', ' + new Date(r.gestita_il).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }) : '');

export async function openRichiestePanel() {
  apriFinestra(`
    <h2>Richieste di contatto</h2>
    <p class="meta">Apri una richiesta e tocca «La prendo io», così gli altri lo sanno. Quando hai finito segnala come lavorata: dopo ${GIORNI_RICHIESTE_CHIUSE} giorni si cancella da sola.</p>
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
    if (await conferma({ titolo: 'Riaprire il modulo?', testo: 'Chiunque potrà di nuovo inviare richieste.', si: 'Riapri' })) azioneRichiesta(null, 'riapri', null, 'Modulo riaperto');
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
    direttivo = data.direttivo || [];
    if (filtro === 'nuova') contaRichieste(state.richiesteCache.length);
    mostraModuloChiuso(data.chiuso_fino);

    if (!state.richiesteCache.length) { messaggio(filtro === 'nuova' ? 'Nessuna richiesta da lavorare.' : 'Nessuna richiesta qui.'); return; }

    container.innerHTML = '<div class="lista-piena">' + state.richiesteCache.map(r => `
      <button class="persona" data-apri="${escapeHtml(r.id)}">
        <span class="riga-testo"><b>${escapeHtml(r.nome + ' ' + r.cognome)}</b><small>${escapeHtml((SPORT[r.sport] || SPORT.both) + ', ' + quando(r))}</small>${r.messaggio ? '<small>' + escapeHtml(r.messaggio) + '</small>' : ''}${ultimaNota(r)}${presa(r) ? '<small class="chi">' + (mia(r) ? 'Te ne occupi tu' : 'Se ne occupa ' + escapeHtml(nomeDi(r.assegnata))) + '</small>' : ''}</span>
        ${etichetta(r)}
      </button>`).join('') + '</div>';
    container.querySelectorAll('[data-apri]').forEach(riga => riga.addEventListener('click', () => apriDettaglioRichiesta(riga.dataset.apri)));
  } catch (e) {
    messaggio(problema(e));
  }
}

function apriDettaglioRichiesta(id, ferma) {
  const r = state.richiesteCache.find(x => String(x.id) === String(id));
  if (!r) return;
  const telPulito = String(r.telefono || '').replace(/[^\d+]/g, '');
  const wa = numeroWhatsApp(r.telefono);
  const altri = direttivo.filter(p => p.id !== state.loggedUser.id && !(presa(r) && p.id === r.assegnata.id));
  const note = noteDi(r);

  const box = document.createElement('div');
  box.id = 'richiesta-dettaglio';
  if (ferma) box.style.animation = 'none'; // riaperta sul posto dopo un cambio
  box.innerHTML = `
    <div class="rd-top">
      <button class="tondo" id="rd-indietro" aria-label="Indietro">${ico('sinistra')}</button>
      <div class="rd-top-title">Richiesta</div>
    </div>
    <div class="rd-body">
      ${etichetta(r)}
      <h2 class="rd-name">${escapeHtml(r.nome + ' ' + r.cognome)}</h2>
      <p class="rd-meta">${escapeHtml(SPORT[r.sport] || SPORT.both)}, ricevuta il ${escapeHtml(quando(r))}<br>${escapeHtml(r.telefono || 'Nessun numero di telefono')}</p>
      ${r.messaggio ? '<div class="rd-messaggio">' + escapeHtml(r.messaggio) + '</div>' : ''}
      ${r.stato === 'nuova' ? `<div class="gruppo">
        <div class="riga">${ico('profilo')}<span class="riga-testo"><b>Se ne occupa</b><small>${!presa(r) ? 'Ancora nessuno' : mia(r) ? 'Tu' : escapeHtml(nomeDi(r.assegnata))}</small></span><button class="pillola" id="rd-prendi">${mia(r) ? 'Lascia' : 'La prendo io'}</button></div>
        ${altri.length ? `<label class="riga" for="rd-affida">${ico('tesserati')}<span class="riga-testo"><b>Affidala a un altro</b></span><select id="rd-affida"><option value="">Scegli</option>${altri.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(nomeDi(p))}</option>`).join('')}</select></label>` : ''}
      </div>` : ''}
      ${telPulito ? `<div class="gruppo contatti">
        <a class="riga" id="rd-chiama" href="tel:${escapeHtml(telPulito)}" style="color:inherit;text-decoration:none;">${ico('telefono')}<b>Chiama</b></a>
        ${wa ? `<a class="riga" id="rd-whatsapp" href="https://wa.me/${wa}?text=${encodeURIComponent(saluto(r))}" target="_blank" rel="noopener" style="color:inherit;text-decoration:none;">${ico('scrivi')}<b>WhatsApp</b></a>` : ''}
        <button class="riga" id="rd-contatta" aria-label="Copia il numero">${ico('copia')}<b>Copia</b></button>
      </div>` : ''}
      <div class="gruppo">
        ${note.map((n, i) => `<div class="riga"><span class="riga-testo nota-scritta">${escapeHtml(n.testo)}${n.chi ? '<small>' + escapeHtml(n.chi) + ', ' + n.quando + '</small>' : ''}</span>${n.mia ? `<button class="tondo" data-togli="${i}" aria-label="Togli la nota">${ico('x')}</button>` : ''}</div>`).join('')}
        <div class="riga">${ico('modifica')}<textarea id="rd-nota" rows="1" maxlength="300" placeholder="Nota per il direttivo" aria-label="Nota per il direttivo"></textarea><button class="pillola" id="rd-aggiungi">Aggiungi</button></div>
      </div>
      ${chiusaDa(r) ? '<p class="nota">' + escapeHtml(chiusaDa(r)) + '</p>' : ''}
      ${giornoPulizia(r) ? '<p class="nota">Cancellazione automatica: ' + giornoPulizia(r) + '</p>' : ''}
    </div>
    <div class="rd-actions">
      ${r.stato !== 'respinta' ? `<button class="${r.stato === 'nuova' ? 'btn-confirm' : 'btn-cancel'}" id="rd-tessera">Crea la tessera</button>` : ''}
      ${r.stato === 'nuova' ? `<button class="btn-cancel btn-pericolo" id="rd-respingi">Respingi</button>
      <button class="btn-confirm" id="rd-lavorata">Segna come lavorata</button>` : '<button class="btn-cancel btn-pericolo" id="rd-elimina">Elimina</button>'}
    </div>`;
  document.body.appendChild(box);
  sorveglia();
  const chiudi = () => { box.remove(); sorveglia(); };
  document.getElementById('rd-indietro').addEventListener('click', chiudi);

  const al = (idBtn, fn) => { const b = document.getElementById(idBtn); if (b) b.addEventListener('click', () => fn(b)); };
  al('rd-contatta', async () => showToast(await copiaTesto(telPulito) ? 'Numero copiato' : 'Copia non riuscita'));

  // Dopo un cambio la scheda si riapre sul posto con i dati appena riletti dal server: resta dov'era,
  // con la nota che si stava scrivendo
  const campo = document.getElementById('rd-nota');
  const riapri = () => {
    if (!box.isConnected) return;
    const su = box.querySelector('.rd-body').scrollTop, bozza = campo.value;
    chiudi();
    apriDettaglioRichiesta(id, true);
    const nuova = document.getElementById('richiesta-dettaglio');
    if (!nuova) return;
    nuova.querySelector('.rd-body').scrollTop = su;
    document.getElementById('rd-nota').value = bozza;
  };
  const passa = async (campo, a, detto) => {
    campo.disabled = true;
    const data = await azioneRichiesta(id, 'assegna', { a, da: presa(r) ? r.assegnata.id : null }, detto);
    if (!data) await caricaRichieste(); // forse intanto l'ha presa un altro
    riapri();
    return data;
  };
  al('rd-prendi', b => mia(r) ? passa(b, null, 'La richiesta è di nuovo libera') : passa(b, state.loggedUser.id, 'Te ne occupi tu'));
  const affida = document.getElementById('rd-affida');
  if (affida) affida.addEventListener('change', async () => {
    if (!affida.value) return;
    const nome = nomeDi(altri.find(p => String(p.id) === affida.value));
    const data = await passa(affida, Number(affida.value), 'Affidata a ' + nome);
    if (data && data.avvisato === false) conferma({ titolo: 'Affidata a ' + nome, testo: 'Non ha gli avvisi accesi sul telefono: diglielo tu.', si: 'Ho capito', no: '' });
  });

  al('rd-aggiungi', async b => {
    const testo = campo.value.trim();
    if (!testo) return campo.focus();
    b.disabled = true;
    if (!await azioneRichiesta(id, 'nota', { testo }, 'Nota aggiunta')) { b.disabled = false; return; }
    campo.value = '';
    riapri();
  });
  // Una nota scritta e non ancora aggiunta non si perde quando si chiude la richiesta
  const salvaBozza = async () => {
    const testo = campo.value.trim();
    if (testo) { await manda(id, 'nota', { testo }); campo.value = ''; }
  };
  box.querySelectorAll('[data-togli]').forEach(b => b.addEventListener('click', async () => {
    const n = note[b.dataset.togli];
    if (!await conferma({ titolo: 'Togliere la nota?', testo: n.testo, si: 'Togli', pericolo: true })) return;
    if (await azioneRichiesta(id, 'nota', { togli: n.riga }, 'Nota tolta')) riapri();
  }));

  // Chi è già tesserato si rinnova, per non farne un doppione; gli altri si creano con i dati della richiesta.
  // In tutti e due i casi il server segna la richiesta come lavorata, con una nota
  al('rd-tessera', async b => {
    b.disabled = true;
    const chiama = (azione, altro) => manda(id, azione, altro);
    try {
      await salvaBozza();
      const { gia } = await chiama('tesserato');
      const tessere = await import('./admin-users.js');
      if (!box.isConnected) return; // intanto è tornato all'elenco
      if (!gia) { chiudi(); await tessere.tesseraDa(r, chiama); return openRichiestePanel(); }
      if (await tessere.rinnovoDa(gia, chiama)) { await caricaRichieste(); riapri(); }
    } catch (e) { showToast(problema(e)); }
    b.disabled = false;
  });
  const segna = (azione, titolo, si, pericolo, avviso = '') => async b => {
    if (!await conferma({ titolo, testo: r.nome + ' ' + r.cognome + avviso, si, pericolo })) return;
    b.disabled = true;
    // Se il salvataggio non riesce la scheda resta aperta: chiudendola sembrerebbe tutto a posto
    try { if (azione !== 'elimina') await salvaBozza(); } catch (e) { showToast(problema(e)); b.disabled = false; return; }
    if (await azioneRichiesta(id, azione, null, azione === 'elimina' ? 'Richiesta eliminata' : 'Richiesta aggiornata')) chiudi(); else b.disabled = false;
  };
  al('rd-respingi', segna('respinta', 'Respingere la richiesta?', 'Respingi', true));
  al('rd-lavorata', segna('lavorata', 'Segnarla come lavorata?', 'Sì, lavorata', false));
  al('rd-elimina', segna('elimina', 'Eliminare la richiesta?', 'Elimina', true, '\nNome, telefono e messaggio spariscono per sempre.'));
}

const problema = e => e instanceof TypeError ? 'Connessione assente. Riprova.' : e.message;

// Risponde con quello che dice il server; se non riesce lancia un errore da mostrare così com'è
async function manda(id, azione, altro) {
  if (!state.loggedUser || !state.loggedUser.accessToken) throw new Error('Sessione scaduta. Esci e rientra con il PIN.');
  const { ok, data } = await aggiornaRichiesta(id, azione, state.loggedUser.accessToken, altro);
  if (!ok || !data.success) throw new Error(data.error || 'Non ci sono riuscito. Riprova.');
  return data;
}

// Manda, dice com'è andata e ricarica l'elenco. Risponde null se non è stato salvato
async function azioneRichiesta(id, azione, altro, detto) {
  try {
    const data = await manda(id, azione, altro);
    showToast(detto);
    await caricaRichieste();
    return data;
  } catch (e) {
    showToast(problema(e));
    return null;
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
      ${r.note_direttivo ? '<div class="dett">📝 ' + escapeHtml(r.note_direttivo).replace(/\n/g, '<br>📝 ') + '</div>' : ''}
      ${presa(r) ? '<div class="dett">👤 Se ne occupa ' + escapeHtml(nomeDi(r.assegnata)) + '</div>' : ''}
    </div>`;
  });
  area.innerHTML = html;
  // Si svuota solo a stampa finita: sul telefono l'anteprima si apre con un attimo di ritardo
  window.addEventListener('afterprint', function () { area.innerHTML = ''; }, { once: true });
  window.print();
}

function esportaCSVRichieste() {
  if (!state.richiesteCache.length) { showToast('Nessuna richiesta da esportare.'); return; }
  const header = ['Data', 'Nome', 'Cognome', 'Telefono', 'Sport', 'Messaggio', 'Stato', 'Nota', 'Se ne occupa', 'Gestita da', 'Gestita il'];
  const rows = state.richiesteCache.map(r => [
    r.created_at ? new Date(r.created_at).toLocaleString('it-IT') : '',
    r.nome, r.cognome, r.telefono,
    r.sport || '',
    (r.messaggio || '').replace(/[\r\n]+/g, ' '),
    r.stato || '',
    (r.note_direttivo || '').replace(/[\r\n]+/g, ' | '),
    presa(r) ? nomeDi(r.assegnata) : '',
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
