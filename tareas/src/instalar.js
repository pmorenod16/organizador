// Instalar Tasca en el ordenador (o en cualquier navegador) como app: ventana propia, icono en el escritorio
// o el Dock, y abre sin barra del navegador. Es la misma web, así que se actualiza sola.
let aviso = null;
const cambios = new Set();
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); aviso = e; cambios.forEach(f => f()); });
window.addEventListener("appinstalled", () => { aviso = null; cambios.forEach(f => f()); });

export const instalada = () => matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: window-controls-overlay)").matches || navigator.standalone === true;
export const sePuede = () => !!aviso;
export const alCambiar = fn => cambios.add(fn);

export async function instalar() {
  if (!aviso) return false;
  aviso.prompt();
  const r = await aviso.userChoice.catch(() => null);
  aviso = null; cambios.forEach(f => f());
  return r?.outcome === "accepted";
}

/** Cómo instalarla a mano si el navegador no ofrece el botón */
export function comoInstalar() {
  const ua = navigator.userAgent;
  if (/Edg\//.test(ua)) return "En Edge: menú ⋯ → Aplicaciones → «Instalar Tasca».";
  if (/Chrome\//.test(ua)) return "En Chrome: el icono de instalar ⊕ a la derecha de la barra de direcciones, o menú ⋮ → «Enviar, guardar y compartir» → «Instalar página como aplicación».";
  if (/Safari\//.test(ua) && /Macintosh/.test(ua)) return "En Safari (Mac): menú Archivo → «Añadir al Dock».";
  if (/Firefox\//.test(ua)) return "Firefox no instala webs como apps: ábrela en Chrome o Edge para instalarla.";
  return "Abre Tasca en Chrome o Edge y usa la opción «Instalar» del navegador.";
}

export const caja = () => instalada()
  ? `<p class="suave">✓ Tasca está instalada en este dispositivo. Se actualiza sola, como la web.</p>`
  : sePuede()
    ? `<p class="suave">Instálala en este ordenador: tendrás Tasca con su propia ventana e icono, sin abrir el navegador. Se actualiza sola.</p><button class="btn primario" data-instalar>Instalar Tasca en este ordenador</button>`
    : `<p class="suave">Puedes instalarla en este ordenador para tenerla con su propia ventana e icono. ${comoInstalar()}</p>`;
