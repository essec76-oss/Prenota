// ============================================================
// config.js — Costanti globali
// ============================================================

export const SUPABASE_URL = 'https://smwtbonxhvhrnyukrluw.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_hEooIlJGPblzlaUbdO_ssA_wKEz6I-B';
export const SUPABASE_TABLE = 'Tennis';
export const CLEANUP_DAYS = 7;
// Dopo quanti giorni le richieste chiuse si cancellano da sole (lo fa api/tieni-attivo.js)
export const GIORNI_RICHIESTE_CHIUSE = 30;
// Link da condividere (lo stesso del codice QR in qrcode.svg)
export const LINK_APP = 'https://prenota-kappa.vercel.app/';
export const PAST_SLOT_MARGIN_MINUTES = 10;

export const FIELDS = {
  tennis: {
    key: 'tennis',
    label: 'Tennis',
    slotMinutes: 90,
    start: 6.5,
    end: 23,
    minNames: 1,
    maxNames: 4
  },
  padel: {
    key: 'padel',
    label: 'Padel',
    slotMinutes: 90,
    start: 6.5,
    end: 23,
    minNames: 4,
    maxNames: 4
  }
};

export const DOW = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
export const MONTHS = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno',
  'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
