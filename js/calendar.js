// ============================================================
// calendar.js — Striscia dei giorni (telefono), mese intero, quante prenotazioni ha ogni giorno
// ============================================================

import { DOW, MONTHS } from './config.js';
import { state } from './state.js';
import { dateKey, pad } from './utils.js';
import { loadMonthDates } from './api.js';
import { vaiA } from './viste.js';

const ultimoGiorno = () => new Date(state.maxMonth.getFullYear(), state.maxMonth.getMonth() + 1, 0);
const meseAnno = d => MONTHS[d.getMonth()] + ' ' + d.getFullYear();
const comeData = key => new Date(key + 'T00:00:00');

export function renderDow() {
  document.getElementById('cal-dow').innerHTML =
    DOW.map(d => `<div class="cal-dow">${d}</div>`).join('');
}

export function renderMonthNav() {
  const viewMonth = state.viewMonth;
  const baseMonth = state.baseMonth;
  const maxMonth = state.maxMonth;

  document.getElementById('month-label').textContent = document.getElementById('month-label-pc').textContent = meseAnno(viewMonth);

  document.getElementById('prev-month').disabled =
    (viewMonth.getFullYear() === baseMonth.getFullYear() && viewMonth.getMonth() === baseMonth.getMonth());

  document.getElementById('next-month').disabled =
    (viewMonth.getFullYear() === maxMonth.getFullYear() && viewMonth.getMonth() === maxMonth.getMonth());
}

export function renderCalendar() {
  const grid = document.getElementById('cal-grid');
  grid.innerHTML = '';

  const viewMonth = state.viewMonth;
  const today = state.today;
  const selectedDate = state.selectedDate;

  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const firstDay = new Date(year, month, 1);
  let startOffset = firstDay.getDay() - 1;
  if (startOffset < 0) startOffset = 6;
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  for (let i = 0; i < startOffset; i++) {
    const cell = document.createElement('div');
    cell.className = 'cal-day empty';
    grid.appendChild(cell);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const thisDate = new Date(year, month, d);
    const key = dateKey(thisDate);
    const isPast = thisDate < today;

    const cell = document.createElement('button');
    cell.className = 'cal-day' + (isPast ? ' past' : '') + (key === dateKey(today) ? ' oggi' : '') + (key === selectedDate ? ' selected' : '');
    cell.textContent = d;
    cell.disabled = isPast;
    cell.dataset.date = key;
    cell.dataset.nome = thisDate.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });

    if (!isPast) cell.addEventListener('click', () => scegliGiorno(key));
    grid.appendChild(cell);
  }

  renderMonthNav();
  renderStriscia();
  mostraConteggi();
}

// ---------- STRISCIA DEI GIORNI: da oggi alla fine del mese prossimo ----------
function renderStriscia() {
  const striscia = document.getElementById('striscia');
  if (!striscia.children.length) {
    const fine = ultimoGiorno();
    for (let g = new Date(state.today); g <= fine; g.setDate(g.getDate() + 1)) {
      const b = document.createElement('button');
      const key = dateKey(g);
      b.className = 'giorno';
      b.dataset.date = key;
      b.dataset.nome = g.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
      b.innerHTML = (key === dateKey(state.today) ? 'Oggi' : DOW[(g.getDay() + 6) % 7]) + '<b>' + g.getDate() + '</b>';
      b.addEventListener('click', () => scegliGiorno(key));
      striscia.appendChild(b);
    }
    // Il nome del mese segue i giorni che si vedono scorrendo
    striscia.addEventListener('scroll', () => {
      const largo = striscia.children[1].offsetLeft - striscia.children[0].offsetLeft;
      const primo = striscia.children[Math.min(striscia.children.length - 1, Math.round(striscia.scrollLeft / largo) + 1)];
      document.getElementById('month-label').textContent = meseAnno(comeData(primo.dataset.date));
    }, { passive: true });
  }
  striscia.querySelectorAll('.giorno').forEach(b => {
    const scelto = b.dataset.date === state.selectedDate;
    b.classList.toggle('selected', scelto);
    if (scelto) b.setAttribute('aria-current', 'date'); else b.removeAttribute('aria-current');
  });
  document.getElementById('torna-oggi').hidden = !state.selectedDate || state.selectedDate === dateKey(state.today);
}

// Tiene in vista il giorno scelto, con quello prima ancora visibile
function centraStriscia(liscio) {
  const striscia = document.getElementById('striscia');
  const b = striscia.querySelector('.selected');
  if (!b) return;
  const primo = b.previousElementSibling || b;
  striscia.scrollTo({ left: primo.offsetLeft - striscia.firstElementChild.offsetLeft, behavior: liscio ? 'smooth' : 'auto' });
}

export function scegliGiorno(key, liscio = true) {
  const verso = state.selectedDate && key !== state.selectedDate ? (key > state.selectedDate ? 'da-destra' : 'da-sinistra') : '';
  state.selectedDate = key;
  const d = comeData(key);
  state.viewMonth = new Date(d.getFullYear(), d.getMonth(), 1);
  const dalMese = document.getElementById('calendario').classList.contains('aperto');
  if (dalMese) apriMese(false);
  renderCalendar();
  centraStriscia(liscio && !dalMese);
  if (state.vista !== 'prenota') { vaiA('prenota'); return; } // da PC il calendario è sempre visibile
  // import dinamico per evitare cicli
  import('./slots.js').then(m => m.renderSlots(verso));
}

// Sul telefono il nome del mese apre e chiude il mese intero
export function apriMese(aperto) {
  document.getElementById('calendario').classList.toggle('aperto', aperto);
  document.getElementById('apri-mese').setAttribute('aria-expanded', aperto);
  if (aperto) {
    renderCalendar();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

// ---------- GIORNO PRIMA E DOPO: frecce sul PC, dito sugli orari sul telefono ----------
function giornoSpostato(delta) {
  const [y, m, d] = state.selectedDate.split('-').map(Number);
  const giorno = new Date(y, m - 1, d + delta);
  return (giorno < state.today || giorno > ultimoGiorno()) ? null : giorno;
}

export function renderDayNav() {
  document.getElementById('prev-day').disabled = !giornoSpostato(-1);
  document.getElementById('next-day').disabled = !giornoSpostato(1);
}

export function spostaGiorno(delta) {
  const giorno = giornoSpostato(delta);
  if (giorno) scegliGiorno(dateKey(giorno));
}

// Quante prenotazioni ha il giorno: un numero nell'angolo, come gli avvisi delle app. Giallo se c'è un torneo.
// Come nell'elenco degli orari, quelle già finite non contano
let conteggi = new Map();

export async function updateBookingDots() {
  const campo = state.currentField;
  const { fineOrario } = await import('./slots.js');
  const oggi = dateKey(state.today), adesso = new Date().toTimeString().slice(0, 5);
  const finita = p => p.date < oggi || (p.date === oggi && fineOrario(campo, p.time) <= adesso);
  const mesi = await Promise.all([state.baseMonth, state.maxMonth].map(m => loadMonthDates(campo, m.getFullYear(), m.getMonth(), pad, finita)));
  if (campo !== state.currentField) return;
  conteggi = new Map(mesi.flatMap(m => [...m]));
  mostraConteggi();
}

function mostraConteggi() {
  document.querySelectorAll('.cal-day[data-date],.giorno').forEach(cella => {
    const info = conteggi.get(cella.dataset.date) || { count: 0, torneo: false };
    let quante = cella.querySelector('.quante');
    if (!quante) {
      quante = document.createElement('span');
      cella.appendChild(quante);
    }
    quante.className = 'quante' + (info.torneo ? ' torneo' : '');
    quante.textContent = info.count;
    quante.hidden = !info.count;
    cella.setAttribute('aria-label', cella.dataset.nome + (info.count ? ', ' + info.count + (info.count === 1 ? ' prenotazione' : ' prenotazioni') : ''));
  });
}

export function goPrevMonth() {
  const viewMonth = state.viewMonth;
  const baseMonth = state.baseMonth;
  if (viewMonth.getFullYear() === baseMonth.getFullYear() && viewMonth.getMonth() === baseMonth.getMonth()) return;
  state.viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1);
  renderCalendar();
}

export function goNextMonth() {
  const viewMonth = state.viewMonth;
  const maxMonth = state.maxMonth;
  if (viewMonth.getFullYear() === maxMonth.getFullYear() && viewMonth.getMonth() === maxMonth.getMonth()) return;
  state.viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1);
  renderCalendar();
}

// Dito in orizzontale: sul mese cambia mese, sugli orari cambia giorno
function scorriConIlDito(el, avanti, indietro) {
  let x = 0, y = 0;
  el.addEventListener('touchstart', e => { x = e.changedTouches[0].clientX; y = e.changedTouches[0].clientY; }, { passive: true });
  el.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y;
    // dai bordi dello schermo parte il gesto Indietro del telefono: non è nostro
    if (x < 24 || x > window.innerWidth - 24 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
    if (dx < 0) avanti(); else indietro();
  }, { passive: true });
}

export function setupCalendarSwipe() {
  scorriConIlDito(document.getElementById('cal-grid'), goNextMonth, goPrevMonth);
  scorriConIlDito(document.getElementById('vista-prenota'), () => spostaGiorno(1), () => spostaGiorno(-1));
}
