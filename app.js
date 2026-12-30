// Guateque: una sola línea de música hecha con el mejor trozo de cada canción, con el reproductor oficial de YouTube.
// CANCIONES viene de canciones.js, ya en el orden de la sesión: {id, s: inicio, e: fin, t: título, a: artista, y: año}
const $ = id => document.getElementById(id);
const CLAVE = 'guateque-sesion';
const ENTRA = 1.2, SALE = 1.8;            // segundos de fundido
const SALTO = 10;                         // botones de atrás y adelante
const ESPERA = 30000;                     // si un vídeo no arranca en este tiempo, se salta
const ANUNCIO_MAX = 180000;               // si un anuncio pasa de aquí, se prueba con la siguiente canción
const AVISO_ANUNCIO = 'Anuncio de YouTube. Si sale «Saltar» en el vídeo, tócalo.';
const AVISO_INICIAL = $('aviso').textContent;

// La sesión: DESDE[i] es el segundo en el que entra cada canción.
const DESDE = []; let TOTAL = 0;
for (const c of CANCIONES) { DESDE.push(TOTAL); TOTAL += c.e - c.s; }
const cancionEn = seg => { let i = CANCIONES.length - 1; while (DESDE[i] > seg) i--; return i; };
const hora = s => `${s / 3600 | 0}:${String((s / 60 | 0) % 60).padStart(2, '0')}:${String(s % 60 | 0).padStart(2, '0')}`;

let pos = 0, dentro = 0;                  // canción actual y segundos que lleva
let reproductor, listo = false;
let sonando = false;                      // lo que quiere el usuario, no lo que hace YouTube
let arrastrando = false, saltoHasta = 0, entrada = 0, guardado = 0;
let ultimoAvance = 0, inicio = 0, ultimoTiempo = -1, fallos = 0, volumen = -1, bloqueo = null, avisoFijo = '';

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
  const p = dentro / (CANCIONES[pos].e - CANCIONES[pos].s);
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

/* ---------- reproducción ---------- */
function ponerVolumen(v) {
  v = Math.round(Math.min(1, Math.max(0, v)) * 100);
  if (v !== volumen) { volumen = v; reproductor.setVolume(v); }
}

function poner(i, seg = 0) {
  pos = (i + CANCIONES.length) % CANCIONES.length; dentro = seg;
  const c = CANCIONES[pos];
  entrada = c.s + seg; saltoHasta = 0;
  ultimoAvance = inicio = Date.now(); ultimoTiempo = -1;
  if (avisoFijo === AVISO_ANUNCIO) avisoFijo = '';
  pintar(); guardar();
  if (!listo) return;
  const v = { videoId: c.id, startSeconds: entrada, endSeconds: c.e + 2 };
  if (sonando) { ponerVolumen(0); reproductor.loadVideoById(v); } else reproductor.cueVideoById(v);
}

// Va a cualquier segundo de la sesión, aunque caiga en otra canción.
function ir(seg) {
  seg = Math.min(TOTAL - 5, Math.max(0, seg));
  const i = cancionEn(seg), estado = listo ? reproductor.getPlayerState() : -1;
  if (i !== pos || !(estado === 2 || (sonando && (estado === 1 || estado === 3)))) return poner(i, seg - DESDE[i]);
  dentro = seg - DESDE[i]; entrada = CANCIONES[i].s + dentro;
  saltoHasta = Date.now() + 1500; ultimoAvance = Date.now(); ultimoTiempo = -1;
  reproductor.seekTo(entrada, true); pintar(); guardar();
}

function empezar() {
  sonando = true; fallos = 0; ultimoAvance = inicio = Date.now(); avisar('');
  pintarEstado(); pantallaEncendida();
  if (!listo) return;
  reproductor.playVideo();
  // En algunos iPhone el primer toque tiene que ser sobre el propio vídeo.
  setTimeout(() => {
    if (sonando && avisoFijo !== AVISO_ANUNCIO && [-1, 2, 5].includes(reproductor.getPlayerState())) avisar('Toca el vídeo para que empiece a sonar.');
  }, 3500);
}
function parar() { sonando = false; pintarEstado(); guardar(); if (listo) reproductor.pauseVideo(); }

function vigilar() {
  if (!listo || !sonando) return;
  const c = CANCIONES[pos], t = reproductor.getCurrentTime?.() || 0, ahora = Date.now(), estado = reproductor.getPlayerState();
  // En el móvil, YouTube se pausa al ocultar la app: no es un fallo, se reanuda al volver.
  if (document.hidden && estado === 2) { ultimoAvance = ahora; return; }
  if (estado === 1 && reproductor.getVideoData?.().video_id === c.id && t > c.s - 4) {
    // Justo después de un salto, YouTube aún da la hora de antes durante un momento.
    if (ahora < saltoHasta && Math.abs(t - entrada) > 2) return;
    if (t !== ultimoTiempo) { ultimoTiempo = t; ultimoAvance = ahora; fallos = 0; }
    ponerVolumen(Math.min((t - entrada) / ENTRA + .1, (c.e - t) / SALE));
    dentro = Math.min(c.e - c.s, Math.max(0, t - c.s));
    if (!arrastrando) pintarTiempo();
    if (ahora - guardado > 5000) guardar();
    if (t >= c.e) return poner(pos + 1);
  } else if (estado === -1) {
    // Durante un anuncio el reloj corre pero la canción no ha empezado: se espera, no es un fallo.
    if (t > ultimoTiempo && t - ultimoTiempo < 1.5 && ultimoTiempo >= 0 && ahora - inicio < ANUNCIO_MAX) {
      ultimoAvance = ahora; fallos = 0;
      if (avisoFijo !== AVISO_ANUNCIO) avisar(AVISO_ANUNCIO);
    }
    ultimoTiempo = t;
  }
  if (ahora - ultimoAvance > ESPERA) {
    if (navigator.onLine) fallar(); else { avisar('Sin conexión. En cuanto vuelva internet, sigue sola.'); ultimoAvance = ahora - ESPERA + 3000; }
  }
}
function fallar() {
  if (++fallos >= 8) { fallos = 0; parar(); return avisar('YouTube no responde. Comprueba el wifi y dale al play.'); }
  poner(pos + 1);
}

function cambioDeEstado({ data }) {
  if (data === 1) {
    if (avisoFijo) avisar('');
    if (!sonando) { sonando = true; pintarEstado(); pantallaEncendida(); }
  } else if (data === 0 && sonando) {
    poner(pos + 1);
  } else if (data === 2) {
    // Pausa hecha tocando el vídeo. Si es porque la app pasó a segundo plano, se reanuda al volver.
    setTimeout(() => {
      if (sonando && !document.hidden && reproductor.getPlayerState() === 2) { sonando = false; pintarEstado(); }
    }, 500);
  }
}

async function pantallaEncendida() {
  if (bloqueo && !bloqueo.released) return;
  try { bloqueo = await navigator.wakeLock.request('screen'); } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !sonando) return;
  ultimoAvance = Date.now(); pantallaEncendida();
  if (listo) reproductor.playVideo();
});

/* ---------- arranque ---------- */
window.onYouTubeIframeAPIReady = () => {
  reproductor = new YT.Player('video', {
    width: '100%', height: '100%',
    playerVars: { playsinline: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, iv_load_policy: 3, origin: location.origin },
    events: {
      onReady: () => { listo = true; poner(pos, dentro); },
      onStateChange: cambioDeEstado,
      onError: () => { if (sonando) setTimeout(fallar, 300); else poner(pos + 1); },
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
setInterval(vigilar, 250);

const api = document.createElement('script');
api.src = 'https://www.youtube.com/iframe_api';
api.onerror = () => avisar('No se puede cargar YouTube. Comprueba la conexión y recarga.');
document.head.append(api);
