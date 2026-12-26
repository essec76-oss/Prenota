// ============================================================
// Avvisi sul telefono ad admin e direttivo (Web Push)
// ============================================================
// Chi li accende in Gestione finisce in notifiche_dispositivi, una riga
// per ogni telefono o computer. La chiave che firma gli avvisi si crea da
// sola la prima volta e resta in notifiche_chiavi: le due tabelle le legge
// solo il server.
// ============================================================

const webpush = require('web-push');
const { waitUntil } = require('@vercel/functions');
const { db } = require('./db.js');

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

// Agli admin e al direttivo che li hanno accesi, oppure a una sola persona (il suo id) o ai soli admin ('admin').
// Chi ha perso il ruolo non li riceve più. Risponde a quanti dispositivi è arrivato
async function avvisa(messaggio, soloA) {
  const soloAdmin = soloA === 'admin';
  const dispositivi = await db('notifiche_dispositivi?select=endpoint,p256dh,auth,Tesserati(is_admin,is_direttivo,attivo)'
    + (soloA && !soloAdmin ? '&tesserato_id=eq.' + soloA : ''));
  const arrivati = await Promise.all(dispositivi
    .filter(({ Tesserati: t }) => t && t.attivo !== false && (t.is_admin || (t.is_direttivo && !soloAdmin)))
    .map(d => inviaA(d, messaggio)));
  return arrivati.filter(Boolean).length;
}

// Quello che ha fatto una persona del direttivo. Parte dopo la risposta: chi l'ha fatto non aspetta
function avvisaAdmin(titolo, testo) {
  waitUntil(avvisa({ tag: 'tessera-' + Date.now(), titolo, testo }, 'admin').catch(e => console.error('Avviso non partito —', e.message)));
}

module.exports = { chiavi, inviaA, avvisa, avvisaAdmin, togliDispositivo };
