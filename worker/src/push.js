// Avisos push (Firebase Cloud Messaging) entre tus dispositivos: cuando empiezas o paras de estudiar en uno,
// los demás móviles con Tasca reciben el aviso al momento —aunque la app esté cerrada— y bloquean o
// desbloquean las apps. Los móviles guardan su «token» en usuarios/{uid}/tasca_dispositivos.
import { SignJWT, importPKCS8 } from "jose";

let acceso = null; // { token, caduca }

/** Token de acceso de Google con la cuenta de servicio del proyecto */
async function tokenGoogle(env, fetchFn) {
  if (acceso && acceso.caduca > Date.now() + 60e3) return acceso.token;
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  const clave = await importPKCS8(sa.private_key, "RS256");
  const ahora = Math.floor(Date.now() / 1000);
  const jwt = await new SignJWT({ scope: "https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(sa.client_email).setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(ahora).setExpirationTime(ahora + 3600).sign(clave);
  const r = await fetchFn("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
  });
  if (!r.ok) throw new Error("token de Google " + r.status);
  const j = await r.json();
  acceso = { token: j.access_token, caduca: Date.now() + (j.expires_in || 3600) * 1000 };
  return acceso.token;
}

const texto = v => (v == null ? "" : String(v)).slice(0, 300);

/** POST /reloj { hasta, apps, origen, titulo } → aviso a todos tus otros dispositivos */
export async function reloj(req, body, env, uid, { json, fetchFn }) {
  if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ error: "sin cuenta de servicio" }, 500);
  const pid = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT).project_id;
  const tk = await tokenGoogle(env, fetchFn);
  const auth = { Authorization: "Bearer " + tk };
  const base = `https://firestore.googleapis.com/v1/projects/${pid}/databases/(default)/documents/usuarios/${uid}/tasca_dispositivos`;
  const r = await fetchFn(base + "?pageSize=50", { headers: auth });
  const docs = r.ok ? (await r.json()).documents || [] : [];
  const origen = texto(body.origen);
  const datos = {
    tipo: "reloj",
    hasta: String(Math.max(0, Number(body.hasta) || 0)),
    apps: (Array.isArray(body.apps) ? body.apps : []).map(texto).filter(a => /^[\w.]+$/.test(a)).slice(0, 200).join(","),
    ahora: String(Math.max(0, Number(body.ahora) || 0)),
    desde: String(Math.max(0, Number(body.desde) || 0)), // inicio del estudio con cronómetro (para contar hacia arriba)
    // tramos de bloqueo relativos a «ahora» del que lo manda (así no importa que los relojes no cuadren)
    tramos: (Array.isArray(body.tramos) ? body.tramos : []).slice(0, 30)
      .map(t => [Number(t?.[0]) - Number(body.ahora || 0), Number(t?.[1]) - Number(body.ahora || 0)])
      .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a).map(([a, b]) => `${Math.round(a)}_${Math.round(b)}`).join(","),
    origen, titulo: texto(body.titulo), enviado: String(Date.now()),
  };
  let enviados = 0;
  await Promise.all(docs.map(async d => {
    const f = d.fields || {};
    const token = f.token?.stringValue, disp = f.disp?.stringValue;
    if (!token || (origen && disp === origen)) return;
    const m = await fetchFn(`https://fcm.googleapis.com/v1/projects/${pid}/messages:send`, {
      method: "POST", headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ message: { token, data: datos, android: { priority: "high", ttl: "600s" } } }),
    });
    if (m.ok) enviados++;
    else if (m.status === 404 || m.status === 400) await fetchFn(`https://firestore.googleapis.com/v1/${d.name}`, { method: "DELETE", headers: auth }); // móvil que ya no está
  }));
  return json({ ok: true, enviados });
}
