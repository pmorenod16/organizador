// Motor de Enfoque: Pomodoro y otras metodologías. Sigue contando aunque cierres la app
// (se guarda la hora de fin o de inicio, no los segundos). P.tipo = la metodología elegida.
import * as D from "./datos.js";
import { S } from "./datos.js";
import { campana } from "./sonido.js";
import { esNativo, programarNativos, pantallaEncendida, llamar } from "./nativo.js";
import { notificarWeb } from "./avisos.js";
import { sincronizar as sincronizarBloqueo, avisarOtros, dispositivo } from "./bloqueo.js";

const LS = "tasca.pomodoro";
const base = { modo: "foco", estado: "parado", fin: 0, restante: 0, inicio: 0, tareaId: null, proyectoId: null, etiqueta: "", ciclos: 0, tipo: "pomodoro", acumulado: 0, minutos: 45, descansoFlow: 5, plan: null, hechos: 0 };
let P = (() => { try { return { ...base, ...JSON.parse(localStorage.getItem(LS) || "{}") }; } catch { return { ...base }; } })();
const subs = new Set();
// El reloj se comparte entre tus dispositivos: cada cambio hecho aquí se sube (con la hora y quién lo hizo)
// y lo que llega de otro dispositivo, si es más nuevo, se aplica tal cual.
const DISP = dispositivo();
let aplicando = false, tSubir = 0;
// en el servidor las horas van en «hora del servidor»; cada dispositivo suma o resta su desfase
let desfase = 0;
const HORAS = ["fin", "inicio", "empezado", "t", "registrado"];
const mover = (o, ms) => { const x = { ...o }; for (const k of HORAS) if (x[k]) x[k] = Math.round(x[k] + ms); return x; };
let ultimoRemoto = null;
export function calibrar() {
  D.desfaseServidor(DISP).then(d => {
    if (d == null || Math.abs(d) > 12 * 3600e3) return;
    desfase = Math.round(d);
    // si ya habíamos cogido el reloj de otro dispositivo sin calibrar, se vuelve a aplicar bien
    if (ultimoRemoto && P.de === ultimoRemoto.de) { aplicando = true; try { P = { ...base, ...mover(ultimoRemoto, -desfase) }; programarFin(); guardar(); } finally { aplicando = false; } }
  });
}
const guardar = () => {
  if (!aplicando) { P.t = Date.now(); P.de = DISP; }
  try { localStorage.setItem(LS, JSON.stringify(P)); } catch {}
  subs.forEach(f => f(P)); reloj();
  if (!aplicando) { clearTimeout(tSubir); tSubir = setTimeout(() => { D.guardarReloj(mover(P, desfase)); avisarOtros(P, subiendo(), cadena()); }, 200); }
};
function remoto(r) {
  if (!r || r.de === DISP) return;
  ultimoRemoto = r;
  r = mover(r, -desfase);
  if ((r.t || 0) <= (P.t || 0)) return;
  aplicando = true;
  try { P = { ...base, ...r }; programarFin(); guardar(); } finally { aplicando = false; }
}
D.escucharReloj(remoto);
export const suscribir = f => { subs.add(f); f(P); return () => subs.delete(f); };
export const estado = () => P;

const aj = k => Number(S.ajustes[k]) || { foco: 25, corto: 5, largo: 15, cadaLargo: 4 }[k];
/**
 * Metodologías. foco/descanso/largo en minutos; libre = el tiempo cuenta hacia arriba (sin final fijo).
 * flow = el descanso sale de lo estudiado (una quinta parte); sinDescanso = un solo bloque.
 */
export const METODOS = {
  pomodoro: { nombre: "Pomodoro", get corto() { return `${aj("foco")}/${aj("corto")}`; }, desc: "Bloques de concentración con descansos; cada pocos bloques, uno largo. La duración la eliges tú (25/5 es el clásico).", foco: () => aj("foco"), descanso: () => aj("corto"), largo: () => aj("largo"), cada: () => aj("cadaLargo") },
  "52-17": { nombre: "52/17", corto: "52/17", desc: "52 minutos a fondo y 17 de descanso de verdad. Va bien para tandas de problemas.", foco: () => 52, descanso: () => 17 },
  "90-20": { nombre: "Bloque profundo", corto: "90/20", desc: "Un bloque largo (el ritmo natural de la concentración, unos 90 min) y 20 de descanso. Para temas difíciles o repasos largos.", foco: () => 90, descanso: () => 20 },
  flow: { nombre: "Flowtime", corto: "Flow", desc: "Estudias sin reloj hasta que notes que bajas el ritmo. Al parar, descansas una quinta parte de lo que has estudiado.", libre: true, flow: true },
  cuenta: { nombre: "Temporizador", corto: "Tiempo", desc: "Un bloque de tiempo fijo que eliges tú, sin descansos. Para un examen de prueba o una entrega.", foco: () => Number(P.minutos) || 45, sinDescanso: true },
  crono: { nombre: "Cronómetro", corto: "Crono", desc: "Solo cuenta el tiempo que estudias, sin límites ni descansos.", libre: true, sinDescanso: true },
};
const met = () => METODOS[P.tipo] || METODOS.pomodoro;
export const metodo = met;
export const NOMBRES = { foco: "Concentración", corto: "Descanso", largo: "Descanso largo" };
/** ¿El reloj cuenta hacia arriba ahora? (cronómetro, o Flowtime mientras estudias) */
export const subiendo = () => !!met().libre && P.modo === "foco";
const duracion = modo => 60000 * (modo === "foco" ? met().foco?.() ?? 25 : modo === "largo" ? met().largo?.() ?? met().descanso?.() ?? 5 : met().flow ? P.descansoFlow || 5 : met().descanso?.() ?? 5);

/** Milisegundos que quedan (cuenta atrás) o que llevas (cuenta hacia arriba) */
export function tiempo() {
  if (subiendo()) return P.estado === "corriendo" ? P.acumulado + Date.now() - P.inicio : P.acumulado;
  if (P.estado === "corriendo") return Math.max(0, P.fin - Date.now());
  if (P.estado === "pausa") return P.restante;
  return duracion(P.modo);
}
export const total = () => duracion(P.modo);

export function elegirTarea(id) { P.tareaId = id || null; if (id) { P.proyectoId = null; P.etiqueta = ""; } guardar(); }
/** Sesión sin tarea: solo la asignatura y, si quieres, qué vas a hacer */
export function elegirLibre(proyectoId, etiqueta = "") { P.tareaId = null; P.proyectoId = proyectoId || null; P.etiqueta = (etiqueta || "").trim(); guardar(); }
export function elegirTipo(tipo) { if (P.estado !== "parado" || !METODOS[tipo]) return; P.tipo = tipo; P.modo = "foco"; P.ciclos = 0; guardar(); }
export function elegirModo(modo) { if (P.estado !== "parado") return; P.modo = modo; guardar(); }
/** Sesión de varios bloques seguidos (p. ej. 2 h = 4 pomodoros): se encadenan solos con sus descansos */
export function planificar(n) { P.plan = n && n > 1 ? n : null; P.hechos = 0; guardar(); }
export function elegirMinutos(n) { if (P.estado !== "parado") return; P.minutos = Math.max(1, Math.min(600, Number(n) || 45)); guardar(); }

export function empezar(tareaId) {
  if (tareaId !== undefined) elegirTarea(tareaId);
  if (P.plan && P.hechos >= P.plan) { P.plan = null; P.hechos = 0; } // la sesión anterior ya acabó
  P.inicio = Date.now(); P.empezado = Date.now(); P.estado = "corriendo"; P.acumulado = 0;
  if (!subiendo()) P.fin = Date.now() + duracion(P.modo);
  programarFin(); pantallaEncendida(true); guardar();
}
export function pausar() {
  if (P.estado !== "corriendo") return;
  if (subiendo()) P.acumulado += Date.now() - P.inicio; else P.restante = Math.max(0, P.fin - Date.now());
  P.estado = "pausa"; programarFin(); pantallaEncendida(false); guardar();
}
export function reanudar() {
  if (P.estado !== "pausa") return;
  if (subiendo()) P.inicio = Date.now(); else P.fin = Date.now() + P.restante;
  P.estado = "corriendo"; programarFin(); pantallaEncendida(true); guardar();
}
/** Minutos estudiados del bloque en marcha */
const estudiado = () => Math.round((subiendo() ? tiempo() : duracion("foco") - tiempo()) / 60000);
/** Parar. Si llevabas 5 min o más estudiando, se guarda lo hecho. */
export function parar() {
  if (P.modo === "foco" && P.estado !== "parado") { const m = estudiado(); if (m >= 5) registrar(m, met().libre ? P.tipo : "parcial"); }
  Object.assign(P, { estado: "parado", fin: 0, restante: 0, acumulado: 0, modo: "foco", plan: null, hechos: 0 });
  programarFin(); pantallaEncendida(false); guardar();
}
/** Flowtime: dejar de estudiar y empezar el descanso (una quinta parte de lo estudiado) */
export function descansar() {
  if (!met().flow || P.modo !== "foco" || P.estado === "parado") return;
  const m = estudiado();
  if (m >= 1) registrar(m, "flow");
  P.descansoFlow = Math.max(2, Math.min(30, Math.round(m / 5)));
  P.modo = "corto"; P.inicio = Date.now(); P.empezado = Date.now(); P.fin = Date.now() + duracion("corto"); P.estado = "corriendo"; P.acumulado = 0;
  programarFin(); guardar();
}
export function saltar() { Object.assign(P, { estado: "parado", modo: "foco", acumulado: 0 }); programarFin(); guardar(); }

function registrar(minutos, tipo = P.tipo, inicio = P.empezado) {
  const t = P.tareaId && S.tareas.find(x => x.id === P.tareaId);
  inicio = inicio || Date.now() - minutos * 60000;
  // si el bloque lo acaba otro dispositivo a la vez, el registro es el mismo (mismo id) y no se cuenta dos veces
  if ((P.registrado || 0) >= inicio) return;
  P.registrado = inicio;
  D.guardarFoco({ id: "f" + Math.round(inicio / 1000) + tipo, inicio, minutos, tipo, metodo: P.tipo, tareaId: t?.id || null, proyectoId: t?.proyectoId || P.proyectoId || null, titulo: t?.titulo || P.etiqueta || null });
  if (t && tipo === "pomodoro") D.cambiarTarea(t.id, { pomos: (t.pomos || 0) + 1 });
}

/** Pasa al siguiente tramo (bloque → descanso → bloque…) a la hora en que terminó el anterior. */
const autoFoco = () => S.ajustes.autoFoco !== false;

/** Los tramos que vienen encadenados desde ahora (el actual y los que empezarán solos): [{ modo, ini, fin, n }] */
export function cadena(max = 12) {
  if (subiendo() || P.estado !== "corriendo") return [];
  const m = met(), out = [];
  let modo = P.modo, ciclos = P.ciclos, hechos = P.hechos, fin = P.fin;
  out.push({ modo, ini: P.inicio || Date.now(), fin, n: hechos + 1 });
  for (let i = 0; i < max; i++) {
    const eraFoco = modo === "foco";
    let terminada = false;
    if (eraFoco) {
      ciclos++; if (P.plan) hechos++;
      terminada = !!m.sinDescanso || (P.plan && hechos >= P.plan);
      modo = terminada ? "foco" : m.cada && ciclos % m.cada() === 0 ? "largo" : "corto";
    } else modo = "foco";
    if (terminada || m.libre || !(eraFoco ? P.plan || S.ajustes.autoDescanso : P.plan || autoFoco())) break;
    const ini = fin; fin = ini + duracion(modo);
    out.push({ modo, ini, fin, n: hechos + 1 });
  }
  return out;
}

function avanzar() {
  const finAnt = P.fin, eraFoco = P.modo === "foco", m = met();
  let terminada = false;
  if (eraFoco) {
    registrar(Math.round(duracion("foco") / 60000), P.tipo, finAnt - duracion("foco"));
    P.ciclos++;
    if (P.plan) P.hechos++;
    terminada = !!m.sinDescanso || (P.plan && P.hechos >= P.plan);
    P.modo = terminada ? "foco" : m.cada && P.ciclos % m.cada() === 0 ? "largo" : "corto";
  } else P.modo = "foco";
  // el descanso y el siguiente bloque empiezan solos (en una sesión planificada siempre; si no, según Ajustes)
  const auto = !terminada && !m.libre && (eraFoco ? P.plan || S.ajustes.autoDescanso : P.plan || autoFoco());
  P.estado = "parado"; P.acumulado = 0; P.fin = 0;
  if (auto) { P.inicio = finAnt; P.empezado = finAnt; P.fin = finAnt + duracion(P.modo); P.estado = "corriendo"; }
  return { eraFoco, terminada, finAnt };
}
/** Comprueba si ha terminado una cuenta atrás (cada medio segundo y al volver a la app). Si la app estaba
 *  cerrada, se pone al día tramo a tramo, como si hubiera seguido contando. */
export function comprobar({ silencioso = false } = {}) {
  if (subiendo() || P.estado !== "corriendo" || Date.now() < P.fin) return false;
  let r = null;
  for (let i = 0; i < 20 && P.estado === "corriendo" && !subiendo() && Date.now() >= P.fin; i++) r = avanzar();
  if (P.estado !== "corriendo") pantallaEncendida(false);
  programarFin(); guardar();
  const m = met(), reciente = Date.now() - r.finAnt < 60000;
  const texto = r.terminada && P.plan ? "¡Sesión terminada!" : textoFin(r.eraFoco, m)[0];
  if (!silencioso && reciente) {
    if (S.ajustes.sonidoFin !== false) campana(r.eraFoco ? 3 : 2);
    try { navigator.vibrate?.([200, 100, 200]); } catch {}
    if (document.hidden && !esNativo()) notificarWeb(texto, r.eraFoco ? (r.terminada ? "Buen trabajo." : `Descanso hasta las ${hora(P.fin)}.`) : siguienteTexto(), "pomodoro");
  }
  return { eraFoco: r.eraFoco, sinDescanso: m.sinDescanso, terminada: r.terminada, texto };
}
const hora = ms => new Date(ms).toTimeString().slice(0, 5);
const siguienteTexto = () => P.estado === "corriendo"
  ? `${P.plan ? `Bloque ${Math.min(P.hechos + 1, P.plan)} de ${P.plan}` : "Siguiente bloque de estudio"} hasta las ${hora(P.fin)}.`
  : P.plan ? `Toca para empezar el bloque ${Math.min(P.hechos + 1, P.plan)} de ${P.plan}.` : "Toca para empezar el siguiente bloque de estudio.";
const textoFin = (eraFoco, m = met()) => eraFoco ? (m.sinDescanso ? ["¡Tiempo!", "Has terminado el bloque."] : ["¡Bloque terminado!", "Toca descansar un poco."]) : ["Se acabó el descanso", "Vuelta a concentrarse."];

// avisos del sistema (APK), aunque la app esté en segundo plano: fin del bloque y fin del descanso,
// este con el botón «Empezar el siguiente bloque»
function programarFin() {
  if (!esNativo()) return;
  const avisos = [];
  if (!subiendo() && P.estado === "corriendo") {
    const m = met(), cad = cadena(9);
    cad.forEach((seg, k) => {
      const sig = cad[k + 1];
      const id = 3000 + k;
      if (seg.modo === "foco") {
        const ultimo = !sig && (m.sinDescanso || (P.plan && seg.n >= P.plan));
        avisos.push({ id, at: new Date(seg.fin), titulo: ultimo && P.plan ? "¡Sesión terminada!" : textoFin(true, m)[0],
          texto: ultimo ? "Buen trabajo." : sig ? `Descanso hasta las ${hora(sig.fin)}.` : "Toca descansar un poco.", extra: { vista: "enfoque" } });
      } else if (sig) {
        avisos.push({ id, at: new Date(seg.fin), titulo: "¡A estudiar!", texto: `${P.plan ? `Bloque ${sig.n} de ${P.plan}` : "Siguiente bloque"} hasta las ${hora(sig.fin)}.`, extra: { vista: "enfoque" } });
      } else {
        avisos.push({ id, at: new Date(seg.fin), titulo: "Se acabó el descanso", texto: P.plan ? `Bloque ${seg.n} de ${P.plan}: pulsa «Empezar» para seguir.` : "Pulsa «Empezar» para el siguiente bloque.", extra: { vista: "enfoque", accion: "siguiente" }, tipoAccion: "SIGUIENTE" });
      }
    });
  }
  programarNativos(3000, 3010, avisos, "pomodoro").catch(e => console.warn(e));
}

/** Notificación fija con el reloj mientras haya algo en marcha (APK: lo cuenta Android). */
let ultimoReloj = "";
function reloj() {
  const cad = cadena();
  sincronizarBloqueo(P, subiendo(), false, cad);
  if (!esNativo()) return;
  const t = P.tareaId && S.tareas.find(x => x.id === P.tareaId);
  const que = t?.titulo || P.etiqueta || "Estudio libre";
  const bloque = P.plan ? ` · bloque ${Math.min(P.hechos + (P.modo === "foco" ? 1 : 0), P.plan)} de ${P.plan}` : "";
  const nombre = P.modo === "foco" ? met().nombre : NOMBRES[P.modo];
  let args = null;
  if (P.estado === "corriendo") args = subiendo() ? { titulo: nombre + bloque, texto: que, base: P.inicio - P.acumulado, cuentaAtras: false } : { titulo: nombre + bloque, texto: P.modo === "foco" ? `${que} · hasta las ${hora(P.fin)}` : `Hasta las ${hora(P.fin)}`, base: P.fin, cuentaAtras: true };
  else if (P.estado === "pausa") args = { titulo: `En pausa · ${nombre}${bloque}`, texto: que, base: Date.now(), pausa: true, restante: tiempo(), cuentaAtras: !subiendo() };
  if (args) args.color = getComputedStyle(document.documentElement).getPropertyValue("--resalte-texto").trim() || "#7A68B8";
  // los tramos que vienen solos: Android cambia la notificación al llegar cada uno, aunque la app esté cerrada
  if (args && P.estado === "corriendo" && cad.length > 1) args.siguientes = cad.slice(1).map(seg => ({
    ini: seg.ini, base: seg.fin, color: args.color,
    titulo: (seg.modo === "foco" ? met().nombre : NOMBRES[seg.modo]) + (P.plan && seg.modo === "foco" ? ` · bloque ${seg.n} de ${P.plan}` : ""),
    texto: seg.modo === "foco" ? `${que} · hasta las ${hora(seg.fin)}` : `Hasta las ${hora(seg.fin)}`,
  }));
  const clave = JSON.stringify(args);
  if (clave === ultimoReloj) return;
  ultimoReloj = clave;
  // el widget de Estudio de la pantalla de inicio
  const w = { estado: P.estado, titulo: args?.titulo || "", texto: args?.texto || "", base: args?.base || 0, cuentaAtras: args ? args.cuentaAtras !== false : true, restante: args?.restante || 0 };
  llamar("Widget", "estudio", { datos: JSON.stringify(w), fin: P.estado === "corriendo" && w.cuentaAtras && cad.length <= 1 ? P.fin : 0 }).catch(() => {});
  (args ? llamar("Temporizador", "mostrar", args) : llamar("Temporizador", "ocultar")).catch(() => {}); // APK antiguo: sin el plugin
}

export const formato = ms => { const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : String(m).padStart(2, "0")) + ":" + String(x).padStart(2, "0"); };
