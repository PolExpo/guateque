// Guateque: una sola línea de música hecha con el mejor trozo de cada canción, con el reproductor oficial de YouTube.
// CANCIONES viene de canciones.js, ya en el orden de la sesión: {id, s: inicio, e: fin, t: título, a: artista, y: año}
const $ = id => document.getElementById(id);
const CLAVE = 'guateque-sesion';
const MEZCLA = 5;                         // segundos en los que una canción se mezcla con la siguiente
const IPHONE = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const CRUCE = IPHONE ? 1 : MEZCLA;        // el iPhone no deja cambiar el volumen desde una web: allí, cruce corto
const CORTO = 1.5;                        // mezcla cuando se salta a mano
const ENTRA = 1.2, SALE = 1.8;            // fundidos al empezar y si solo hay un plato
const SALTO = 10;                         // botones de atrás y adelante
const ESPERA = 30000;                     // si un vídeo no arranca en este tiempo, se salta
const ANUNCIO_MAX = 180000;               // si un anuncio pasa de aquí, se prueba con la siguiente canción
const AVISO_ANUNCIO = 'Anuncio de YouTube. Si sale «Saltar» en el vídeo, tócalo.';
const AVISO_INICIAL = $('aviso').textContent;

// La sesión: DESDE[i] es el segundo en el que entra cada canción, mezclada con el final de la anterior.
const DESDE = []; let TOTAL = 0;
for (const c of CANCIONES) { DESDE.push(TOTAL); TOTAL += c.e - c.s - MEZCLA; }
const cancionEn = seg => { let i = CANCIONES.length - 1; while (DESDE[i] > seg) i--; return i; };
const hora = s => `${s / 3600 | 0}:${String((s / 60 | 0) % 60).padStart(2, '0')}:${String(s % 60 | 0).padStart(2, '0')}`;

let pos = 0, dentro = 0;                  // canción actual y segundos que lleva
let listo = false;
let sonando = false;                      // lo que quiere el usuario, no lo que hace YouTube
let arrastrando = false, guardado = 0, fallos = 0, bloqueo = null, avisoFijo = '';

function guardar() { guardado = Date.now(); try { localStorage.setItem(CLAVE, Math.floor(DESDE[pos] + dentro)); } catch {} }
function recuperar() {
  let seg = 0; try { seg = +localStorage.getItem(CLAVE) || 0; } catch {}
  if (seg > 0 && seg < TOTAL) { pos = cancionEn(seg); dentro = seg - DESDE[pos]; }
}

/* ---------- pantalla ---------- */
const COLORES = ['--ocre', '--terracota', '--arcilla', '--musgo'];
$('arco').innerHTML = COLORES.map((c, i) => {
  const r = 169 - i * 22, d = `M${180 - r} 184A${r} ${r} 0 0 1 ${180 + r} 184`;
  return `<path class="fondo" d="${d}" style="stroke:var(${c})"/><path class="hecho" pathLength="1" d="${d}" style="stroke:var(${c})"/>`;
}).join('');
const trazos = document.querySelectorAll('#arco .hecho');

function pintarCancion(i) {
  const c = CANCIONES[i];
  $('titulo').textContent = c.t; $('artista').textContent = `${c.a}, ${c.y}`;
}
function pintarTiempo(seg = DESDE[pos] + dentro) {
  $('linea').style.setProperty('--p', seg / TOTAL * 100 + '%');
  $('va').textContent = hora(seg);
  $('linea').setAttribute('aria-valuetext', `${hora(seg)} de ${hora(TOTAL)}`);
  if (arrastrando) return;
  $('linea').value = seg;
  const p = dentro / (CANCIONES[pos].e - CANCIONES[pos].s - MEZCLA);
  trazos.forEach(t => t.style.strokeDashoffset = 1 - Math.min(1, Math.max(0, p)));
}
function pintar() {
  if (!arrastrando) pintarCancion(pos);
  document.title = `${CANCIONES[pos].t} · ${CANCIONES[pos].a}`;
  pintarTiempo(); pintarAviso();
}
function pintarAviso() {
  const s = CANCIONES[(pos + 1) % CANCIONES.length];
  $('aviso').textContent = avisoFijo || (sonando ? `Después: ${s.t}, ${s.a}` : AVISO_INICIAL);
}
function pintarEstado() {
  document.body.classList.toggle('sonando', sonando);
  $('play').setAttribute('aria-label', sonando ? 'Pausa' : 'Reproducir');
  pintarAviso();
}
function avisar(texto) { avisoFijo = texto; pintarAviso(); }

function pintarLista() {
  const min = Math.round(TOTAL / 60);
  $('resumen').textContent = `${CANCIONES.length} canciones, ${Math.floor(min / 60)} h ${min % 60} min`;
  $('canciones').replaceChildren(...CANCIONES.map((c, i) => {
    const li = document.createElement('li'), b = document.createElement('button');
    const t = document.createElement('b'), a = document.createElement('span'), h = document.createElement('small');
    t.textContent = c.t; a.textContent = `${c.a}, ${c.y}`; h.textContent = hora(DESDE[i]);
    b.append(t, a, h); b.dataset.i = i;
    if (i === pos) b.setAttribute('aria-current', 'true');
    li.append(b); return li;
  }));
}

/* ---------- reproducción: dos platos, como una mesa de DJ ---------- */
// Mientras una canción suena en un plato, la siguiente se carga en silencio en el otro.
// fase: libre · prepara (cargando) · lista (cargada y parada) · suena · sale (bajando)
const platos = ['video-a', 'video-b'].map((el, n) => ({ n, el, listo: false, i: -1, fase: 'libre', g: 0, vol: -1, entrada: 0, saltoHasta: 0, ultimoTiempo: -1, ultimoAvance: 0, inicio: 0, arranque: 0, empuje: 0 }));
let viva = platos[0], nueva = null, sale = null;   // la que suena, la que se ha pedido y la que se va
let cruce = ENTRA, simple = false, bloqueos = 0, vuelta = Date.now();
const malas = new Set();                           // vídeos que YouTube ya no deja poner
const otro = () => platos[1 - viva.n];
const mezclable = () => !simple && otro().listo;
const buena = i => { const n = CANCIONES.length; i = (i + n) % n; for (let k = 0; k < n && malas.has(i); k++) i = (i + 1) % n; return i; };
const estadoDe = d => d.listo ? d.p.getPlayerState() : -1;
const oyendose = d => d.g > 0 && [1, 3].includes(estadoDe(d));

function volumen(d, tope = 1) {
  // Curva de mezcla: al cruzarse dos canciones, el volumen total no baja.
  const v = Math.round(Math.sin(Math.min(d.g, Math.max(0, tope)) * Math.PI / 2) * 100);
  if (v !== d.vol) { d.vol = v; d.p.setVolume(v); }
}
function colocar() {
  const arriba = nueva && !oyendose(viva) ? nueva : viva;
  for (const d of platos) if (d.listo) {
    const s = d.p.getIframe().style;
    s.zIndex = d === arriba ? 2 : 1; s.opacity = d === viva && sale ? d.g : 1;
  }
}
function marcar(d, i, seg, fase) {
  const ahora = Date.now();
  Object.assign(d, { i, fase, g: 0, entrada: CANCIONES[i].s + seg, saltoHasta: 0, ultimoTiempo: -1, ultimoAvance: ahora, inicio: ahora, arranque: 0 });
  volumen(d);
  return { videoId: CANCIONES[i].id, startSeconds: d.entrada };
}
function cargar(d, i, seg, fase) {
  const v = marcar(d, i, seg, fase);
  if (fase === 'suena') d.p.unMute(); else d.p.mute();
  d.p.loadVideoById(v);
}
function soltar(d) {
  if (d === sale) sale = null;
  if (d === nueva) nueva = null;
  if (!d.listo || d.fase === 'libre') return;
  d.fase = 'libre'; d.i = -1; d.g = 0; volumen(d); d.p.mute(); d.p.pauseVideo();
}
function preparar() {
  const o = otro(), i = buena(pos + 1);
  if (mezclable() && !sale && !nueva && o.i !== i) cargar(o, i, 0, 'prepara');
}

// Pide una canción. La que suena no se calla hasta que la nueva está sonando de verdad.
function poner(i, seg = 0, dura = CORTO) {
  pos = buena(i); dentro = seg;
  if (avisoFijo === AVISO_ANUNCIO) avisoFijo = '';
  pintar(); guardar();
  if (!listo) return;
  const o = otro();
  if (!sonando) { soltar(o); viva.p.cueVideoById(marcar(viva, pos, seg, 'suena')); cruce = ENTRA; return colocar(); }
  if (mezclable()) {
    const cargada = !seg && o.i === pos && ['prepara', 'lista'].includes(o.fase);
    if (cargada || oyendose(viva)) {
      if (cargada) o.ultimoAvance = o.inicio = Date.now(); else { if (o === sale) sale = null; cargar(o, pos, seg, 'prepara'); }
      nueva = o; cruce = dura;
      if (o.fase === 'lista') arrancar();
      return colocar();
    }
  }
  soltar(o); cruce = ENTRA; cargar(viva, pos, seg, 'suena'); colocar();
}
// Empieza la mezcla: la nueva sube desde cero y la otra baja.
function arrancar() {
  const d = nueva; nueva = null;
  if (!oyendose(viva)) cruce = Math.min(cruce, .5);
  sale = viva; sale.fase = 'sale'; viva = d;
  Object.assign(d, { fase: 'suena', g: 0, ultimoTiempo: -1, ultimoAvance: Date.now(), arranque: Date.now() });
  volumen(d); d.p.unMute(); d.p.playVideo(); colocar();
}

// Va a cualquier segundo de la sesión, aunque caiga en otra canción.
function ir(seg) {
  seg = Math.min(TOTAL - 5, Math.max(0, seg));
  const i = cancionEn(seg), estado = estadoDe(viva);
  if (i !== pos || nueva || viva.i !== pos || !(estado === 2 || (sonando && (estado === 1 || estado === 3)))) return poner(i, seg - DESDE[i]);
  dentro = seg - DESDE[i];
  Object.assign(viva, { entrada: CANCIONES[i].s + dentro, saltoHasta: Date.now() + 1500, ultimoAvance: Date.now(), ultimoTiempo: -1 });
  viva.p.seekTo(viva.entrada, true); pintar(); guardar();
}

function empezar() {
  sonando = true; fallos = 0; viva.ultimoAvance = viva.inicio = Date.now(); avisar('');
  pintarEstado(); pantallaEncendida();
  if (!listo) return;
  viva.empuje = Date.now() - 600; viva.p.unMute(); viva.p.playVideo(); sale?.p.playVideo();
  preparar();
  // En algunos iPhone el primer toque tiene que ser sobre el propio vídeo.
  setTimeout(() => {
    if (sonando && avisoFijo !== AVISO_ANUNCIO && [-1, 2, 5].includes(estadoDe(viva))) avisar('Toca el vídeo para que empiece a sonar.');
  }, 3500);
}
function parar() {
  sonando = false; pintarEstado(); guardar();
  for (const d of platos) if (d.listo && d.fase !== 'libre') d.p.pauseVideo();
}

// ¿Está ya sonando su canción, y no un anuncio ni la de antes?
const enSuSitio = (d, t) => estadoDe(d) === 1 && d.p.getVideoData?.().video_id === CANCIONES[d.i].id && t > CANCIONES[d.i].s - 4;
// Durante un anuncio el reloj corre pero la canción no ha empezado: se espera, no es un fallo.
function enAnuncio(d, t, ahora) {
  const si = estadoDe(d) === -1 && d.ultimoTiempo >= 0 && t > d.ultimoTiempo && t - d.ultimoTiempo < 1.5 && ahora - d.inicio < ANUNCIO_MAX;
  if (si) { d.ultimoAvance = ahora; fallos = 0; }
  d.ultimoTiempo = t;
  return si;
}

function vigilar() {
  const ahora = Date.now(), dt = Math.min(1, (ahora - vuelta) / 1000); vuelta = ahora;
  if (!listo || !sonando) return;
  const estado = estadoDe(viva);
  // En el móvil, YouTube se pausa al ocultar la app: no es un fallo, se reanuda al volver.
  if (document.hidden && estado === 2) { platos.forEach(d => d.ultimoAvance = ahora); return; }

  const o = otro();
  if (o.fase === 'lista' && o === nueva) return arrancar();
  if (o.fase === 'prepara') {
    const t = o.p.getCurrentTime() || 0;
    if (enSuSitio(o, t)) {
      if (o === nueva) return arrancar();
      o.fase = 'lista'; o.p.pauseVideo();
    } else if (enAnuncio(o, t, ahora)) {
      if (o === nueva && !oyendose(viva)) { colocar(); if (avisoFijo !== AVISO_ANUNCIO) avisar(AVISO_ANUNCIO); }
    } else if (o !== nueva && ahora - o.ultimoAvance > ESPERA) cargar(o, o.i, 0, 'prepara');
  }

  // Con la canción puesta pero sin arrancar (play justo después de cambiarla en pausa), se insiste.
  if (estado === 5 && ahora - viva.empuje > 1000) { viva.empuje = ahora; viva.p.playVideo(); }

  const c = CANCIONES[viva.i], t = viva.p.getCurrentTime() || 0;
  if (enSuSitio(viva, t)) {
    // Justo después de un salto, YouTube aún da la hora de antes durante un momento.
    if (ahora < viva.saltoHasta && Math.abs(t - viva.entrada) > 2) return;
    if (t !== viva.ultimoTiempo) { viva.ultimoTiempo = t; viva.ultimoAvance = ahora; if (!nueva) fallos = 0; }
    const fin = c.e - MEZCLA;
    viva.g = Math.min(1, viva.g + dt / cruce); volumen(viva, mezclable() ? 1 : (fin - t) / SALE);
    if (sale) { sale.g = Math.max(0, sale.g - dt / cruce); volumen(sale); if (!sale.g) soltar(sale); colocar(); }
    if (!nueva) {
      dentro = Math.min(fin - c.s, Math.max(0, t - c.s));
      if (!arrastrando) pintarTiempo();
      if (ahora - guardado > 5000) guardar();
      if (t >= fin) return poner(pos + 1, 0, CRUCE);
      if (dentro > 3) preparar();
    }
  } else if (!nueva && estado === 0) {
    return poner(pos + 1, 0, CRUCE);
  } else if (!nueva && enAnuncio(viva, t, ahora)) {
    if (avisoFijo !== AVISO_ANUNCIO) avisar(AVISO_ANUNCIO);
  } else if (viva.arranque && viva.g < .1 && ahora - viva.arranque > 2500 && [-1, 2, 5].includes(estado)) {
    return unSoloPlato();
  }
  const d = nueva || viva;
  if (ahora - d.ultimoAvance > ESPERA) {
    if (navigator.onLine) fallar(); else { avisar('Sin conexión. En cuanto vuelva internet, sigue sola.'); d.ultimoAvance = ahora - ESPERA + 3000; }
  }
}
// Algunos móviles no dejan que el segundo plato suene sin tocarlo: se sigue en el que ya sonaba.
function unSoloPlato() {
  if (++bloqueos > 1) simple = true;
  const d = viva; viva = otro(); sale = null; soltar(d);
  cruce = ENTRA; cargar(viva, pos, 0, 'suena'); colocar();
}
function fallar() {
  if (++fallos >= 8) { fallos = 0; parar(); return avisar('YouTube no responde. Comprueba el wifi y dale al play.'); }
  poner(pos + 1);
}
function error(d) {
  if (d.i < 0) return;
  malas.add(d.i);
  if (d !== viva && d !== nueva) return soltar(d);
  if (sonando) setTimeout(fallar, 300); else poner(pos + 1);
}

function cambioDeEstado(d, data) {
  if (d !== viva) {
    // El plato que espera no suena por su cuenta.
    if (data === 1 && (d.fase === 'libre' || d.fase === 'lista' || !sonando)) { d.p.pauseVideo(); if (d.fase === 'prepara') d.fase = 'lista'; }
    return;
  }
  if (data === 1) {
    if (avisoFijo) avisar('');
    if (!sonando) { sonando = true; d.p.unMute(); pintarEstado(); pantallaEncendida(); }
  } else if (data === 2) {
    // Pausa hecha tocando el vídeo. Si es porque la app pasó a segundo plano, se reanuda al volver.
    setTimeout(() => {
      if (sonando && d === viva && Date.now() - d.arranque > 3500 && !document.hidden && estadoDe(d) === 2) parar();
    }, 500);
  }
}

async function pantallaEncendida() {
  if (bloqueo && !bloqueo.released) return;
  try { bloqueo = await navigator.wakeLock.request('screen'); } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !sonando) return;
  platos.forEach(d => d.ultimoAvance = Date.now()); pantallaEncendida();
  if (listo) { viva.p.playVideo(); sale?.p.playVideo(); }
});

/* ---------- arranque ---------- */
window.onYouTubeIframeAPIReady = () => {
  for (const d of platos) d.p = new YT.Player(d.el, {
    width: '100%', height: '100%',
    playerVars: { playsinline: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, iv_load_policy: 3, origin: location.origin },
    events: {
      onReady: () => { d.listo = true; if (d === viva) { listo = true; poner(pos, dentro); } else d.p.mute(); },
      onStateChange: ({ data }) => cambioDeEstado(d, data),
      onError: () => error(d),
    },
  });
};

$('linea').max = TOTAL; $('total').textContent = hora(TOTAL);
recuperar(); pintar(); pintarEstado();
$('play').onclick = () => sonando ? parar() : empezar();
$('siguiente').onclick = () => poner(pos + 1);
$('anterior').onclick = () => poner(pos - 1);
$('atras').onclick = () => ir(DESDE[pos] + dentro - SALTO);
$('adelante').onclick = () => ir(DESDE[pos] + dentro + SALTO);
// Mientras se arrastra solo se enseña adónde va; el salto se hace al soltar.
$('linea').oninput = () => { arrastrando = true; const s = +$('linea').value; pintarCancion(cancionEn(s)); pintarTiempo(s); };
$('linea').onchange = () => { arrastrando = false; ir(+$('linea').value); };
$('linea').onpointercancel = () => { arrastrando = false; pintar(); };
$('abrir-lista').onclick = () => {
  pintarLista(); $('lista').showModal();
  $('canciones').querySelector('[aria-current]').scrollIntoView({ block: 'center' });
};
$('cerrar-lista').onclick = () => $('lista').close();
$('canciones').onclick = ev => {
  const b = ev.target.closest('button'); if (!b) return;
  $('lista').close();
  if (!sonando) { sonando = true; fallos = 0; pintarEstado(); pantallaEncendida(); }
  poner(+b.dataset.i);
};
setInterval(vigilar, 100);

const api = document.createElement('script');
api.src = 'https://www.youtube.com/iframe_api';
api.onerror = () => avisar('No se puede cargar YouTube. Comprueba la conexión y recarga.');
document.head.append(api);
