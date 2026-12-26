// ============================================================
// finestre.js — Finestre che salgono dal basso, domande di conferma,
// chiusura con trascinamento, tasto Indietro del telefono ed Esc
// ============================================================

import { escapeHtml, ico } from './utils.js';

const radice = () => document.getElementById('modal-root');
let quandoSiChiude = null; // cosa rimettere a posto alla chiusura
let tornaFuoco = null;     // elemento da cui si è partiti

export function suChiusura(fn) { quandoSiChiude = fn; }

function sistema() {
  const fn = quandoSiChiude;
  quandoSiChiude = null;
  if (fn) fn();
}

// contenuto: HTML della finestra (il titolo è il primo h2). La «X» in alto la aggiunge da sola,
// tranne nelle finestre obbligatorie. annulla: cosa fare se si chiude senza confermare.
export function apriFinestra(contenuto, { classe = '', larga = 0, obbligatoria = false, annulla = closeModal } = {}) {
  const root = radice();
  sistema();
  if (!root.querySelector('.overlay')) tornaFuoco = document.activeElement;
  root.innerHTML = '<div class="overlay" id="overlay"><div class="modal ' + classe + '" role="dialog" aria-modal="true" tabindex="-1"'
    + (larga ? ' style="max-width:' + larga + 'px"' : '') + '>' + contenuto
    + (obbligatoria ? '' : '<button type="button" class="tondo chiudi-x" aria-label="Chiudi">' + ico('x') + '</button>') + '</div></div>';
  const overlay = root.firstElementChild;
  const foglio = overlay.firstElementChild;
  const titolo = foglio.querySelector('h2');
  if (titolo) { titolo.id = titolo.id || 'finestra-titolo'; foglio.setAttribute('aria-labelledby', titolo.id); }
  overlay.addEventListener('click', e => { if (e.target === overlay) richiediChiusura(); });
  if (!obbligatoria) foglio.querySelector('.chiudi-x').addEventListener('click', () => annulla());
  foglio.focus({ preventScroll: true });
  trascina(foglio);
  sorveglia();
  return foglio;
}

// La finestra esce scivolando via, ma #modal-root è libera da subito: se ne può aprire un'altra
export function closeModal() {
  const finestra = radice().querySelector('.overlay');
  sistema();
  if (finestra) {
    finestra.className = 'overlay-uscita';
    finestra.removeAttribute('id');
    finestra.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
    const foglio = finestra.firstElementChild;
    document.body.appendChild(finestra);
    foglio.style.animation = 'none';
    foglio.style.transition = 'transform .22s ease-in';
    foglio.getBoundingClientRect();
    if (window.innerWidth < 700) foglio.style.transform = 'translateY(100%)';
    setTimeout(() => finestra.remove(), 230);
  }
  radice().innerHTML = '';
  if (finestra && tornaFuoco && tornaFuoco.isConnected) tornaFuoco.focus({ preventScroll: true });
  sorveglia();
}

// Indietro, Esc, tocco fuori e trascinamento fanno la stessa cosa della «X»
export function richiediChiusura() {
  const dettaglio = document.getElementById('rd-indietro');
  if (dettaglio) { dettaglio.click(); return; }
  const x = radice().querySelector('.chiudi-x');
  if (x) x.click();
}

// ---------- TASTO INDIETRO DEL TELEFONO ----------
let guardia = null;
export function sorveglia() {
  const aperta = !!(radice().querySelector('.overlay') || document.getElementById('richiesta-dettaglio'));
  document.querySelectorAll('.testata,main,.barra').forEach(e => { e.inert = aperta; });
  if (!('CloseWatcher' in window)) return;
  if (aperta && !guardia) {
    guardia = new CloseWatcher();
    guardia.onclose = () => { guardia = null; richiediChiusura(); sorveglia(); };
  } else if (!aperta && guardia) {
    guardia.destroy();
    guardia = null;
  }
}

// ---------- TRASCINA IN BASSO PER CHIUDERE ----------
function trascina(foglio) {
  if (foglio.classList.contains('pagina')) return;
  let da = null, dy = 0;
  foglio.addEventListener('touchstart', e => {
    da = null;
    if (window.innerWidth >= 700 || e.touches.length > 1 || e.target.closest('input,textarea,select')) return;
    // solo se quello che si tocca è già scorso fino in cima, altrimenti si sta scorrendo l'elenco
    for (let n = e.target; n && n !== foglio.parentElement; n = n.parentElement) if (n.scrollTop > 0) return;
    da = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp };
    dy = 0;
  }, { passive: true });
  foglio.addEventListener('touchmove', e => {
    if (!da) return;
    const giu = e.touches[0].clientY - da.y;
    if (dy === 0 && (giu <= 0 || Math.abs(e.touches[0].clientX - da.x) > giu)) { da = null; return; }
    dy = Math.max(1, giu);
    if (e.cancelable) e.preventDefault();
    foglio.style.animation = 'none';
    foglio.style.transition = 'none';
    foglio.style.transform = 'translateY(' + dy + 'px)';
  }, { passive: false });
  const fine = e => {
    if (!da || !dy) { da = null; return; }
    const veloce = dy / Math.max(1, e.timeStamp - da.t) > 0.6;
    da = null;
    if (dy > 120 || (veloce && dy > 30)) richiediChiusura();
    if (radice().contains(foglio)) {
      foglio.style.transition = 'transform .25s cubic-bezier(.2,.9,.25,1)';
      foglio.style.transform = '';
    }
  };
  foglio.addEventListener('touchend', fine);
  foglio.addEventListener('touchcancel', fine);
}

// ---------- DOMANDE ----------
// Al posto di quelle del browser, che mostrano l'indirizzo del sito
export function conferma({ titolo, testo = '', extra = '', si = 'Conferma', no = 'Annulla', pericolo = false }) {
  return new Promise(esito => {
    const d = document.createElement('dialog');
    // Telefoni vecchi, senza <dialog>: si torna alla domanda del browser
    if (!d.showModal) { esito(window.confirm(titolo + (testo ? '\n\n' + testo : ''))); return; }
    d.className = 'domanda';
    // Se c'è qualcosa da compilare si parte dal titolo: altrimenti il telefono aprirebbe da solo il primo campo
    d.innerHTML = '<h2' + (extra ? ' tabindex="-1" autofocus' : '') + '>' + escapeHtml(titolo) + '</h2>'
      + (testo ? '<p>' + escapeHtml(testo).replace(/\n/g, '<br>') + '</p>' : '') + extra
      + '<div class="modal-actions">'
      + (no ? '<button type="button" class="btn-cancel" value="no">' + escapeHtml(no) + '</button>' : '')
      + '<button type="button" class="btn-confirm' + (pericolo ? ' btn-pericolo' : '') + '" value="si">' + escapeHtml(si) + '</button></div>';
    d.querySelectorAll('button[value]').forEach(b => b.addEventListener('click', () => d.close(b.value)));
    d.addEventListener('click', e => { if (e.target === d && no) d.close('no'); });
    d.addEventListener('close', () => { d.remove(); esito(d.returnValue === 'si'); });
    document.body.appendChild(d);
    d.showModal();
  });
}
