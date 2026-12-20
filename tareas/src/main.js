// Tasca: arranque, inicio de sesión, navegación y eventos.
import { firebaseConfig } from "../../config.js";
import * as D from "./datos.js";
import { S } from "./datos.js";
import { $, $$, esc, toast, hoja, hayHoja, vibrar } from "./ui.js";
import * as V from "./vistas.js";
import { enfoque, tic, elegirTareaHtml, estadisticas, configurarPomodoro, resumenPomodoro } from "./enfoque.js";
import * as A from "./ajustes.js";
import * as P from "./pomodoro.js";
import { anadir, abrirTarea } from "./editor.js";
import { alternarAbierta, icono } from "./lista.js";
import { menu, seccionesDe } from "./selectores.js";
import { pedirTexto, confirmar } from "./ui.js";
import { reprogramar, notificarWeb } from "./avisos.js";
import { ruido, volumenRuido } from "./sonido.js";
import { esNativo, alTocarAviso, pantallaEncendida, llamar as llamarNativo } from "./nativo.js";
import { hoyISO, sumarDias, lunesDe } from "./fechas.js";
import { deVista } from "./logica.js";
import * as Act from "./actualizar.js";
import * as Cal from "./calendarios.js";
import * as Bl from "./bloqueo.js";
import * as W from "./widget.js";
import * as Co from "./correo.js";
import * as Comp from "./compartir.js";
import * as Ins from "./instalar.js";
import { fechaBonita, minutosTexto } from "./fechas.js";
import { minutosEntre } from "./sesiones.js";
import { conEnlaces } from "./ui.js";

const PANTALLAS = ["carga", "login", "sinAcceso", "app"];
const mostrar = id => PANTALLAS.forEach(p => ($("#" + p).hidden = p !== id));
const fallo = m => { $("#cargaError").textContent = String(m).slice(0, 300); };
window.addEventListener("unhandledrejection", e => { console.error(e.reason); if (!$("#carga").hidden) fallo(e.reason?.message || e.reason); else toast(e.reason?.message || "Algo ha fallado"); });

// ---------- tema ----------
const tema = t => { document.documentElement.dataset.tema = t === "claro" || t === "oscuro" ? t : ""; };
const color = c => { document.documentElement.dataset.color = c || "violeta"; };
try { tema(localStorage.getItem("tasca.tema") || "auto"); color(localStorage.getItem("tasca.color")); } catch {}

// ---------- service worker y actualizaciones ----------
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
navigator.serviceWorker?.addEventListener("message", e => { if (e.data?.tarea) abrirTarea(e.data.tarea, FICHA); });
// actualizarse sola (como el Armario)
Act.empezar();

// ---------- Firebase ----------
const FV = "10.12.2";
const [{ initializeApp }, Au, F] = await Promise.all([
  import(`https://www.gstatic.com/firebasejs/${FV}/firebase-app.js`),
  import(`https://www.gstatic.com/firebasejs/${FV}/firebase-auth.js`),
  import(`https://www.gstatic.com/firebasejs/${FV}/firebase-firestore.js`),
]);
const app = initializeApp(firebaseConfig, "tasca");
// En el WebView de Android getAuth() se queda esperando un iframe: allí se usa initializeAuth.
const auth = esNativo() ? Au.initializeAuth(app, { persistence: [Au.indexedDBLocalPersistence, Au.browserLocalPersistence] }) : Au.getAuth(app);
auth.languageCode = "es";
let db;
try { db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
catch { db = F.getFirestore(app); }

const pluginAuth = async () => {
  const reg = typeof window.Capacitor?.registerPlugin === "function" ? window.Capacitor.registerPlugin : (await import("../../capacitor-core.js")).registerPlugin;
  return { p: reg("FirebaseAuthentication") };
};
$("#btnGoogle").onclick = async () => {
  $("#loginError").textContent = "";
  try {
    if (esNativo()) {
      $("#loginError").textContent = "Abriendo tu cuenta de Google…";
      const r = await (await pluginAuth()).p.signInWithGoogle();
      const idToken = r?.credential?.idToken;
      if (!idToken) throw new Error("Google no ha devuelto la cuenta.");
      await Au.signInWithCredential(auth, Au.GoogleAuthProvider.credential(idToken));
    } else {
      const prov = new Au.GoogleAuthProvider(); prov.setCustomParameters({ prompt: "select_account" });
      await Au.signInWithPopup(auth, prov);
    }
  } catch (e) {
    $("#loginError").textContent = /cancel|closed-by-user/i.test(e?.code || e?.message || "") ? "Has cancelado el inicio de sesión." : `No se ha podido entrar (${e?.code || e?.message || e}).`;
  }
};
const salir = async () => { try { if (esNativo()) await (await pluginAuth()).p.signOut(); } catch {} await Au.signOut(auth); };
$("#btnSalir").onclick = salir;

let usuario = null;
Au.onAuthStateChanged(auth, user => {
  if (!user) { mostrar("login"); return; }
  if (usuario) return;
  usuario = user;
  $("#cargaTexto").textContent = "Cargando tus tareas…";
  mostrar("carga");
  Cal.usarToken(() => user.getIdToken());
  D.iniciar(F, db, user);
  setTimeout(() => Bl.registrarPush(), 3000);
  setTimeout(() => P.calibrar(), 1500);
  Ins.alCambiar(() => { if (S.listo && UI.ruta === "ajustes") pintar(); pintarMenu(); });
});

// ---------- estado de la interfaz ----------
const UI = { ruta: "hoy", arg: null, cal: {}, verHechas: {}, q: "", ruido: "", volumen: 0.5, pantallaCompleta: false, modoProximo: "lista", semana: null };
try { Object.assign(UI, JSON.parse(localStorage.getItem("tasca.ui") || "{}"), { ruido: "", pantallaCompleta: false }); } catch {}
const guardarUI = () => { try { localStorage.setItem("tasca.ui", JSON.stringify({ cal: UI.cal, verHechas: UI.verHechas, volumen: UI.volumen, modoProximo: UI.modoProximo, sesion: UI.sesion })); } catch {} };

function leerRuta() {
  const [r, arg] = (location.hash.replace(/^#\/?/, "") || "hoy").split("/");
  UI.ruta = r || "hoy"; UI.arg = arg ? decodeURIComponent(arg) : null;
  if (UI.ruta === "calendario") { UI.ruta = "proximos"; UI.arg = "calendario"; }
  if (UI.ruta === "proximos" && UI.arg) { UI.modoProximo = UI.arg === "calendario" ? "calendario" : "lista"; guardarUI(); }
}
window.addEventListener("hashchange", () => { leerRuta(); pintar(); window.scrollTo(0, 0); });

D.alCambiar((s, err) => {
  if (err) { if (!s.listo) fallo("No se pueden leer los datos: " + (err.code || err.message)); else toast("Sin permiso o sin conexión con la base de datos"); return; }
  if (!s.listo) return;
  if (!$("#carga").hidden && new URLSearchParams(location.search).has("anadir")) { history.replaceState(null, "", location.pathname + location.hash); setTimeout(() => anadir({ fecha: hoyISO() }), 400); }
  if (!$("#carga").hidden) { mostrar("app"); primeraCarga(); setTimeout(() => W.alVolver(accionesWidget), 300); }
  tema(s.ajustes.tema); color(s.ajustes.color); try { localStorage.setItem("tasca.tema", s.ajustes.tema || "auto"); localStorage.setItem("tasca.color", s.ajustes.color || "violeta"); } catch {}
  pintar();
  reprogramar();
  Bl.sincronizar(P.estado(), P.subiendo());
});

// ---------- calendarios ----------
async function primeraCarga() {
  if (S.ajustes.calendarios === undefined) {
    // la primera vez, coge los calendarios que ya tenías en el Organizador
    const l = await Cal.importarDelOrganizador(F, db, usuario.uid);
    await D.guardarAjustes({ calendarios: l });
    if (l.length) toast(`He conectado ${l.length === 1 ? "tu calendario" : `tus ${l.length} calendarios`} del Organizador`, { ms: 5000 });
  }
  Cal.alAbrir();
}
Cal.alCambiarEventos(() => { if (S.listo) pintar(); });
setInterval(() => { if (S.listo && !document.hidden) Cal.recargar(); }, 10 * 60 * 1000);
function verEvento(id, dia) {
  const e = Cal.delDia(dia).find(x => x.id === id); if (!e) return;
  const cuando = e.todoElDia ? (e.ini === e.fin ? `${fechaBonita(e.ini)} · todo el día` : `Del ${fechaBonita(e.ini)} al ${fechaBonita(e.fin)}`) : `${fechaBonita(e.ini.slice(0, 10))} · ${e.ini.slice(11)}–${e.fin.slice(11)}`;
  const el = hoja(`<div class="evento-ficha"><div class="ficha-sup"><span class="miga"><i class="punto" style="background:${esc(e.color)}"></i> ${esc(e.cal)}</span><span class="sep"></span><button class="icono" data-cerrar aria-label="Cerrar">${icono("cerrar")}</button></div>
    <h2>${esc(e.titulo)}</h2>
    <p>${icono("cal")} ${esc(cuando)}</p>${e.lugar ? `<p>📍 ${esc(e.lugar)}</p>` : ""}${e.desc ? `<p class="suave">${conEnlaces(e.desc)}</p>` : ""}
    <p class="suave peque">Es un evento de tu calendario: se cambia en Google Calendar.</p>
    <div class="botones col">${!e.todoElDia ? `<button class="btn primario" data-enlazar>${icono("sub")} Enlazar con una tarea de estudio</button>` : ""}<button class="btn" data-crear>${icono("mas")} Crear tarea a partir del evento</button></div></div>`, { clase: "peque" });
  el.querySelector("[data-enlazar]")?.addEventListener("click", async () => {
    const cands = S.tareas.filter(t => !t.hecha && !t.padreId && t.fecha && Math.abs(new Date(t.fecha) - new Date(dia)) <= 7 * 864e5)
      .sort((a, b) => Math.abs(new Date(a.fecha) - new Date(dia)) - Math.abs(new Date(b.fecha) - new Date(dia))).slice(0, 15);
    if (!cands.length) { toast("No hay tareas cerca de ese día"); return; }
    const r = await menu(cands.map(t => ({ id: t.id, texto: `${t.titulo} · ${fechaBonita(t.fecha)}`, icono: "almohadilla" })), "¿Qué tarea es esta sesión?");
    if (!r) return;
    D.cambiarTarea(r, { enlace: e.id, fecha: dia });
    el.cerrar(); toast("Enlazada: tócala para empezar a estudiar");
  });
  el.querySelector("[data-cerrar]").onclick = () => el.cerrar();
  el.querySelector("[data-crear]").onclick = () => {
    const t = D.nuevaTarea({ titulo: e.titulo, notas: [e.lugar, e.desc].filter(Boolean).join("\n"), fecha: e.todoElDia ? e.ini : e.ini.slice(0, 10), hora: e.todoElDia ? null : e.ini.slice(11), recordatorios: e.todoElDia || S.ajustes.aviso == null ? null : [S.ajustes.aviso] });
    D.guardarTarea(t); el.cerrar(); toast("Tarea creada en la Bandeja"); abrirTarea(t.id, FICHA);
  };
}

// ---------- pintar ----------
function pintar() {
  if (!S.listo) return;
  const v = $("#vista");
  // no repintar mientras se escribe en el buscador
  const buscando = document.activeElement?.dataset?.buscar !== undefined;
  if (UI.ruta === "buscar" && buscando && $("#resultados")) { $("#resultados").innerHTML = V.resultados(UI.q); pintarMenu(); return; }
  if (!["proximos", "explorar", "bandeja", "proyecto", "buscar", "hechas", "enfoque", "estadisticas", "ajustes"].includes(UI.ruta)) UI.ruta = "hoy";
  const nueva = v.dataset.ruta !== UI.ruta + "/" + (UI.arg || "");
  v.innerHTML = htmlDe(UI.ruta, UI.arg);
  v.dataset.ruta = UI.ruta + "/" + (UI.arg || "");
  // al cambiar de pantalla, entrada suave (si no se ha llegado deslizando: entonces ya estaba a la vista)
  if (nueva && !sinEntrada) { v.classList.remove("entrando"); void v.offsetWidth; v.classList.add("entrando"); clearTimeout(tEntrada); tEntrada = setTimeout(() => v.classList.remove("entrando"), 600); }
  sinEntrada = false;
  $("#btnAnadir").hidden = ["enfoque", "estadisticas", "ajustes", "hechas"].includes(UI.ruta);
  if (UI.ruta === "buscar") { const i = $("[data-buscar]", v); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  if (UI.ruta === "enfoque") { tic(v); const m = $(".metodos .on", v); if (m) m.parentElement.scrollLeft = m.offsetLeft - (m.parentElement.clientWidth - m.offsetWidth) / 2; }
  if (UI.ruta === "ajustes") Bl.rellenar($("[data-bloqueo]", v));
  if (UI.ruta === "ajustes" && UI.arg && !v.dataset.saltado) { v.dataset.saltado = "1"; setTimeout(() => document.getElementById(UI.arg)?.scrollIntoView({ block: "start" }), 50); }
  if (UI.ruta !== "ajustes") delete v.dataset.saltado;
  pintarMenu();
  pintarMiniFoco();
  W.actualizar();
  barrasAndroid();
}

/** La barra de arriba (hora, batería) y la de abajo (botones de Android) del color de lo que hay junto a ellas */
let ultimasBarras = "";
function colorEn(y) {
  let el = document.elementFromPoint(innerWidth / 2, y);
  while (el) {
    const c = getComputedStyle(el).backgroundColor;
    const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (m && (m[4] === undefined || +m[4] > 0.5)) return "#" + [m[1], m[2], m[3]].map(n => (+n).toString(16).padStart(2, "0")).join("");
    el = el.parentElement;
  }
  return getComputedStyle(document.documentElement).getPropertyValue("--fondo").trim() || "#F3F3F1";
}
function barrasAndroid() {
  if (!esNativo()) return;
  requestAnimationFrame(() => {
    const arriba = colorEn(2), abajo = colorEn(innerHeight - 2), clave = arriba + abajo;
    if (clave === ultimasBarras) return;
    ultimasBarras = clave;
    llamarNativo("Temporizador", "barras", { arriba, abajo }).catch(() => {});
  });
}
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => setTimeout(barrasAndroid, 50));
if (esNativo()) setInterval(() => { if (!document.hidden) barrasAndroid(); }, 700); // hojas y menús que se abren abajo

let sinEntrada = false, tEntrada = 0;
function htmlDe(ruta, arg) {
  switch (ruta) {
    case "proximos": return V.proximos(UI);
    case "explorar": return V.explorar();
    case "bandeja": return V.bandeja();
    case "proyecto": return V.proyecto(arg, { verHechas: !!UI.verHechas[arg] });
    case "buscar": return V.buscar(UI.q);
    case "hechas": return V.hechas();
    case "enfoque": return enfoque(UI);
    case "estadisticas": return estadisticas();
    case "ajustes": return A.ajustes({ email: usuario?.email, version: Act.VERSION || "—" });
    default: return V.hoy();
  }
}

// ---------- deslizar entre pestañas (móvil) ----------
// Como en el Armario: al arrastrar de lado se pinta la pestaña vecina pegada al borde y las dos siguen al dedo.
// Al soltar, si has pasado un cuarto de pantalla o lo has lanzado rápido, entra la vecina; si no, vuelven.
const ORDEN = ["hoy", "proximos", "enfoque", "explorar", "ajustes"];
const EASE = "cubic-bezier(.22,.8,.25,1)";
let sw = null, peek = null;
const vista = () => $("#vista");
const deslizaDeLado = el => {
  for (let e = el; e && e !== vista(); e = e.parentElement) {
    if (e.matches?.("input, textarea, select, [data-nodeslizar], .franja, .seg, .mes")) return true;
    if (e.scrollWidth > e.clientWidth + 4 && /(auto|scroll)/.test(getComputedStyle(e).overflowX)) return true;
  }
  return false;
};
const mover = (el, x, ms) => { if (!el) return; el.style.transition = ms ? `transform ${ms}ms ${EASE}` : "none"; el.style.transform = `translate3d(${x}px,0,0)`; };
function quitarPeek() { peek?.el.remove(); peek = null; }
function hacerPeek(ruta) {
  if (peek?.ruta === ruta) return peek;
  quitarPeek();
  const el = document.createElement("div");
  el.className = "peek"; el.inert = true;
  const r = vista().getBoundingClientRect();
  el.innerHTML = `<section class="vista-peek" style="max-width:${vista().offsetWidth}px;padding:${getComputedStyle(vista()).padding};margin:0 auto">${htmlDe(ruta, null)}</section>`;
  el.firstElementChild.style.paddingTop = Math.max(0, r.top) + parseFloat(getComputedStyle(vista()).paddingTop) + "px";
  document.body.append(el);
  return (peek = { el, ruta });
}
const indiceActual = () => (UI.ruta === "proximos" || ORDEN.includes(UI.ruta) ? ORDEN.indexOf(UI.ruta) : -1);
document.addEventListener("touchstart", e => {
  sw = null;
  if (innerWidth > 860 || hayHoja() || !vista()?.contains(e.target) || e.touches.length !== 1) return;
  const t = e.touches[0];
  if (t.clientX < 24 || t.clientX > innerWidth - 24 || deslizaDeLado(e.target) || indiceActual() < 0) return;
  sw = { x: t.clientX, y: t.clientY, lock: null, dx: 0, pts: [[t.clientX, performance.now()]] };
}, { passive: true });
document.addEventListener("touchmove", e => {
  if (!sw) return;
  const t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
  if (!sw.lock) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    sw.lock = Math.abs(dx) > Math.abs(dy) * 1.25 ? "x" : "y";
    if (sw.lock === "y") { sw = null; return; }
    vista().style.willChange = "transform";
  }
  e.preventDefault();
  const i = indiceActual(), dir = dx < 0 ? 1 : -1, sig = ORDEN[i + dir];
  sw.dx = sig ? dx : dx * 0.25; // en la primera y la última, resistencia de goma
  sw.pts.push([t.clientX, performance.now()]); if (sw.pts.length > 5) sw.pts.shift();
  if (sig) mover(hacerPeek(sig).el, sw.dx + dir * innerWidth); else quitarPeek();
  mover(vista(), sw.dx);
  moverIndicador(i - sw.dx / innerWidth);
}, { passive: false });
function finDeslizar() {
  if (!sw) return;
  const s = sw; sw = null;
  if (s.lock !== "x") return;
  const [a, b] = [s.pts[0], s.pts[s.pts.length - 1]], vel = (b[0] - a[0]) / Math.max(1, b[1] - a[1]);
  const i = indiceActual(), dir = s.dx < 0 ? 1 : -1, sig = ORDEN[i + dir];
  const va = sig && peek?.ruta === sig && (Math.abs(s.dx) > innerWidth * 0.25 || (Math.abs(vel) > 0.45 && Math.sign(vel) === Math.sign(s.dx) && Math.abs(s.dx) > 30));
  if (!va) {
    mover(vista(), 0, 240); if (peek) mover(peek.el, dir * innerWidth, 240); moverIndicador(i, true);
    setTimeout(() => { vista().style.cssText = ""; quitarPeek(); }, 250);
    return;
  }
  const ms = Math.round(Math.max(150, Math.min(280, (innerWidth - Math.abs(s.dx)) / Math.max(1.1, Math.abs(vel)))));
  mover(vista(), -dir * innerWidth, ms); mover(peek.el, 0, ms); moverIndicador(i + dir, true);
  setTimeout(() => {
    sinEntrada = true;
    vista().style.cssText = "";
    location.hash = "#/" + sig;   // pinta la vecina en #vista (igual que la capa) y luego se quita la capa
    window.scrollTo(0, 0);
    requestAnimationFrame(() => requestAnimationFrame(quitarPeek));
  }, ms);
}
document.addEventListener("touchend", finDeslizar, { passive: true });
document.addEventListener("touchcancel", finDeslizar, { passive: true });

/** El fondo de la pestaña activa de la barra de abajo se desliza a su sitio (o sigue al dedo) */
function moverIndicador(pos, animar = false) {
  const ind = $("#abajo .indicador"); if (!ind) return;
  const as = $$("#abajo a[data-pes]"); if (!as.length) return;
  // entre dos pestañas (al deslizar) se interpola la posición; el botón + del centro se salta
  const p = Math.max(0, Math.min(as.length - 1, pos)), i = Math.floor(p), f = p - i;
  const a = as[i], b = as[Math.min(as.length - 1, i + 1)];
  ind.style.width = a.offsetWidth + "px";
  ind.style.transition = animar ? "" : "none";
  ind.style.transform = `translateX(${a.offsetLeft + (b.offsetLeft - a.offsetLeft) * f - 6}px)`;
  ind.style.opacity = pos < 0 ? "0" : "1";
}

addEventListener("resize", () => moverIndicador(PESTANAS.findIndex(([r]) => r === pestanaDe(UI.ruta))));
function contar(vista, extra) { return deVista(vista, S.tareas, hoyISO(), extra).length; }
// Barra de abajo: lo que más se usa al estudiar (el + sigue flotando encima, a la derecha)
const PESTANAS = [["hoy", "Hoy", "hoy"], ["proximos", "Próximo", "proximo"], ["enfoque", "Estudio", "libro"], ["explorar", "Proyectos", "almohadilla"], ["ajustes", "Ajustes", "ajustes"]];
const pestanaDe = r => (["proyecto", "estadisticas", "hechas", "bandeja"].includes(r) ? "explorar" : r === "buscar" ? null : r);
function pintarMenu() {
  const actual = UI.ruta === "proyecto" ? "proyecto/" + UI.arg : UI.ruta;
  const it = (ruta, nombre, ico, n, color = "") => `<a href="#/${ruta}" class="${actual === ruta ? "on" : ""}"><span class="ico-m" style="${color ? "color:" + color : ""}">${icono(ico)}</span><span>${nombre}</span>${n ? `<small>${n}</small>` : ""}</a>`;
  const tarde = S.tareas.filter(t => !t.hecha && t.fecha && t.fecha < hoyISO()).length;
  const nHoy = contar("hoy");
  $("#menu").innerHTML = `
    <div class="marca"><img src="icon.svg" alt="" width="26" height="26"><b>${esc(usuario?.displayName?.split(" ")[0] || "Tasca")}</b></div>
    <button class="anadir-menu" data-anadir-menu><span>${icono("mas")}</span>Añadir tarea</button>
    <nav>
      ${it("buscar", "Buscar", "buscar")}
      ${it("bandeja", "Bandeja de entrada", "bandeja", contar("bandeja"), "var(--p3)")}
      ${it("hoy", "Hoy", "hoy", nHoy ? `<span class="${tarde ? "rojo" : ""}">${nHoy}</span>` : "", "var(--verde)")}
      ${it("proximos", "Próximo", "proximo", "", "var(--morado)")}
      ${it("enfoque", "Estudio", "libro", "", "var(--acento)")}
      ${it("estadisticas", "Estadísticas", "grafica", "", "var(--p3)")}
      ${it("hechas", "Completadas", "hecho", "", "var(--suave)")}
    </nav>
    <h3>Mis proyectos <button class="icono peque" data-nuevo-proyecto aria-label="Añadir proyecto">${icono("mas")}</button></h3>
    <nav>${S.proyectos.filter(p => !p.archivado).map(p => it("proyecto/" + p.id, esc(p.nombre) + (p.compartido ? ' <span class="marca-comp" title="Compartido">👥</span>' : ""), "almohadilla", contar("proyecto", { proyectoId: p.id }), p.color)).join("") || `<p class="suave peque">Crea uno por asignatura o importa tus CSV de Todoist.</p>`}
      <button class="enlace-menu" data-importar-abrir>${icono("importar")} Importar CSV de Todoist</button></nav>
    <nav class="pie-menu">${!esNativo() && Ins.sePuede() && !Ins.instalada() ? `<button class="enlace-menu" data-instalar>${icono("importar")} Instalar en el ordenador</button>` : ""}${it("ajustes", "Ajustes", "ajustes")}</nav>`;
  const pes = pestanaDe(UI.ruta);
  const abajo = $("#abajo");
  const pestana = ([r, n, i]) => `<a href="#/${r}" data-pes="${r}">${icono(i)}<span>${n}</span><i class="globo" hidden></i></a>`;
  if (!abajo.querySelector(".indicador")) abajo.innerHTML = `<span class="indicador"></span>` + PESTANAS.map(pestana).join("");
  for (const a of abajo.querySelectorAll("a")) {
    a.classList.toggle("on", a.dataset.pes === pes);
    const g = a.querySelector(".globo");
    if (a.dataset.pes === "hoy") { g.hidden = !nHoy; g.textContent = nHoy; g.classList.toggle("rojo", !!tarde); }
  }
  pintarPestanaFoco();
  requestAnimationFrame(() => moverIndicador(PESTANAS.findIndex(([r]) => r === pes), true));
}

/** Con un bloque en marcha, la pestaña Estudio enseña el tiempo que queda */
function pintarPestanaFoco() {
  const a = $('#abajo a[data-pes="enfoque"]'); if (!a) return;
  const e = P.estado(), activo = e.estado !== "parado";
  a.classList.toggle("en-marcha", activo);
  a.querySelector("span").textContent = activo ? P.formato(P.tiempo()) : "Estudio";
}
function pintarMiniFoco() {
  const e = P.estado(), el = $("#miniFoco");
  if (e.estado === "parado" || UI.ruta === "enfoque") { el.hidden = true; return; }
  const t = e.tareaId && S.tareas.find(x => x.id === e.tareaId);
  el.hidden = false;
  el.innerHTML = `<a href="#/enfoque"><b data-mini>${P.formato(P.tiempo())}</b> <span>${esc(e.tipo === "crono" ? "Cronómetro" : P.NOMBRES[e.modo])}${t ? " · " + esc(t.titulo) : ""}</span></a><button class="icono" data-mini-p="${e.estado === "corriendo" ? "pausar" : "reanudar"}" aria-label="${e.estado === "corriendo" ? "Pausa" : "Seguir"}">${e.estado === "corriendo" ? "⏸" : "▶"}</button>`;
}


// ---------- añadir ----------
function contextoAnadir() {
  if (UI.ruta === "proyecto") return { proyectoId: UI.arg };
  if (UI.ruta === "proximos") return { fecha: UI.modoProximo === "calendario" ? UI.cal.dia || hoyISO() : hoyISO() };
  if (UI.ruta === "hoy") return { fecha: hoyISO() };
  return {};
}
// + : tocar = escribir; mantener pulsado = dictar con la voz
{
  const fab = $("#btnAnadir"); let t = 0, largo = false;
  fab.addEventListener("pointerdown", () => { largo = false; t = setTimeout(() => { largo = true; vibrar(25); anadir({ ...contextoAnadir(), dictar: true }); }, 450); });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) fab.addEventListener(ev, () => clearTimeout(t));
  fab.addEventListener("contextmenu", e => e.preventDefault());
  fab.onclick = () => { if (!largo) anadir(contextoAnadir()); };
}
$("#abajo").addEventListener("click", e => { if (e.target.closest("[data-anadir-abajo]")) anadir(contextoAnadir()); });
let destinoImportar = null;
const abrirImportar = (destino = null) => { destinoImportar = destino; $("#archivoImportar").click(); };
$("#archivoImportar").onchange = e => { const x = e.target; if (x.files.length) A.importar([...x.files], destinoImportar); x.value = ""; };
document.addEventListener("keydown", e => {
  if (hayHoja() || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "q" || e.key === "n" || e.key === "+") { e.preventDefault(); anadir(contextoAnadir()); }
  else if (e.key === "/") { e.preventDefault(); location.hash = "#/buscar"; }
  else if (e.key === "f" || e.key === "p") location.hash = "#/enfoque";
});

// ---------- pomodoro ----------
/** «Empezar estudio»: Enfoque listo con la tarea, sus pasos y los pomodoros que caben en la sesión del calendario */
// lo que se pide desde los widgets de la pantalla de inicio
const accionesWidget = {
  anadir: () => anadir({ fecha: hoyISO() }),
  estudiar: id => estudiar(id),
  metodo: tipo => {
    if (P.estado().estado !== "parado") { location.hash = "#/enfoque"; return; }
    P.elegirTipo(tipo); P.planificar(null); P.elegirLibre(null); UI.sesion = null; guardarUI();
    P.elegirModo("foco"); P.empezar(null); location.hash = "#/enfoque";
  },
  reloj: que => { if (que !== "ver-estudio") P[que](); location.hash = "#/enfoque"; },
};
async function estudiar(id) {
  const t = S.tareas.find(x => x.id === id); if (!t) return;
  const ses = t.fecha ? Cal.enlacesDia(t.fecha).porTarea.get(id) : null;
  const minSes = ses ? minutosEntre(ses.ini, ses.fin) : null;
  // primero, cómo quieres estudiar; al elegir, empieza
  const tipo = await elegirMetodo(t, minSes);
  if (!tipo) return;
  if (P.estado().estado !== "parado") P.parar();
  P.elegirTipo(tipo);
  if (tipo === "cuenta" && minSes) P.elegirMinutos(minSes);
  const M = P.metodo();
  if (ses && M.foco && !M.sinDescanso) {
    const ciclo = M.foco() + M.descanso();
    const n = Math.max(1, Math.round(minSes / ciclo));
    if (!t.pomosEstimados && tipo === "pomodoro") D.cambiarTarea(id, { pomosEstimados: (t.pomos || 0) + n });
    UI.sesion = { tareaId: id, ini: ses.ini, fin: ses.fin, titulo: ses.titulo, pomos: null };
    P.planificar(n); // p. ej. 2 h con 25/5 = 4 bloques seguidos, con sus descansos
  } else if (ses) { UI.sesion = { tareaId: id, ini: ses.ini, fin: ses.fin, titulo: ses.titulo, pomos: null }; P.planificar(null); }
  else { UI.sesion = { tareaId: id, fin: null, titulo: null, pomos: null }; P.planificar(null); }
  guardarUI();
  P.elegirModo("foco"); P.empezar(id);
  location.hash = "#/enfoque";
}
/** Hoja con los métodos de estudio. Devuelve la clave del elegido (o null si se cierra). */
function elegirMetodo(t, minSes) {
  return new Promise(ok => {
    let hecho = false;
    const ultimo = P.estado().tipo;
    const extra = (k, m) => {
      if (!minSes) return "";
      if (k === "cuenta") return `Toda la sesión: ${minutosTexto(minSes)}`;
      if (m.foco && !m.sinDescanso) { const n = Math.max(1, Math.round(minSes / (m.foco() + m.descanso()))); return n === 1 ? "Un bloque en la sesión" : `Unos ${n} bloques en la sesión`; }
      return "";
    };
    const el = hoja(`<div class="elegir-metodo"><h2>¿Cómo quieres estudiar?</h2><p class="suave">${esc(t.titulo)}${minSes ? ` · sesión de ${minutosTexto(minSes)}` : ""}</p>
      <ul class="opciones metodos-lista">${Object.entries(P.METODOS).map(([k, m]) => `<li><button data-m="${k}" class="${k === ultimo ? "on" : ""}">
        <span class="nom-met"><b>${esc(m.nombre)}</b> <small>${esc(m.corto)}</small>${k === ultimo ? ` <i class="ultimo">el último</i>` : ""}</span>
        <span class="desc-met">${esc(m.desc)}${extra(k, m) ? `<em>${esc(extra(k, m))}</em>` : ""}${k === "pomodoro" ? `<span class="ajustar-enlace" data-ajustar>${esc(resumenPomodoro())} · Ajustar</span>` : ""}</span>
        <span class="ir">${icono("play")}</span></button></li>`).join("")}</ul></div>`, { clase: "hoja-metodos", alCerrar: () => !hecho && ok(null) });
    el.querySelectorAll("[data-m]").forEach(b => (b.onclick = async e => {
      if (e.target.closest("[data-ajustar]")) {  // ajustar la duración de los bloques y empezar desde ahí
        const r = await configurarPomodoro({ conEmpezar: true });
        if (r === "empezar") { hecho = true; el.cerrar(); ok("pomodoro"); }
        else if (r) el.querySelector("[data-ajustar]").textContent = resumenPomodoro() + " · Ajustar";
        return;
      }
      hecho = true; el.cerrar(); ok(b.dataset.m);
    }));
  });
}
/** Pantalla completa del reloj: tapa toda la app, pide al navegador o al móvil quitar las barras y mantiene la pantalla encendida */
async function pantallaCompleta(si) {
  UI.pantallaCompleta = si;
  document.body.classList.toggle("reloj-completo", si);
  try { si ? await document.documentElement.requestFullscreen?.({ navigationUI: "hide" }) : document.fullscreenElement && (await document.exitFullscreen()); } catch {}
  pantallaEncendida(si || P.estado().estado === "corriendo");
  if (si && UI.ruta !== "enfoque") location.hash = "#/enfoque";
  pintar();
}
// si se sale con el botón atrás del móvil o la tecla Esc, se sale también de la vista
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && UI.pantallaCompleta) pantallaCompleta(false); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && UI.pantallaCompleta) pantallaCompleta(false); });
window.addEventListener("hashchange", () => { if (UI.pantallaCompleta && !location.hash.startsWith("#/enfoque")) pantallaCompleta(false); });

function alFoco(id) {
  if (P.estado().estado !== "parado") { P.elegirTarea(id); toast("Ahora con esta tarea"); location.hash = "#/enfoque"; return; }
  estudiar(id);
}
const FICHA = { alFoco, alEstudiar: estudiar };
P.suscribir(() => { if (S.listo) { if (UI.ruta === "enfoque") pintar(); else pintarMiniFoco(); } });
setInterval(() => {
  const r = P.comprobar();
  if (r && UI.ruta !== "enfoque") toast(r.texto, { ms: 6000 });
  if (UI.ruta === "enfoque") tic($("#vista"));
  const m = $("[data-mini]"); if (m) m.textContent = P.formato(P.tiempo());
  pintarPestanaFoco();
}, 500);
// web: al salir de la pestaña con el reloj en marcha, un aviso con cuándo termina (el navegador no deja actualizarlo cada segundo)
document.addEventListener("visibilitychange", () => {
  const e = P.estado();
  if (document.hidden && !esNativo() && e.estado === "corriendo" && !P.subiendo()) {
    const fin = new Date(e.fin).toTimeString().slice(0, 5);
    notificarWeb(`${e.modo === "foco" ? P.metodo().nombre : P.NOMBRES[e.modo]} en marcha${e.plan ? ` · bloque ${Math.min(e.hechos + (e.modo === "foco" ? 1 : 0), e.plan)} de ${e.plan}` : ""}`, `Termina a las ${fin} (quedan ${Math.ceil((e.fin - Date.now()) / 60000)} min).`, "reloj");
  }
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) { P.comprobar(); Bl.sincronizar(P.estado(), P.subiendo(), true); if (S.listo) { pintar(); Cal.alAbrir(); W.alVolver(accionesWidget); } } });
$("#miniFoco").addEventListener("click", e => { const b = e.target.closest("[data-mini-p]"); if (b) { e.preventDefault(); P[b.dataset.miniP](); } });

function elegirTarea() {
  const el = hoja(`<div data-elegir>${elegirTareaHtml()}</div>`);
  const cont = $("[data-elegir]", el);
  let libre = P.estado().tareaId ? null : P.estado().proyectoId;
  cont.addEventListener("input", e => {
    if (e.target.dataset.q === undefined) return;
    const q = e.target.value, etq = $("[data-etiqueta]", cont).value;
    cont.innerHTML = elegirTareaHtml(q); $("[data-etiqueta]", cont).value = etq;
    const i = $("[data-q]", cont); i.focus(); i.setSelectionRange(q.length, q.length);
  });
  cont.addEventListener("click", e => {
    const b = e.target.closest("[data-tarea], [data-libre], [data-libre-ok]"); if (!b) return;
    if (b.dataset.tarea !== undefined) { P.elegirTarea(b.dataset.tarea); UI.sesion = null; el.cerrar(); return; }
    if (b.dataset.libre !== undefined) { libre = b.dataset.libre || null; cont.querySelectorAll("[data-libre]").forEach(x => x.classList.toggle("on", x === b)); return; }
    P.elegirLibre(libre, $("[data-etiqueta]", cont).value); UI.sesion = null; el.cerrar();
  });
  cont.addEventListener("keydown", e => { if (e.target.dataset.etiqueta !== undefined && e.key === "Enter") { e.preventDefault(); P.elegirLibre(libre, e.target.value); el.cerrar(); } });
}

// ---------- clics en la vista ----------
const v = $("#vista");
v.addEventListener("click", async e => {
  const b = e.target.closest("button, [data-acc], a[data-ir]");
  if (!b) return;
  const li = b.closest(".tarea"), id = li?.dataset.id;
  const t = id && S.tareas.find(x => x.id === id);
  const acc = b.dataset.acc;
  if (t && acc === "check") {
    vibrar(); li.classList.add("saliendo");
    if (!t.hecha) await new Promise(r => setTimeout(r, 420)); // que se vea cómo se marca antes de quitarla
    const r = await D.alternar(t);
    toast(r.texto, { accion: "Deshacer", alPulsar: r.deshacer });
    return;
  }
  if (t && acc === "abrir") return abrirTarea(id, FICHA);
  if (t && acc === "plegar") { alternarAbierta(id); pintar(); return; }
  if (t && acc === "foco") return alFoco(id);
  if (t && acc === "estudiar") return estudiar(id);
  const d = b.dataset;
  if (d.evento) return verEvento(d.evento, d.eventoDia);
  if (d.calEditar !== undefined) return A.editarCalendario(d.calEditar);
  if (d.calRecargar !== undefined) { toast("Actualizando…", { ms: 1200 }); await Cal.recargar(true); toast(Cal.error() || "Calendarios al día"); return; }
  if (d.anadir !== undefined) { let c = {}; try { c = JSON.parse(d.anadir); } catch {} return anadir(c); }
  if (d.importarAbrir !== undefined) return abrirImportar();
  if (d.modoProx) { UI.modoProximo = d.modoProx; guardarUI(); history.replaceState(null, "", "#/proximos/" + d.modoProx); pintar(); return; }
  if (d.semana !== undefined) { const n = Number(d.semana); UI.semana = n ? sumarDias(UI.semana && UI.semana >= lunesDe(hoyISO()) ? UI.semana : lunesDe(hoyISO()), 7 * n) : null; pintar(); return; }
  if (d.irDia) { const g = document.getElementById("d-" + d.irDia); if (g) g.scrollIntoView({ behavior: "smooth", block: "start" }); else anadir({ fecha: d.irDia }); return; }
  if (d.menuVista !== undefined) return menuVista();
  if (d.menuProyecto) return menuProyecto(d.menuProyecto);
  if (d.invAceptar) return Comp.aceptar(d.invAceptar);
  if (d.invRechazar) return Comp.rechazar(d.invRechazar);
  if (d.compartirProyecto) return Comp.abrir(d.compartirProyecto);
  if (d.menuSeccion) return menuSeccion(UI.arg, d.menuSeccion);
  if (d.nuevaSeccion) return nuevaSeccion(d.nuevaSeccion);
  if (d.foco) return alFoco(d.foco);
  if (d.reprogramar) { for (const x of S.tareas.filter(x => !x.hecha && x.fecha && x.fecha < hoyISO())) D.cambiarTarea(x.id, { fecha: hoyISO() }); toast("Pasadas a hoy"); return; }
  if (d.anadirFecha) return anadir({ fecha: d.anadirFecha });
  if (d.anadirProyecto) return anadir({ proyectoId: d.anadirProyecto });
  if (d.editarProyecto) return A.editarProyecto(d.editarProyecto, () => (location.hash = "#/hoy"));
  if (d.nuevoProyecto !== undefined) return A.editarProyecto(null);
  if (d.dia) { UI.cal.dia = d.dia; if (d.dia.slice(0, 7) !== (UI.cal.mes || hoyISO().slice(0, 7))) UI.cal.mes = d.dia.slice(0, 7); guardarUI(); pintar(); return; }
  if (d.mes !== undefined) { const n = Number(d.mes); UI.cal.mes = n ? V.mesMas(UI.cal.mes || hoyISO().slice(0, 7), n) : hoyISO().slice(0, 7); if (!n) UI.cal.dia = hoyISO(); guardarUI(); pintar(); return; }
  // enfoque
  if (d.tipo) { P.elegirTipo(d.tipo); return; }
  if (d.modo) { P.elegirModo(d.modo); return; }
  if (d.minutos) { P.elegirMinutos(d.minutos); return; }
  if (d.ajustarPomo !== undefined) { if (await configurarPomodoro()) { P.elegirModo(P.estado().modo); pintar(); } return; }
  if (d.minutosOtro !== undefined) { const n = await pedirTexto("¿Cuántos minutos?", String(P.estado().minutos || 45), { boton: "Listo" }); if (n && Number(n) > 0) P.elegirMinutos(n); return; }
  if (d.infoMetodos !== undefined) {
    hoja(`<div class="info-metodos"><h2>Métodos de estudio</h2>${Object.values(P.METODOS).map(m => `<h3>${esc(m.nombre)} <span class="suave">${esc(m.corto)}</span></h3><p>${esc(m.desc)}</p>`).join("")}
      <p class="suave peque">Todos funcionan con una tarea (y sus pasos), solo con una asignatura o sin nada. El tiempo cuenta igual en Estadísticas.</p></div>`, { clase: "peque" });
    return;
  }
  if (d.p) { P[d.p](); return; }
  if (d.elegirTarea !== undefined) return elegirTarea();
  if (d.subCheck) { const s = S.tareas.find(x => x.id === d.subCheck); if (s) { vibrar(); D.alternar(s); } return; }
  if (d.acabarTarea) { const x = S.tareas.find(y => y.id === d.acabarTarea); if (x) { const r = await D.alternar(x); toast(r.texto, { accion: "Deshacer", alPulsar: r.deshacer }); P.elegirTarea(null); } return; }
  if (d.borrarFoco) { D.borrarFoco(d.borrarFoco); return; }
  if (d.completa !== undefined) return pantallaCompleta(!UI.pantallaCompleta);
  // ajustes
  if (d.permiso !== undefined) { await A.activarPermiso(); pintar(); return; }
  if (d.exportar !== undefined) return A.exportar();
  if (d.bloqProbar !== undefined) return Bl.probar();
  if (d.bloqUso !== undefined) return Bl.abrirUso();
  if (d.bloqSuperponer !== undefined) return Bl.abrirSuperponer();
  if (d.bloqXiaomi !== undefined) return Bl.abrirXiaomi();
  if (d.bloqInfo !== undefined) return Bl.abrirInfo();
  if (d.bloqElegir !== undefined) return Bl.elegir();
  if (d.instalar !== undefined) { if (await Ins.instalar()) toast("¡Instalada! Búscala en el escritorio o en el menú de inicio"); pintar(); return; }
  if (d.correoCopiar) return Co.copiar(d.correoCopiar);
  if (d.correoHecho !== undefined) return Co.hecho();
  if (d.color) { color(d.color); D.guardarAjustes({ color: d.color }); return; }
  if (d.actualizar !== undefined) return Act.comprobar({ manual: true });
  if (d.salir !== undefined) return salir();
  if (d.alternarHechas !== undefined) { UI.verHechas[UI.arg] = !UI.verHechas[UI.arg]; guardarUI(); pintar(); return; }
  if (d.ir) location.hash = d.ir;
});
v.addEventListener("change", async e => {
  const x = e.target;
  if (x.dataset.bloq) { await Bl.cambiar(x.dataset.bloq, x.checked); Bl.sincronizar(P.estado(), P.subiendo()); if (x.dataset.bloq === "activo" && x.checked) toast("Ahora da el permiso de Android si te lo pide"); return; }
  if (x.dataset.correo) { Co.cambiar(x); return; }
  if (x.dataset.aj) { A.cambiarAjuste(x); if (x.dataset.aj === "verEventos") Cal.recargar(true); return; }
  if (x.dataset.calActivo !== undefined) { A.activarCalendario(Number(x.dataset.calActivo), x.checked); return; }
  if (x.dataset.importar !== undefined && x.files.length) { A.importar([...x.files]); x.value = ""; return; }
  if (x.dataset.restaurar !== undefined && x.files.length) { A.restaurar(x.files[0]); x.value = ""; return; }
  if (x.dataset.verHechas !== undefined) { UI.verHechas[UI.arg] = x.checked; guardarUI(); pintar(); return; }
  if (x.dataset.ruido !== undefined) { UI.ruido = x.value; ruido(x.value, UI.volumen); return; }
});
v.addEventListener("input", e => {
  const x = e.target;
  if (x.dataset.buscar !== undefined) { UI.q = x.value; pintar(); }
  if (x.dataset.volumen !== undefined) { UI.volumen = Number(x.value); volumenRuido(UI.volumen); guardarUI(); }
});
$("#menu").addEventListener("click", e => {
  if (e.target.closest("[data-nuevo-proyecto]")) A.editarProyecto(null);
  if (e.target.closest("[data-anadir-menu]")) anadir(contextoAnadir());
  if (e.target.closest("[data-importar-abrir]")) abrirImportar();
});

// ---------- menús ⋯ ----------
async function menuVista() {
  const tarde = S.tareas.filter(t => !t.hecha && t.fecha && t.fecha < hoyISO());
  const r = await menu([
    ...(tarde.length ? [{ id: "reprogramar", texto: `Pasar las ${tarde.length} vencidas a hoy`, icono: "hoy" }] : []),
    { id: "hechas", texto: "Ver completadas", icono: "hecho" },
    { id: "importar", texto: "Importar CSV de Todoist", icono: "importar" },
    { id: "ajustes", texto: "Ajustes", icono: "ajustes" },
  ]);
  if (r === "reprogramar") { for (const x of tarde) D.cambiarTarea(x.id, { fecha: hoyISO() }); toast("Pasadas a hoy"); }
  else if (r === "hechas") location.hash = "#/hechas";
  else if (r === "importar") abrirImportar();
  else if (r === "ajustes") location.hash = "#/ajustes";
}
async function menuProyecto(id) {
  const p = S.proyectos.find(x => x.id === id); if (!p) return;
  const r = await menu([
    { id: "compartir", texto: p.compartido ? `Compartido · ${(p.miembros || []).length} personas` : "Compartir proyecto", icono: "personas" },
    { id: "editar", texto: "Editar proyecto", icono: "almohadilla" },
    { id: "seccion", texto: "Añadir sección", icono: "seccion" },
    { id: "hechas", texto: UI.verHechas[id] ? "Ocultar completadas" : "Mostrar completadas", icono: "hecho" },
    { id: "importar", texto: "Importar CSV de Todoist aquí", icono: "importar" },
    { id: "foco", texto: "Estudiar la siguiente tarea", icono: "libro" },
    { id: "archivar", texto: p.archivado ? "Desarchivar" : "Archivar", icono: "carpeta" },
    p.compartido && p.dueno !== D.usuario().uid && (p.miembros || []).length > 1
      ? { id: "salir", texto: "Salir del proyecto", icono: "cerrar", peligro: true }
      : { id: "borrar", texto: p.compartido ? "Eliminar proyecto (para todos)" : "Eliminar proyecto", icono: "cerrar", peligro: true },
  ], p.nombre);
  if (r === "compartir") return Comp.abrir(id);
  if (r === "salir") { if (await confirmar(`¿Salir de «${p.nombre}»? Dejarás de ver sus tareas (los demás las seguirán teniendo).`, { si: "Salir", peligro: true })) { await D.salirDe(id); toast("Has salido del proyecto"); location.hash = "#/explorar"; } return; }
  if (r === "editar") A.editarProyecto(id, () => (location.hash = "#/explorar"));
  else if (r === "seccion") nuevaSeccion(id);
  else if (r === "hechas") { UI.verHechas[id] = !UI.verHechas[id]; guardarUI(); pintar(); }
  else if (r === "importar") abrirImportar(id);
  else if (r === "foco") { const t = S.tareas.filter(x => x.proyectoId === id && !x.hecha && !x.padreId).sort((a, b) => (a.fecha || "9") < (b.fecha || "9") ? -1 : (a.fecha || "9") > (b.fecha || "9") ? 1 : (a.orden ?? 0) - (b.orden ?? 0))[0]; t ? alFoco(t.id) : toast("No hay tareas pendientes"); }
  else if (r === "archivar") { D.guardarProyecto({ ...p, archivado: !p.archivado }); toast(p.archivado ? "Desarchivado" : "Archivado"); }
  else if (r === "borrar") {
    const n = S.tareas.filter(t => t.proyectoId === id).length;
    if (await confirmar(`¿Eliminar «${p.nombre}»${n ? ` y sus ${n} tareas` : ""}? No se puede deshacer.`, { si: "Eliminar", peligro: true })) { await D.borrarProyecto(id); toast("Proyecto eliminado"); location.hash = "#/explorar"; }
  }
}
async function nuevaSeccion(pid) {
  const p = S.proyectos.find(x => x.id === pid); if (!p) return;
  const n = await pedirTexto("Nombre de la sección", "", { boton: "Añadir sección", placeholder: "p. ej. Exámenes del dossier" });
  if (!n || seccionesDe(pid).includes(n)) return;
  D.guardarProyecto({ ...p, secciones: [...seccionesDe(pid), n] });
}
async function menuSeccion(pid, sec) {
  const p = S.proyectos.find(x => x.id === pid); if (!p) return;
  const r = await menu([{ id: "anadir", texto: "Añadir tarea", icono: "mas" }, { id: "renombrar", texto: "Cambiar nombre", icono: "seccion" }, { id: "borrar", texto: "Eliminar sección (las tareas se quedan)", icono: "cerrar", peligro: true }], sec);
  const tareas = S.tareas.filter(t => t.proyectoId === pid && t.seccion === sec);
  if (r === "anadir") anadir({ proyectoId: pid, seccion: sec });
  else if (r === "renombrar") {
    const n = await pedirTexto("Nuevo nombre", sec); if (!n || n === sec) return;
    D.guardarProyecto({ ...p, secciones: seccionesDe(pid).map(x => (x === sec ? n : x)) });
    for (const t of tareas) D.cambiarTarea(t.id, { seccion: n });
  } else if (r === "borrar") {
    D.guardarProyecto({ ...p, secciones: seccionesDe(pid).filter(x => x !== sec) });
    for (const t of tareas) D.cambiarTarea(t.id, { seccion: null });
  }
}

// arrastrar tareas a otro día del calendario (ordenador)
v.addEventListener("dragstart", e => { const li = e.target.closest?.(".tarea"); if (li) { e.dataTransfer.setData("text/tarea", li.dataset.id); e.dataTransfer.effectAllowed = "move"; } });
v.addEventListener("dragover", e => { const d = e.target.closest?.(".dia"); if (d && e.dataTransfer.types.includes("text/tarea")) { e.preventDefault(); d.classList.add("encima"); } });
v.addEventListener("dragleave", e => e.target.closest?.(".dia")?.classList.remove("encima"));
v.addEventListener("drop", e => {
  const d = e.target.closest?.(".dia"), id = e.dataTransfer.getData("text/tarea");
  if (d && id) { e.preventDefault(); D.cambiarTarea(id, { fecha: d.dataset.dia }); toast("Movida al " + d.dataset.dia.split("-").reverse().slice(0, 2).join("/")); }
});
new MutationObserver(() => $$(".tarea", v).forEach(li => (li.draggable = matchMedia("(pointer:fine)").matches))).observe(v, { childList: true });

// avisos del sistema (APK): abrir la tarea al tocarlos
alTocarAviso((extra, accion) => {
  // botón «Empezar el siguiente bloque» del aviso de fin de descanso
  if (accion === "empezar" || (extra.accion === "siguiente" && accion === "empezar")) {
    P.comprobar({ silencioso: true });
    if (P.estado().estado === "parado") { P.elegirModo("foco"); P.empezar(); }
    location.hash = "#/enfoque"; return;
  }
  if (extra.tarea) setTimeout(() => abrirTarea(extra.tarea, FICHA), 400); else if (extra.vista) location.hash = "#/" + extra.vista; });
// enlace desde un aviso web (?tarea=)
{ const q = new URLSearchParams(location.search).get("tarea"); if (q) D.alCambiar(s => { if (s.listo && q && S.tareas.some(t => t.id === q)) { abrirTarea(q, FICHA); history.replaceState(null, "", location.pathname + location.hash); } }); }

leerRuta();
// al cambiar de día con la app abierta
let dia = hoyISO();
setInterval(() => { if (hoyISO() !== dia) { dia = hoyISO(); pintar(); reprogramar(); } }, 60000);
