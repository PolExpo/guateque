// Guateque: encadena el mejor trozo de cada canción con el reproductor oficial de YouTube.
// CANCIONES viene de canciones.js: {id, s: inicio, e: fin, t: título, a: artista, y: año, l: "es"|"in"}
const $ = id => document.getElementById(id);
const CLAVE = 'guateque';
const ENTRA = 1.2, SALE = 1.8;            // segundos de fundido
const ESPERA = 30000;                     // si un vídeo no arranca en este tiempo, se salta
const ANUNCIO_MAX = 180000;                // si un anuncio pasa de aquí, se prueba con la siguiente canción
const AVISO_ANUNCIO = 'Anuncio de YouTube. Si sale «Saltar» en el vídeo, tócalo.';
const AVISO_INICIAL = $('aviso').textContent;

const porId = new Map(CANCIONES.map(c => [c.id, c]));
let cola = [], pos = 0;
let reproductor, listo = false;
let sonando = false;                      // lo que quiere el usuario, no lo que hace YouTube
let ultimoAvance = 0, inicio = 0, ultimoTiempo = -1, fallos = 0, volumen = -1, bloqueo = null, avisoFijo = '';

/* ---------- orden ---------- */
const baraja = v => { for (let i = v.length; i > 1;) { const j = Math.random() * i-- | 0; [v[i], v[j]] = [v[j], v[i]]; } return v; };

// Reparte las españolas entre las internacionales de forma pareja y separa las del mismo artista.
// Si al final de la lista no queda forma de separarlas, vuelve a barajar.
function mezclar(recientes = [], intentos = 40) {
  const puesto = [];
  for (const l of ['es', 'in']) {
    const g = baraja(CANCIONES.filter(c => c.l === l));
    g.forEach((c, i) => puesto.push([(i + Math.random()) / g.length, c]));
  }
  const resto = puesto.sort((a, b) => a[0] - b[0]).map(p => p[1]);
  const orden = [], previas = [...recientes];
  while (resto.length) {
    const cerca = previas.slice(-6).map(c => c.a), oidas = orden.length < 30 ? recientes : [];
    let k = resto.findIndex(c => !cerca.includes(c.a) && !oidas.includes(c));
    if (k < 0) { if (intentos) return mezclar(recientes, intentos - 1); k = 0; }
    const [c] = resto.splice(k, 1);
    orden.push(c); previas.push(c);
  }
  return orden;
}

function guardar() {
  try { localStorage.setItem(CLAVE, JSON.stringify({ pos, cola: cola.map(c => c.id) })); } catch {}
}
function recuperar() {
  try {
    const g = JSON.parse(localStorage.getItem(CLAVE));
    const c = g.cola.map(id => porId.get(id)).filter(Boolean);
    if (c.length === CANCIONES.length && c[g.pos]) { cola = c; pos = g.pos; return; }
  } catch {}
  cola = mezclar(); pos = 0;
}

/* ---------- pantalla ---------- */
const COLORES = ['--ocre', '--terracota', '--arcilla', '--musgo'];
$('arco').innerHTML = COLORES.map((c, i) => {
  const r = 169 - i * 22, d = `M${180 - r} 184A${r} ${r} 0 0 1 ${180 + r} 184`;
  return `<path class="fondo" d="${d}" style="stroke:var(${c})"/><path class="hecho" pathLength="1" d="${d}" style="stroke:var(${c})"/>`;
}).join('');
const trazos = document.querySelectorAll('#arco .hecho');
const progreso = p => trazos.forEach(t => t.style.strokeDashoffset = 1 - Math.min(1, Math.max(0, p)));

const siguienteDe = () => cola[(pos + 1) % cola.length];
function pintar() {
  const c = cola[pos];
  $('titulo').textContent = c.t;
  $('artista').textContent = `${c.a}, ${c.y}`;
  document.title = `${c.t} · ${c.a}`;
  pintarAviso();
}
function pintarAviso() {
  $('aviso').textContent = avisoFijo || (sonando ? `Después: ${siguienteDe().t}, ${siguienteDe().a}` : AVISO_INICIAL);
}
function pintarEstado() {
  document.body.classList.toggle('sonando', sonando);
  $('play').setAttribute('aria-label', sonando ? 'Pausa' : 'Reproducir');
  pintarAviso();
}
function avisar(texto) { avisoFijo = texto; pintarAviso(); }

function pintarLista() {
  const min = Math.round(CANCIONES.reduce((n, c) => n + c.e - c.s, 0) / 60);
  $('resumen').textContent = `${cola.length} canciones, ${Math.floor(min / 60)} h ${min % 60} min`;
  $('canciones').replaceChildren(...cola.map((c, i) => {
    const li = document.createElement('li'), b = document.createElement('button');
    const t = document.createElement('b'), a = document.createElement('span'), y = document.createElement('small');
    t.textContent = c.t; a.textContent = c.a; y.textContent = c.y;
    b.append(t, a, y); b.dataset.i = i;
    if (i === pos) b.setAttribute('aria-current', 'true');
    li.append(b); return li;
  }));
}

/* ---------- reproducción ---------- */
function ponerVolumen(v) {
  v = Math.round(Math.min(1, Math.max(0, v)) * 100);
  if (v !== volumen) { volumen = v; reproductor.setVolume(v); }
}

function poner(i) {
  pos = i;
  if (pos >= cola.length) { cola = mezclar(cola.slice(-30)); pos = 0; }
  if (pos < 0) pos = cola.length - 1;
  const c = cola[pos];
  ultimoAvance = inicio = Date.now(); ultimoTiempo = -1;
  if (avisoFijo === AVISO_ANUNCIO) avisoFijo = '';
  progreso(0); pintar(); guardar();
  if (!listo) return;
  const v = { videoId: c.id, startSeconds: c.s, endSeconds: c.e + 2 };
  if (sonando) { ponerVolumen(0); reproductor.loadVideoById(v); } else reproductor.cueVideoById(v);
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
function parar() { sonando = false; pintarEstado(); if (listo) reproductor.pauseVideo(); }

function vigilar() {
  if (!listo || !sonando) return;
  const c = cola[pos], t = reproductor.getCurrentTime?.() || 0, ahora = Date.now(), estado = reproductor.getPlayerState();
  // En el móvil, YouTube se pausa al ocultar la app: no es un fallo, se reanuda al volver.
  if (document.hidden && estado === 2) { ultimoAvance = ahora; return; }
  if (estado === 1 && reproductor.getVideoData?.().video_id === c.id && t > c.s - 4) {
    if (t !== ultimoTiempo) { ultimoTiempo = t; ultimoAvance = ahora; fallos = 0; }
    ponerVolumen(Math.min((t - c.s) / ENTRA + .1, (c.e - t) / SALE));
    progreso((t - c.s) / (c.e - c.s));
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
      onReady: () => { listo = true; poner(pos); },
      onStateChange: cambioDeEstado,
      onError: () => { if (sonando) setTimeout(fallar, 300); else poner(pos + 1); },
    },
  });
};

recuperar(); pintar(); pintarEstado();
$('play').onclick = () => sonando ? parar() : empezar();
$('siguiente').onclick = () => poner(pos + 1);
$('anterior').onclick = () => poner(pos - 1);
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
