// ============================================================
// Avvisi sul telefono ad admin e direttivo (Web Push)
// ============================================================
// Chi li accende in Gestione finisce in notifiche_dispositivi, una riga
// per ogni telefono o computer. La chiave che firma gli avvisi si crea da
// sola la prima volta e resta in notifiche_chiavi: le due tabelle le legge
// solo il server.
// ============================================================

const webpush = require('web-push');

const SUPABASE_URL = 'https://smwtbonxhvhrnyukrluw.supabase.co';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function db(percorso, opzioni = {}) {
  const r = await fetch(SUPABASE_URL + '/rest/v1/' + percorso, {
    ...opzioni,
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: 'Bearer ' + SERVICE_ROLE_KEY,
      'Content-Type': 'application/json',
      ...opzioni.headers
    }
  });
  if (!r.ok) throw new Error(percorso.split('?')[0] + ': risposta ' + r.status);
  const testo = await r.text();
  return testo ? JSON.parse(testo) : null;
}

async function chiavi() {
  const leggi = () => db('notifiche_chiavi?select=pubblica,privata');
  let [c] = await leggi();
  if (!c) {
    const nuove = webpush.generateVAPIDKeys();
    // Se due chiamate la creano insieme vale la prima: per questo poi si rilegge
    await db('notifiche_chiavi?on_conflict=id', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({ id: 1, pubblica: nuove.publicKey, privata: nuove.privateKey })
    });
    [c] = await leggi();
  }
  return c;
}

const togliDispositivo = endpoint =>
  db('notifiche_dispositivi?endpoint=eq.' + encodeURIComponent(endpoint), { method: 'DELETE' });

// messaggio: { titolo, testo, tag }. Risponde true se il servizio del telefono l'ha accettato
async function inviaA(dispositivo, messaggio) {
  const c = await chiavi();
  try {
    await webpush.sendNotification(
      { endpoint: dispositivo.endpoint, keys: { p256dh: dispositivo.p256dh, auth: dispositivo.auth } },
      JSON.stringify(messaggio),
      {
        vapidDetails: { subject: 'https://prenota-kappa.vercel.app', publicKey: c.pubblica, privateKey: c.privata },
        TTL: 24 * 3600, // telefono spento: l'avviso aspetta un giorno
        urgency: 'high',
        timeout: 8000
      }
    );
    return true;
  } catch (e) {
    // 404 e 410: permesso tolto o app disinstallata, quel dispositivo non serve più
    if (e.statusCode === 404 || e.statusCode === 410) await togliDispositivo(dispositivo.endpoint);
    else console.error('Avviso non arrivato —', e.statusCode || e.message);
    return false;
  }
}

// A tutti gli admin e al direttivo che li hanno accesi. Chi ha perso il ruolo non li riceve più
async function avvisaTutti(messaggio) {
  const dispositivi = await db('notifiche_dispositivi?select=endpoint,p256dh,auth,Tesserati(is_admin,is_direttivo,attivo)');
  await Promise.all(dispositivi
    .filter(({ Tesserati: t }) => t && t.attivo !== false && (t.is_admin || t.is_direttivo))
    .map(d => inviaA(d, messaggio)));
}

module.exports = { db, chiavi, inviaA, avvisaTutti, togliDispositivo };
