/* ════════════════════════════════════════════════════════════════════════
 *  NOVENAS MUNDIALISTAS 2026 · app.js  (v1.2 · votantes por identidad)
 *  Vanilla JS · Supabase JS v2 (solo RPC) · html2canvas · jsPDF · confetti
 * ════════════════════════════════════════════════════════════════════════ */
'use strict';

/* ───────────────────────── 1. CONFIGURACIÓN ─────────────────────────
 * La clave "publishable" es PÚBLICA por diseño: la seguridad real vive en
 * RLS + funciones RPC del schema.sql.
 * ⛔ NUNCA pegues aquí la clave secret / service_role.
 */
const SUPABASE_URL = 'https://hysiuicfkdczexhdeziz.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_jzTN4_yx_-pMtmDODV-fKQ_kd1R050t'; // 👉 conserva tu sb_publishable_… actual

/* Solo para la UI (cuenta regresiva). El candado real lo aplica el servidor. */
const GALA_MS = Date.parse('2026-12-24T21:00:00-05:00');
const POLL_PUBLICO_MS = 30000;
const POLL_ADMIN_MS = 10000;
const LS_VOTOS = 'nm26:votos:v2'; // { [novenaId]: [participanteIds que votaron desde este dispositivo] }
const SS_ADMIN = 'nm26:admin';    // contraseña admin solo durante la sesión de la pestaña

/* Catálogo para autocompletar país + bandera en el panel admin. */
const ENG = '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}';
const SCO = '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}';
const PAISES = [
  ['Alemania','DE'],['Arabia Saudita','SA'],['Argelia','DZ'],['Argentina','AR'],['Australia','AU'],
  ['Austria','AT'],['Bélgica','BE'],['Bolivia','BO'],['Brasil','BR'],['Cabo Verde','CV'],['Canadá','CA'],
  ['Catar','QA'],['Chile','CL'],['China','CN'],['Colombia','CO'],['Corea del Sur','KR'],
  ['Costa de Marfil','CI'],['Costa Rica','CR'],['Croacia','HR'],['Cuba','CU'],['Curazao','CW'],
  ['Dinamarca','DK'],['Ecuador','EC'],['Egipto','EG'],['El Salvador','SV'],['Escocia',SCO],['España','ES'],
  ['Estados Unidos','US'],['Filipinas','PH'],['Francia','FR'],['Ghana','GH'],['Grecia','GR'],
  ['Guatemala','GT'],['Haití','HT'],['Honduras','HN'],['India','IN'],['Inglaterra',ENG],['Irán','IR'],
  ['Irlanda','IE'],['Italia','IT'],['Jamaica','JM'],['Japón','JP'],['Jordania','JO'],['Líbano','LB'],
  ['Marruecos','MA'],['México','MX'],['Nigeria','NG'],['Noruega','NO'],['Nueva Zelanda','NZ'],
  ['Países Bajos','NL'],['Panamá','PA'],['Paraguay','PY'],['Perú','PE'],['Polonia','PL'],
  ['Portugal','PT'],['Puerto Rico','PR'],['Reino Unido','GB'],['República Dominicana','DO'],
  ['Senegal','SN'],['Sudáfrica','ZA'],['Suecia','SE'],['Suiza','CH'],['Tailandia','TH'],['Túnez','TN'],
  ['Turquía','TR'],['Ucrania','UA'],['Uruguay','UY'],['Uzbekistán','UZ'],['Venezuela','VE'],['Vietnam','VN'],
];

/* Códigos de error devueltos por las RPC → mensajes humanos. */
const ERRORES = {
  NOVENA_INEXISTENTE: 'Esa novena no existe.',
  GALA_SIN_VOTACION: 'La Gran Gala no se vota: ¡es la noche de premiación!',
  VOTACION_CERRADA: 'La urna de esta noche está cerrada. Espera a que el anfitrión la abra.',
  URNA_SELLADA: 'Las urnas ya se sellaron para la Gala.',
  DEMASIADOS_INTENTOS: 'Demasiados PIN incorrectos. Espera unos minutos o pide al admin un PIN nuevo.',
  PIN_INCORRECTO: 'PIN incorrecto. Pídeselo al anfitrión.',
  PIN_FORMATO: 'El PIN debe tener exactamente 4 dígitos.',
  PIN_REQUERIDO: 'Define un PIN de 4 dígitos antes de abrir la votación.',
  PARTICIPANTE_INVALIDO: 'Selecciona tu nombre de la lista.',
  PARTICIPANTE_EXISTE: 'Esa persona ya está en la lista.',
  PARTICIPANTE_INEXISTENTE: 'Esa persona ya no está en la lista.',
  NOMBRE_INVALIDO: 'El nombre debe tener entre 2 y 40 caracteres.',
  ES_ANFITRION: 'Los anfitriones no pueden calificar su propia novena. 😉',
  PUNTAJE_INVALIDO: 'Califica ambas categorías entre 1.0 y 5.0 estrellas.',
  COMENTARIO_LARGO: 'El comentario admite máximo 280 caracteres.',
  YA_VOTO: 'Esta persona ya votó por esta novena.',
  RESULTADOS_SELLADOS: 'Los resultados siguen sellados hasta el 24 a las 9:00 PM.',
  CLAVE_INVALIDA: 'Contraseña incorrecta.',
  BLOQUEADO: 'Demasiados intentos fallidos. Espera 15 minutos.',
  PAIS_REQUERIDO: 'Escribe el país antes de revelarlo.',
  PAIS_LARGO: 'El nombre del país es demasiado largo.',
  BANDERA_LARGA: 'La bandera debe ser un solo emoji.',
  VOTO_INEXISTENTE: 'Ese voto ya no existe.',
};

/* ───────────────────────── 2. ESTADO ───────────────────────── */
const configurado = () => !SUPABASE_URL.includes('TU_SUPABASE') && !SUPABASE_ANON_KEY.includes('TU_SUPABASE');
const sb = configurado() && window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

let adminGuardado = null;
try { adminGuardado = sessionStorage.getItem(SS_ADMIN); } catch { /* modo privado */ }

const state = {
  novenas: [], participantes: [], hoy: null, offset: 0,
  gala: false, cargandoGala: false, galaDisparada: false, timerGala: null,
  resultados: null, votoId: null,
  admin: adminGuardado, timerAdmin: null,
};
const ratings = {};

/* ───────────────────────── 3. UTILIDADES ───────────────────────── */
const $ = (sel, root = document) => root.querySelector(sel);

/** Escapa HTML. Cualquier texto que venga de la BD o del usuario pasa por aquí (anti-XSS). */
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Registra errores de tareas asíncronas lanzadas en segundo plano. */
const logError = (err) => console.error('[Novenas]', err);

const ahora = () => Date.now() + state.offset;
const normalizar = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');

/** "IT" → 🇮🇹 ; si ya es un emoji lo devuelve tal cual. */
function banderaDe(codigo) {
  if (!/^[A-Z]{2}$/.test(codigo || '')) return codigo || '';
  return String.fromCodePoint(...[...codigo].map((ch) => 0x1f1e6 + ch.codePointAt(0) - 65));
}

/** Postgres devuelve microsegundos; Safari solo tolera milisegundos. */
const parseTs = (s) => Date.parse(String(s).replace(/(\.\d{3})\d+/, '$1'));

const fechaFmt = (iso, opts) => {
  const t = new Intl.DateTimeFormat('es-CO', { ...opts, timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const fechaCorta = (iso) => fechaFmt(iso, { weekday: 'short', day: 'numeric', month: 'short' });
const fechaLarga = (iso) => fechaFmt(iso, { weekday: 'long', day: 'numeric', month: 'long' });
const fmt = (x, d = 2) => (x === null || x === undefined ? '—' : Number(x).toFixed(d));
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;

/* Emojis, indicadores regionales (banderas), selector de variación, ZWJ y etiquetas. */
const EMOJI_RE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u{FE0F}|\u{200D}|[\u{E0020}-\u{E007F}]/gu;
const sinEmoji = (s) => String(s ?? '').replace(EMOJI_RE, '').replace(/\s+/g, ' ').trim();

const temaPublico = (n) => (n.revelado && n.pais ? `${esc(n.bandera || '🌍')} ${esc(n.pais)}` : null);
const reducirMovimiento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Identidad de votantes */
const nombreParticipante = (id) => state.participantes.find((p) => p.id === id)?.nombre;
const nombresDe = (ids) => ids.map((id) => nombreParticipante(id)).filter(Boolean);
const esAnfitrionDe = (n, participanteId) => (n.anfitriones_ids || []).includes(participanteId);

let toastTimer;
function toast(msg, tipo = 'ok') {
  const el = $('#toast');
  (document.querySelector('dialog[open]') || document.body).appendChild(el); // visible sobre modales
  el.textContent = msg;
  el.className = `toast visible ${tipo === 'error' ? 'error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visible'), 3800);
}

function lanzarConfeti() {
  if (typeof confetti !== 'function' || reducirMovimiento()) return;
  const colors = ['#1B4332', '#9B2226', '#D4A373', '#FAF7F2'];
  confetti({ particleCount: 130, spread: 80, origin: { y: 0.7 }, colors, zIndex: 9999 });
  setTimeout(() => confetti({ particleCount: 70, spread: 110, origin: { y: 0.6 }, colors, zIndex: 9999 }), 250);
}

/* ───────────────────────── 4. API (solo RPC) ───────────────────────── */
async function rpc(fn, params = {}) {
  if (!sb) throw new Error('La app aún no está conectada a Supabase.');
  const { data, error } = await sb.rpc(fn, params);
  if (error) {
    console.error(`[rpc:${fn}]`, error);
    throw new Error('No se pudo conectar con el servidor. Revisa tu internet e intenta de nuevo.');
  }
  return data;
}
const msgError = (code) => ERRORES[code] || 'Ocurrió un error inesperado.';

/* localStorage: IDs de quienes ya votaron desde este dispositivo (complementa el índice único en BD). */
function votosLocales() {
  try { return JSON.parse(localStorage.getItem(LS_VOTOS)) || {}; } catch { return {}; }
}
const votantesLocales = (novenaId) => (votosLocales()[novenaId] || []).filter((x) => Number.isInteger(x));
const yaVotoLocal = (novenaId, participanteId) => votantesLocales(novenaId).includes(participanteId);
function guardarVotoLocal(novenaId, participanteId) {
  const v = votosLocales();
  const lista = v[novenaId] || [];
  if (!lista.includes(participanteId)) v[novenaId] = [...lista, participanteId];
  try { localStorage.setItem(LS_VOTOS, JSON.stringify(v)); } catch { /* sin espacio / modo privado */ }
}

const mejor = (lista, k) => [...lista].sort((a, b) => b[k] - a[k] || b.votos - a.votos)[0] || null;

/* ───────────────────────── 5. VISTA PÚBLICA ───────────────────────── */
async function cargarPublico() {
  if (state.gala || !sb) return;
  try {
    const d = await rpc('obtener_novenas');
    state.offset = parseTs(d.ahora) - Date.now();
    state.hoy = d.hoy;
    state.novenas = d.novenas;
    state.participantes = d.participantes || [];
    renderParticipantes();
    if (d.gala_abierta) {
      await activarGala();
      return;
    }
    renderHoy();
    renderPasaporte();
  } catch (e) {
    if (!state.novenas.length) {
      $('#hoy').innerHTML = `<div class="card text-center"><p class="font-semibold">${esc(e.message)}</p>
        <button class="btn-sec mt-4" type="button" onclick="location.reload()">Reintentar</button></div>`;
    }
  }
}

/** Destacada = novena con urna abierta (aunque ya sea pasada la medianoche) o la de hoy. */
function novenaDestacada() {
  const abiertas = state.novenas.filter((n) => n.votacion_abierta && !n.es_gala);
  return abiertas.at(-1) || state.novenas.find((n) => n.fecha === state.hoy) || null;
}

/* --- Tarjeta destacada --- */
function htmlSinNovena() {
  const antes = state.novenas[0] && state.hoy < state.novenas[0].fecha;
  const eyebrow = antes ? 'Muy pronto' : 'Gracias por participar';
  const titulo = antes ? 'La primera novena es el miércoles 16 de diciembre' : 'Nos vemos en la Gran Gala 🏆';
  return `<article class="card card-hoy text-center">
      <p class="eyebrow text-carmesi">${eyebrow}</p>
      <h2 class="font-display text-2xl font-bold mt-2">${titulo}</h2>
    </article>`;
}

function textoEstadoUrna(n) {
  if (n.votacion_abierta) return `🗳️ Urna abierta · ${plural(n.total_votos, 'voto', 'votos')} sellados`;
  return '🔒 La urna se abre cuando termine la novena y el anfitrión revele el PIN.';
}

function htmlVotantesLocales(novenaId) {
  const nombres = nombresDe(votantesLocales(novenaId));
  if (!nombres.length) return '';
  return `<p class="mt-1 text-center text-xs font-semibold text-pino/70">✓ Desde este dispositivo votó: ${esc(nombres.join(', '))}</p>`;
}

function htmlAccionHoy(n, esHoy) {
  if (n.es_gala) {
    return '<p class="mt-6 text-center text-sm font-semibold text-carmesi">Esta noche no se vota: ¡se premia! Los resultados se abren a las 9:00 PM.</p>';
  }
  const label = esHoy ? 'Calificar Novena de Hoy' : `Calificar novena de ${esc(n.anfitrion)}`;
  const disabled = n.votacion_abierta ? '' : 'disabled';
  return `<button type="button" class="btn-primario w-full mt-6 text-base" data-votar="${n.id}" ${disabled}>⭐ ${label}</button>
    <p class="mt-3 text-center text-xs text-pino/60">${textoEstadoUrna(n)}</p>
    ${htmlVotantesLocales(n.id)}`;
}

function renderHoy() {
  const el = $('#hoy');
  const n = novenaDestacada();
  if (!n) {
    el.innerHTML = htmlSinNovena();
    return;
  }

  const esHoy = n.fecha === state.hoy;
  const tema = n.es_gala ? '🏆 Gran Gala de Premiación' : temaPublico(n) || 'País Sorpresa por descubrir 🌍';
  const chipClase = n.votacion_abierta ? 'chip-verde' : 'chip-rojo';
  const chipTexto = esHoy ? 'Hoy' : 'Urna abierta';
  const rol = n.es_gala || (n.anfitriones_ids || []).length > 1 ? 'Anfitriones' : 'Anfitrión';
  const temaClase = n.revelado || n.es_gala ? 'tema-revelado' : '';

  el.innerHTML = `<article class="card card-hoy" style="animation:fadeUp .5s ease both">
    <div class="flex items-center justify-between gap-3">
      <span class="chip ${chipClase}">${chipTexto} · Noche ${n.id}</span>
      <span class="text-xs font-semibold text-pino/60">${esc(fechaLarga(n.fecha))}</span>
    </div>
    <p class="mt-5 eyebrow text-pino/55">${rol}</p>
    <h2 class="font-display text-3xl sm:text-4xl font-bold leading-tight">${esc(n.anfitrion)}</h2>
    <p class="tema mt-4 ${temaClase}">${tema}</p>
    ${htmlAccionHoy(n, esHoy)}
  </article>`;
}

/* --- Pasaporte --- */
function estadoDe(n) {
  if (n.es_gala) return 'gala';
  if (n.fecha > state.hoy) return 'futuro';
  if (n.fecha === state.hoy) return 'hoy';
  return 'pasado';
}

function temaYSello(n, estado) {
  if (estado === 'gala') {
    return { tema: '🏆 Gran Gala de Resultados', sello: '<span class="sello sello-dorado">24 Dic · 9:00 PM</span>' };
  }
  if (estado === 'futuro') {
    return { tema: 'Temática Secreta 🔒', sello: '' };
  }
  if (estado === 'hoy') {
    return { tema: temaPublico(n) || 'País Sorpresa 🌍', sello: '<span class="sello sello-verde">Hoy</span>' };
  }
  return { tema: temaPublico(n) || 'País sin revelar', sello: '<span class="sello">Votos Sellados hasta el 24 🔒</span>' };
}

function tarjetaPasaporte(n, i) {
  const estado = estadoDe(n);
  const { tema, sello } = temaYSello(n, estado);
  const abierta = n.votacion_abierta && !n.es_gala;
  const claseAbierta = abierta ? 'urna-abierta' : '';
  const votos = !n.es_gala && estado !== 'futuro' ? `<p class="votos-mini">🗳️ ${plural(n.total_votos, 'voto', 'votos')}</p>` : '';
  const boton = abierta ? `<button type="button" class="btn-mini" data-votar="${n.id}">Votar ahora</button>` : '';

  return `<article class="pasaporte-card estado-${estado} ${claseAbierta}" style="animation-delay:${i * 45}ms">
    <div class="flex items-center justify-between gap-1">
      <span class="dia">Noche ${n.id}</span><span class="fecha">${esc(fechaCorta(n.fecha))}</span>
    </div>
    <h3 class="anfitrion">${esc(n.anfitrion)}</h3>
    <p class="tema-mini">${tema}</p>
    ${votos}${sello}${boton}
  </article>`;
}

function renderPasaporte() {
  $('#pasaporte').innerHTML = state.novenas.map((n, i) => tarjetaPasaporte(n, i)).join('');
}

/* Cuenta regresiva (usa el reloj del servidor corregido por offset). */
function tick() {
  const diff = GALA_MS - ahora();
  const set = (k, v) => { $(`[data-cd="${k}"]`).textContent = String(v).padStart(2, '0'); };

  if (diff <= 0) {
    ['d', 'h', 'm', 's'].forEach((k) => set(k, 0));
    $('#countdown-label').textContent = '¡Llegó la Gran Gala! 🏆';
    if (!state.galaDisparada) {
      state.galaDisparada = true;
      activarGala().catch(logError);
    }
    return;
  }
  const s = Math.floor(diff / 1000);
  set('d', Math.floor(s / 86400));
  set('h', Math.floor((s % 86400) / 3600));
  set('m', Math.floor((s % 3600) / 60));
  set('s', s % 60);
}

/* ───────────────────────── 6. BOLETA DE VOTACIÓN ───────────────────────── */

/** Componente de estrellas 1.0–5.0 en pasos de 0.5 (táctil, mouse y teclado). */
function crearRating(root) {
  let valor = 0;
  const out = document.getElementById(root.dataset.output);
  root.tabIndex = 0;
  root.setAttribute('role', 'slider');
  root.setAttribute('aria-label', root.dataset.label);
  root.setAttribute('aria-valuemin', '1');
  root.setAttribute('aria-valuemax', '5');

  const stars = Array.from({ length: 5 }, (_, i) => {
    const s = document.createElement('span');
    s.className = 'star';
    s.dataset.i = i;
    s.innerHTML = '<span class="star-fill"></span>';
    root.appendChild(s);
    return s;
  });

  const pintar = (v) => stars.forEach((s, i) => s.style.setProperty('--fill', `${Math.max(0, Math.min(1, v - i)) * 100}%`));
  const set = (v) => {
    valor = Math.max(1, Math.min(5, Math.round(v * 2) / 2));
    pintar(valor);
    out.textContent = valor.toFixed(1);
    root.setAttribute('aria-valuenow', valor);
    root.setAttribute('aria-valuetext', `${valor.toFixed(1)} de 5 estrellas`);
    root.classList.add('pop');
    setTimeout(() => root.classList.remove('pop'), 220);
  };
  const desdeEvento = (e) => {
    const s = e.target.closest('.star');
    if (!s) return null;
    const r = s.getBoundingClientRect();
    return Number(s.dataset.i) + (e.clientX - r.left < r.width / 2 ? 0.5 : 1);
  };
  const PASOS = { ArrowRight: 0.5, ArrowUp: 0.5, ArrowLeft: -0.5, ArrowDown: -0.5 };

  root.addEventListener('click', (e) => { const v = desdeEvento(e); if (v) set(v); });
  root.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const v = desdeEvento(e);
    if (v) pintar(Math.max(1, v));
  });
  root.addEventListener('pointerleave', () => pintar(valor));
  root.addEventListener('keydown', (e) => {
    if (e.key in PASOS) { e.preventDefault(); set(valor ? valor + PASOS[e.key] : 1); }
    else if (e.key === 'Home') { e.preventDefault(); set(1); }
    else if (e.key === 'End') { e.preventDefault(); set(5); }
  });

  return {
    get: () => valor,
    reset: () => { valor = 0; pintar(0); out.textContent = '—'; root.setAttribute('aria-valuenow', '0'); },
  };
}

const novenaActual = () => state.novenas.find((n) => n.id === state.votoId);

/** Opción del selector: anfitriones de la noche y quienes ya votaron aquí quedan deshabilitados. */
function opcionVotante(n, p) {
  let sufijo = '';
  if (esAnfitrionDe(n, p.id)) sufijo = ' · anfitrión 🏠';
  else if (yaVotoLocal(n.id, p.id)) sufijo = ' · ya votó ✓';
  const disabled = sufijo ? 'disabled' : '';
  return `<option value="${p.id}" ${disabled}>${esc(p.nombre)}${sufijo}</option>`;
}

function abrirVoto(id) {
  const n = state.novenas.find((x) => x.id === id);
  if (!n || n.es_gala || !n.votacion_abierta) {
    toast(msgError(n?.es_gala ? 'GALA_SIN_VOTACION' : 'VOTACION_CERRADA'), 'error');
    return;
  }

  state.votoId = id;
  $('#form-voto').reset();
  ratings.comida.reset();
  ratings.ambientacion.reset();
  $('#voto-contador').textContent = '0/280';
  $('#voto-error').classList.add('hidden');
  $('#btn-enviar-voto').disabled = false;

  $('#voto-encabezado').innerHTML = `
    <p class="eyebrow text-carmesi">Noche ${n.id} · ${esc(fechaLarga(n.fecha))}</p>
    <h3 id="voto-titulo" class="font-display text-2xl font-bold leading-tight mt-1">Novena de ${esc(n.anfitrion)}</h3>
    <p class="text-sm font-semibold mt-1">${temaPublico(n) || 'País Sorpresa 🌍'}</p>`;

  const opciones = state.participantes.map((p) => opcionVotante(n, p)).join('');
  $('#voto-participante').innerHTML = `<option value="" selected disabled>Selecciona tu nombre…</option>${opciones}`;

  revisarDispositivo(n);
  $('#modal-voto').showModal();
  setTimeout(() => $('#voto-participante').focus(), 60);
}

/** Aviso informativo si desde este dispositivo ya votó otra persona. */
function revisarDispositivo(n) {
  const nombres = nombresDe(votantesLocales(n.id));
  const aviso = $('#voto-aviso');
  const msg = nombres.length ? `Desde este dispositivo ya votó: ${nombres.join(', ')}. Continúa solo si eres otra persona.` : '';
  aviso.textContent = msg;
  aviso.className = `aviso mt-3 aviso-info ${msg ? '' : 'hidden'}`;
}

/** Muestra el error y lo sacude con Web Animations API (sin forzar reflow). */
function mostrarErrorVoto(msg) {
  const el = $('#voto-error');
  el.textContent = msg;
  el.classList.remove('hidden');
  if (!reducirMovimiento() && typeof el.animate === 'function') {
    el.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(0)' }],
      { duration: 350, easing: 'ease' },
    );
  }
}

async function enviarVoto(e) {
  e.preventDefault();
  const n = novenaActual();
  if (!n) return;

  const participanteId = Number($('#voto-participante').value);
  const pin = $('#voto-pin').value.trim();
  const comida = ratings.comida.get();
  const ambientacion = ratings.ambientacion.get();
  const comentario = $('#voto-comentario').value.trim();

  // Validación en el cliente solo por UX: el servidor valida cada campo de nuevo.
  if (!Number.isInteger(participanteId) || participanteId <= 0) return mostrarErrorVoto(ERRORES.PARTICIPANTE_INVALIDO);
  if (esAnfitrionDe(n, participanteId)) return mostrarErrorVoto(ERRORES.ES_ANFITRION);
  if (yaVotoLocal(n.id, participanteId)) return mostrarErrorVoto(ERRORES.YA_VOTO);
  if (!/^\d{4}$/.test(pin)) return mostrarErrorVoto(ERRORES.PIN_FORMATO);
  if (!comida || !ambientacion) return mostrarErrorVoto(ERRORES.PUNTAJE_INVALIDO);

  const btn = $('#btn-enviar-voto');
  btn.classList.add('cargando');
  btn.textContent = 'Sellando voto…';
  try {
    const r = await rpc('emitir_voto', {
      p_novena_id: n.id, p_pin: pin, p_participante_id: participanteId,
      p_comida: comida, p_ambientacion: ambientacion,
      p_comentario: comentario || null,
    });
    if (!r.ok) {
      if (r.error === 'YA_VOTO') guardarVotoLocal(n.id, participanteId);
      return mostrarErrorVoto(msgError(r.error));
    }
    guardarVotoLocal(n.id, participanteId);
    $('#modal-voto').close();
    lanzarConfeti();
    toast(`¡Voto de ${nombreParticipante(participanteId) || 'la familia'} sellado! 🗳️`);
    cargarPublico().catch(logError);
  } catch (err) {
    mostrarErrorVoto(err.message);
  } finally {
    btn.classList.remove('cargando');
    btn.textContent = 'Sellar mi voto 🗳️';
  }
}

/* ───────────────────────── 7. PANEL ADMIN ───────────────────────── */
function abrirAdmin() {
  $('#modal-admin').showModal();
  if (state.admin) cargarAdmin(true).catch(logError);
  else mostrarLogin();
}

function mostrarLogin(error = '') {
  detenerPollAdmin();
  $('#form-login').classList.remove('hidden');
  $('#admin-panel').classList.add('hidden');
  $('#login-error').textContent = error;
  $('#login-error').classList.toggle('hidden', !error);
  setTimeout(() => $('#admin-clave').focus(), 60);
}

async function loginAdmin(e) {
  e.preventDefault();
  const clave = $('#admin-clave').value;
  if (clave.length < 8) return mostrarLogin('La contraseña tiene mínimo 8 caracteres.');
  try {
    const r = await rpc('admin_login', { p_clave: clave });
    if (!r.ok) return mostrarLogin(msgError(r.error));
    state.admin = clave;
    try { sessionStorage.setItem(SS_ADMIN, clave); } catch { /* modo privado */ }
    $('#admin-clave').value = '';
    await cargarAdmin(true);
  } catch (err) {
    mostrarLogin(err.message);
  }
}

function salirAdmin() {
  state.admin = null;
  try { sessionStorage.removeItem(SS_ADMIN); } catch { /* sin acceso a storage */ }
  mostrarLogin();
}

async function cargarAdmin(completo) {
  try {
    const r = await rpc('admin_panel', { p_clave: state.admin });
    if (!r.ok) {
      salirAdmin();
      mostrarLogin(msgError(r.error));
      return;
    }
    if (completo) {
      $('#form-login').classList.add('hidden');
      $('#admin-panel').classList.remove('hidden');
      renderAdmin(r.novenas, r.gala_abierta);
      renderParticipantes();
      iniciarPollAdmin();
    } else {
      actualizarMonitor(r.novenas);
    }
  } catch (err) {
    toast(err.message, 'error');
  }
}

function iniciarPollAdmin() {
  detenerPollAdmin();
  state.timerAdmin = setInterval(() => {
    if (!document.hidden) cargarAdmin(false).catch(logError);
  }, POLL_ADMIN_MS);
}
function detenerPollAdmin() { clearInterval(state.timerAdmin); state.timerAdmin = null; }

/* --- Monitor ciego --- */
function htmlVotantes(votantes) {
  if (!votantes.length) return '<li class="text-xs text-pino/50">Aún nadie ha votado.</li>';
  return votantes.map((v) => `<li class="chip chip-voto">${esc(v.nombre)}
      <button type="button" data-borrar-voto="${v.id}" data-nombre="${esc(v.nombre)}" aria-label="Anular voto de ${esc(v.nombre)}">×</button></li>`).join('');
}

function htmlPendientes(pendientes) {
  if (!pendientes.length) return '<p class="mt-3 text-xs font-semibold text-pino/70">✓ Votaron todos los participantes.</p>';
  const chips = pendientes.map((p) => `<li class="chip chip-pend">${esc(p)}</li>`).join('');
  return `<p class="mt-3 text-[11px] font-semibold uppercase tracking-wider text-pino/55">Pendientes (${pendientes.length})</p>
    <ul class="mt-1 flex flex-wrap gap-1.5">${chips}</ul>`;
}

function monitorHTML(n) {
  const votaron = new Set(n.votantes.map((v) => v.participante_id));
  const pendientes = state.participantes
    .filter((p) => !esAnfitrionDe(n, p.id) && !votaron.has(p.id))
    .map((p) => p.nombre);
  return `<div class="flex items-center justify-between gap-2">
      <p class="font-bold">🗳️ ${plural(n.total_votos, 'voto', 'votos')}</p>
      <p class="text-[11px] text-pino/55">Monitor ciego · sin puntajes</p>
    </div>
    <ul class="mt-2 flex flex-wrap gap-1.5">${htmlVotantes(n.votantes)}</ul>
    ${htmlPendientes(pendientes)}`;
}

function tarjetaAdminGala(n) {
  return `<article class="admin-card" data-id="${n.id}">
    <p class="eyebrow text-dorado">Noche ${n.id} · ${esc(fechaCorta(n.fecha))}</p>
    <h4 class="font-display text-xl font-bold">${esc(n.anfitrion)} · Gran Gala 🏆</h4>
    <p class="text-sm text-pino/70 mt-1">Sin votación. Los resultados se abren solos el 24 a las 9:00 PM (hora Colombia).</p>
  </article>`;
}

function tarjetaAdmin(n, galaAbierta) {
  if (n.es_gala) return tarjetaAdminGala(n);
  const chipClase = n.votacion_abierta ? 'chip-verde' : 'chip-gris';
  const chipTexto = n.votacion_abierta ? 'Urna abierta' : 'Urna cerrada';
  const revelado = n.revelado ? 'checked' : '';
  const abierta = n.votacion_abierta ? 'checked' : '';
  const bloqueo = galaAbierta ? 'disabled' : '';

  return `<article class="admin-card" data-id="${n.id}">
    <header class="flex items-start justify-between gap-2">
      <div>
        <p class="eyebrow text-dorado">Noche ${n.id} · ${esc(fechaCorta(n.fecha))}</p>
        <h4 class="font-display text-xl font-bold leading-tight">${esc(n.anfitrion)}</h4>
      </div>
      <span class="chip ${chipClase}" data-estado>${chipTexto}</span>
    </header>

    <div class="grid grid-cols-[1fr_5rem] gap-2 mt-3">
      <label class="campo"><span>País temático</span>
        <input class="input" data-f="pais" list="lista-paises" maxlength="60" value="${esc(n.pais || '')}" placeholder="Ej. Italia" /></label>
      <label class="campo"><span>Bandera</span>
        <input class="input text-center text-xl" data-f="bandera" maxlength="16" value="${esc(n.bandera || '')}" placeholder="🏳️" /></label>
    </div>

    <label class="campo mt-2"><span>PIN de la noche</span>
      <div class="flex gap-2">
        <input class="input font-mono text-center tracking-[.4em]" data-f="pin" inputmode="numeric" maxlength="4" value="${esc(n.pin || '')}" placeholder="0000" />
        <button type="button" class="btn-sec" data-accion="pin-aleatorio" aria-label="Generar PIN aleatorio">🎲</button>
      </div>
    </label>

    <div class="mt-3 space-y-2">
      <label class="switch-row"><span>🌍 Revelar país al público</span>
        <input type="checkbox" class="switch" data-f="revelado" ${revelado} /></label>
      <label class="switch-row"><span>🗳️ Abrir votación</span>
        <input type="checkbox" class="switch" data-f="abierta" ${abierta} ${bloqueo} /></label>
    </div>

    <button type="button" class="btn-primario w-full mt-3" data-accion="guardar">Guardar país y PIN</button>
    <div class="monitor mt-4" data-monitor>${monitorHTML(n)}</div>
  </article>`;
}

function renderAdmin(novenas, galaAbierta) {
  $('#admin-dias').innerHTML = novenas.map((n) => tarjetaAdmin(n, galaAbierta)).join('');
}

/** Refresco periódico: solo monitor y estado, sin pisar lo que el admin está escribiendo. */
function actualizarMonitor(novenas) {
  novenas.filter((n) => !n.es_gala).forEach((n) => {
    const card = $(`.admin-card[data-id="${n.id}"]`);
    if (!card) return;
    card.querySelector('[data-monitor]').innerHTML = monitorHTML(n);
    const chip = card.querySelector('[data-estado]');
    chip.textContent = n.votacion_abierta ? 'Urna abierta' : 'Urna cerrada';
    chip.className = `chip ${n.votacion_abierta ? 'chip-verde' : 'chip-gris'}`;
  });
}

function revertirSwitch(sw) {
  if (sw) sw.checked = !sw.checked;
}

async function guardarNovena(card, switchCambiado = null) {
  const f = (k) => card.querySelector(`[data-f="${k}"]`);
  const pin = f('pin').value.trim();
  if (pin && !/^\d{4}$/.test(pin)) {
    revertirSwitch(switchCambiado);
    toast(ERRORES.PIN_FORMATO, 'error');
    return;
  }

  card.classList.add('guardando');
  try {
    const r = await rpc('admin_actualizar_novena', {
      p_clave: state.admin,
      p_novena_id: Number(card.dataset.id),
      p_pais: f('pais').value,
      p_bandera: f('bandera').value,
      p_pin: pin || null,
      p_revelado: f('revelado').checked,
      p_votacion_abierta: f('abierta').checked,
    });
    if (!r.ok) {
      revertirSwitch(switchCambiado);
      if (r.error === 'CLAVE_INVALIDA' || r.error === 'BLOQUEADO') {
        salirAdmin();
        mostrarLogin(msgError(r.error));
        return;
      }
      toast(msgError(r.error), 'error');
      return;
    }
    toast('Cambios guardados ✓');
    await Promise.all([cargarAdmin(false), cargarPublico()]);
  } catch (err) {
    revertirSwitch(switchCambiado);
    toast(err.message, 'error');
  } finally {
    card.classList.remove('guardando');
  }
}

async function anularVoto(id, nombre) {
  if (!confirm(`¿Anular el voto de "${nombre}"? Esta acción no se puede deshacer.`)) return;
  try {
    const r = await rpc('admin_eliminar_voto', { p_clave: state.admin, p_voto_id: id });
    if (!r.ok) {
      toast(msgError(r.error), 'error');
      return;
    }
    toast('Voto anulado.');
    await Promise.all([cargarAdmin(false), cargarPublico()]);
  } catch (err) {
    toast(err.message, 'error');
  }
}

const pinAleatorio = () => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(a[0] % 10000).padStart(4, '0');
};

/* --- Participantes --- */
function htmlParticipantes(lista) {
  if (!lista.length) return '<li class="text-xs text-pino/50">Sin participantes registrados.</li>';
  return lista.map((p) => `<li class="chip chip-voto">${esc(p.nombre)}
      <button type="button" data-quitar="${p.id}" data-nombre="${esc(p.nombre)}" aria-label="Quitar a ${esc(p.nombre)}">×</button></li>`).join('');
}

function renderParticipantes() {
  const ul = $('#lista-participantes');
  if (ul) ul.innerHTML = htmlParticipantes(state.participantes);
}

async function agregarParticipante(e) {
  e.preventDefault();
  const input = $('#nuevo-participante');
  const nombre = input.value.trim().replace(/\s+/g, ' ');
  if (nombre.length < 2 || nombre.length > 40) {
    toast(ERRORES.NOMBRE_INVALIDO, 'error');
    return;
  }
  try {
    const r = await rpc('admin_agregar_participante', { p_clave: state.admin, p_nombre: nombre });
    if (!r.ok) {
      toast(msgError(r.error), 'error');
      return;
    }
    input.value = '';
    toast(`${nombre} agregado ✓`);
    await cargarPublico();
    await cargarAdmin(false);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function quitarParticipante(id, nombre) {
  if (!confirm(`¿Quitar a "${nombre}" de la lista? Sus votos ya emitidos se conservan.`)) return;
  try {
    const r = await rpc('admin_quitar_participante', { p_clave: state.admin, p_participante_id: id });
    if (!r.ok) {
      toast(msgError(r.error), 'error');
      return;
    }
    toast(`${nombre} quitado.`);
    await cargarPublico();
    await cargarAdmin(false);
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ───────────────────────── 8. MODO GALA ───────────────────────── */
async function activarGala() {
  if (state.gala || state.cargandoGala || !sb) return;
  state.cargandoGala = true;
  let reintentoMs = 0;
  try {
    const r = await rpc('obtener_resultados');
    if (r.ok) {
      state.resultados = r;
      state.gala = true;
      $('#vista-publica').classList.add('hidden');
      $('#vista-gala').classList.remove('hidden');
      $('#countdown-label').textContent = '¡Llegó la Gran Gala! 🏆';
      renderGala(r);
      lanzarConfeti();
    } else {
      reintentoMs = 5000; // reloj del dispositivo adelantado: el servidor aún no abre
    }
  } catch (err) {
    logError(err);
    reintentoMs = 15000;
  } finally {
    state.cargandoGala = false;
  }
  if (reintentoMs) {
    clearTimeout(state.timerGala);
    state.timerGala = setTimeout(() => { activarGala().catch(logError); }, reintentoMs);
  }
}

const MEDALLAS = [
  { c: 'oro', e: '🥇', t: '1er lugar' },
  { c: 'plata', e: '🥈', t: '2do lugar' },
  { c: 'bronce', e: '🥉', t: '3er lugar' },
];

function columnaPodio(n, i) {
  const m = MEDALLAS[i];
  return `<div class="podio-col podio-${m.c}">
    <span class="podio-emoji">${m.e}</span>
    <p class="podio-bandera">${esc(n.bandera || '🌍')}</p>
    <p class="podio-pais">${esc(n.pais || 'País sin registrar')}</p>
    <p class="podio-anfitrion">${esc(n.anfitrion)}</p>
    <div class="podio-base"><span class="podio-puntaje">${fmt(n.puntaje)}</span><span class="podio-pos">${m.t}</span></div>
  </div>`;
}

function cuerpoPremio(n, k) {
  if (!n) return '<p class="text-sm text-pino/60 mt-1">Sin votos registrados</p>';
  return `<h3 class="font-display text-xl font-bold mt-1">${esc(n.bandera || '🌍')} ${esc(n.pais || '—')}</h3>
    <p class="text-sm text-pino/70">${esc(n.anfitrion)} · promedio ${fmt(n[k])}</p>`;
}

function tarjetaPremio(titulo, icono, n, k) {
  return `<article class="card premio">
    <span class="premio-icono">${icono}</span>
    <div><p class="eyebrow text-carmesi">${titulo}</p>${cuerpoPremio(n, k)}</div>
  </article>`;
}

function filaRanking(n, posicion) {
  return `<tr>
    <td class="font-bold">${posicion}</td>
    <td><b>${esc(n.bandera || '🌍')} ${esc(n.pais || 'Sin país')}</b><small>${esc(n.anfitrion)} · ${plural(n.votos, 'voto', 'votos')}</small></td>
    <td class="num">${fmt(n.prom_comida)}</td>
    <td class="num">${fmt(n.prom_ambientacion)}</td>
    <td class="num final">${fmt(n.puntaje)}</td>
  </tr>`;
}

function bloqueComentarios(n) {
  const items = n.comentarios.map((c) => `<li class="comentario">“${esc(c)}”</li>`).join('');
  return `<article class="card">
    <header class="flex items-center gap-3">
      <span class="text-3xl">${esc(n.bandera || '🌍')}</span>
      <div>
        <h3 class="font-display text-lg font-bold">${esc(n.pais || 'País sin registrar')}</h3>
        <p class="text-xs text-pino/60">Noche ${n.id} · ${esc(fechaCorta(n.fecha))} · ${esc(n.anfitrion)}</p>
      </div>
    </header>
    <ul class="mt-3 space-y-2">${items}</ul>
  </article>`;
}

function renderGala(r) {
  const todas = r.novenas;
  const con = todas.filter((n) => n.votos > 0);
  const podio = con.slice(0, 3);

  // Orden visual clásico: plata · oro · bronce
  $('#podio').innerHTML = [1, 0, 2].filter((i) => podio[i]).map((i) => columnaPodio(podio[i], i)).join('')
    || '<p class="text-center text-pino/60">No se registraron votos.</p>';

  $('#premios').innerHTML =
    tarjetaPremio('Mejor Gastronomía Internacional', '🍽️', mejor(con, 'prom_comida'), 'prom_comida') +
    tarjetaPremio('Mejor Embajada / Ambientación', '🎨', mejor(con, 'prom_ambientacion'), 'prom_ambientacion');

  let pos = 0;
  const filas = todas.map((n) => {
    if (n.votos > 0) pos += 1;
    return filaRanking(n, n.votos > 0 ? pos : '—');
  }).join('');
  $('#ranking').innerHTML = `<table class="tabla">
    <thead><tr><th>#</th><th>Novena</th><th class="num">🍽️</th><th class="num">🎨</th><th class="num">Final</th></tr></thead>
    <tbody>${filas}</tbody>
  </table>`;

  const bloques = [...todas]
    .sort((a, b) => a.id - b.id)
    .filter((n) => n.comentarios.length)
    .map((n) => bloqueComentarios(n));
  $('#comentarios').innerHTML = bloques.join('') || '<p class="text-center text-pino/60">Nadie dejó comentarios esta vez.</p>';
}

/* ───────────────────────── 9. EXPORTACIÓN ───────────────────────── */
const nombrePaisExport = (n) => (n ? `${esc(n.bandera || '')} ${esc(n.pais || '—')}` : '—');

function filaExportTop(n, i) {
  const med = ['🥇', '🥈', '🥉'];
  return `<div class="exp-fila exp-top">
    <span class="exp-med">${med[i]}</span><span class="exp-flag">${esc(n.bandera || '🌍')}</span>
    <div class="exp-info"><b>${esc(n.pais || '—')}</b><small>${esc(n.anfitrion)}</small></div>
    <span class="exp-pts">${fmt(n.puntaje)}</span></div>`;
}

function filaExportResto(n, i) {
  return `<div class="exp-fila">
    <span class="exp-pos">${i + 4}</span>
    <span class="exp-nombre">${esc(n.bandera || '🌍')} ${esc(n.pais || '—')} · ${esc(n.anfitrion)}</span>
    <span class="exp-pts-sm">${fmt(n.puntaje)}</span></div>`;
}

function plantillaExport(r) {
  const con = r.novenas.filter((n) => n.votos > 0);
  const top3 = con.slice(0, 3).map((n, i) => filaExportTop(n, i)).join('') || '<p>Sin votos registrados</p>';
  const resto = con.slice(3).map((n, i) => filaExportResto(n, i)).join('');
  const bloqueResto = resto ? `<div class="exp-bloque">${resto}</div>` : '';
  const comida = nombrePaisExport(mejor(con, 'prom_comida'));
  const ambiente = nombrePaisExport(mejor(con, 'prom_ambientacion'));

  return `<div class="exp-inner">
    <p class="exp-eyebrow">Navidad en familia · 2026</p>
    <h1 class="exp-titulo">Novenas<br><span>Mundialistas</span></h1>
    <p class="exp-sub">Resultados oficiales · Gran Gala del 24 de diciembre</p>
    <div class="exp-bloque">${top3}</div>
    ${bloqueResto}
    <div class="exp-premios">
      <div><p>🍽️ Mejor Gastronomía</p><b>${comida}</b></div>
      <div><p>🎨 Mejor Embajada</p><b>${ambiente}</b></div>
    </div>
    <p class="exp-footer">🎄 ¡Feliz Navidad, familia! ⭐</p>
  </div>`;
}

function descargarBlob(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: nombre });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** En celulares intenta abrir "Compartir" (WhatsApp directo). Devuelve true si se compartió o canceló. */
async function intentarCompartir(file) {
  if (!matchMedia('(pointer: coarse)').matches || !navigator.canShare?.({ files: [file] })) return false;
  try {
    await navigator.share({ files: [file], title: 'Novenas Mundialistas 2026' });
    return true;
  } catch (err) {
    return err.name === 'AbortError';
  }
}

async function exportarPNG(btn) {
  if (!state.resultados || typeof html2canvas !== 'function') {
    toast('No se pudo cargar el generador de imágenes.', 'error');
    return;
  }
  const el = $('#tarjeta-export');
  el.innerHTML = plantillaExport(state.resultados);
  btn.disabled = true;
  try {
    await document.fonts.ready;
    const canvas = await html2canvas(el, {
      scale: 2, backgroundColor: '#1B4332', logging: false, useCORS: true,
      onclone: (doc) => { doc.getElementById('tarjeta-export').style.left = '0'; },
    });
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    const nombre = 'Novenas-Mundialistas-2026.png';
    const file = new File([blob], nombre, { type: 'image/png' });
    if (!(await intentarCompartir(file))) descargarBlob(blob, nombre);
  } catch (err) {
    logError(err);
    toast('No se pudo generar la imagen.', 'error');
  } finally {
    btn.disabled = false;
  }
}

function exportarPDF() {
  const r = state.resultados;
  const JsPDF = window.jspdf?.jsPDF;
  if (!r || !JsPDF) {
    toast('No se pudo cargar el generador de PDF.', 'error');
    return;
  }

  const doc = new JsPDF({ unit: 'mm', format: 'a4' });
  doc.setLineHeightFactor(1.4);
  const W = 210, M = 15, LIMITE = 280;
  const C = { pino: [27, 67, 50], rojo: [155, 34, 38], dorado: [212, 163, 115], crema: [250, 247, 242], gris: [95, 95, 95] };
  const t = (s) => sinEmoji(s); // las fuentes estándar de jsPDF no dibujan emojis
  let y = 0;

  const espacio = (h) => { if (y + h > LIMITE) { doc.addPage(); y = 20; } };
  const titulo = (txt) => {
    espacio(16);
    doc.setFont('times', 'bold'); doc.setFontSize(14); doc.setTextColor(...C.pino);
    doc.text(txt, M, y);
    y += 2.5;
    doc.setDrawColor(...C.dorado); doc.setLineWidth(0.6); doc.line(M, y, W - M, y);
    y += 7;
  };

  // Encabezado
  doc.setFillColor(...C.pino); doc.rect(0, 0, W, 36, 'F');
  doc.setTextColor(...C.crema); doc.setFont('times', 'bold'); doc.setFontSize(24);
  doc.text('Novenas Mundialistas 2026', W / 2, 17, { align: 'center' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...C.dorado);
  doc.text('ACTA OFICIAL DE RESULTADOS · GRAN GALA DEL 24 DE DICIEMBRE', W / 2, 27, { align: 'center' });

  y = 46;
  doc.setTextColor(...C.gris); doc.setFontSize(9);
  const generada = new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Bogota' }).format(new Date());
  doc.text(`Generada: ${generada} (hora Colombia)`, M, y); y += 5;
  doc.text('Puntaje final = 50% Comida & Bebida Temática + 50% Ambientación & Creatividad. Escala 1.0 a 5.0.', M, y); y += 11;

  // 1. Ranking
  titulo('1. Ranking final');
  const cols = [['#', M, 'left', 6], ['Anfitrión', M + 8, 'left', 52], ['País', M + 62, 'left', 44],
                ['Votos', M + 120, 'right', 14], ['Comida', M + 141, 'right', 18], ['Ambient.', M + 162, 'right', 18], ['Final', W - M, 'right', 16]];
  doc.setFillColor(243, 238, 230); doc.rect(M - 2, y - 5, W - 2 * M + 4, 8, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...C.pino);
  cols.forEach(([h, x, a]) => doc.text(h, x, y, { align: a }));
  y += 8;

  let pos = 0;
  r.novenas.forEach((n) => {
    espacio(8);
    const conVotos = n.votos > 0;
    if (conVotos) pos += 1;
    const destacado = conVotos && pos <= 3;
    const fila = [conVotos ? String(pos) : '-', t(n.anfitrion), t(n.pais) || 'Sin registrar', String(n.votos),
                  fmt(n.prom_comida), fmt(n.prom_ambientacion), fmt(n.puntaje)];
    doc.setFont('helvetica', destacado ? 'bold' : 'normal');
    doc.setTextColor(...(destacado ? C.rojo : C.pino));
    fila.forEach((v, j) => { const [, x, a, ancho] = cols[j]; doc.text(doc.splitTextToSize(v, ancho)[0], x, y, { align: a }); });
    doc.setDrawColor(230, 225, 215); doc.setLineWidth(0.2); doc.line(M - 2, y + 2.5, W - M + 2, y + 2.5);
    y += 7.5;
  });
  y += 5;

  // 2. Premios especiales
  titulo('2. Premios especiales');
  const con = r.novenas.filter((n) => n.votos > 0);
  [['Mejor Gastronomía Internacional', mejor(con, 'prom_comida'), 'prom_comida'],
   ['Mejor Embajada / Ambientación', mejor(con, 'prom_ambientacion'), 'prom_ambientacion']].forEach(([nombre, n, k]) => {
    espacio(13);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...C.rojo);
    doc.text(nombre, M, y); y += 5;
    doc.setFont('helvetica', 'normal'); doc.setTextColor(...C.pino);
    const detalle = n ? `${t(n.pais) || '—'} · ${t(n.anfitrion)} · promedio ${fmt(n[k])}` : 'Sin votos registrados';
    doc.text(detalle, M, y);
    y += 9;
  });
  y += 2;

  // 3. Comentarios
  titulo('3. Comentarios anónimos por novena');
  [...r.novenas].sort((a, b) => a.id - b.id).forEach((n) => {
    espacio(15);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...C.pino);
    doc.text(`Noche ${n.id} · ${fechaCorta(n.fecha)} · ${t(n.anfitrion)} — ${t(n.pais) || 'Sin país'} (${fmt(n.puntaje)})`, M, y);
    y += 6;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...C.gris);
    if (!n.comentarios.length) { doc.text('Sin comentarios.', M + 4, y); y += 8; return; }
    n.comentarios.forEach((c) => {
      const lineas = doc.splitTextToSize(`"${t(c)}"`, W - 2 * M - 8);
      const alto = lineas.length * 4.7;
      espacio(alto + 2);
      doc.text('•', M + 2, y);
      doc.text(lineas, M + 6, y);
      y += alto + 1.5;
    });
    y += 4;
  });

  // Pie de página
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i += 1) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...C.gris);
    doc.text(`Novenas Mundialistas 2026 · Página ${i} de ${total}`, W / 2, 290, { align: 'center' });
  }
  doc.save('Acta-Novenas-Mundialistas-2026.pdf');
}

/* ───────────────────────── 10. EVENTOS E INICIO ───────────────────────── */
function onAdminInput(e) {
  const card = e.target.closest('.admin-card');
  if (!card) return;
  if (e.target.matches('[data-f="pais"]')) {
    const p = PAISES.find(([nom]) => normalizar(nom) === normalizar(e.target.value));
    if (p) card.querySelector('[data-f="bandera"]').value = banderaDe(p[1]);
  } else if (e.target.matches('[data-f="pin"]')) {
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4);
  }
}

function onAdminChange(e) {
  if (!e.target.matches('.switch')) return;
  guardarNovena(e.target.closest('.admin-card'), e.target).catch(logError);
}

function onAdminClick(e) {
  const b = e.target.closest('[data-accion], [data-borrar-voto]');
  if (!b) return;
  const card = b.closest('.admin-card');
  if (b.dataset.borrarVoto) {
    anularVoto(Number(b.dataset.borrarVoto), b.dataset.nombre).catch(logError);
  } else if (b.dataset.accion === 'guardar') {
    guardarNovena(card).catch(logError);
  } else if (b.dataset.accion === 'pin-aleatorio') {
    card.querySelector('[data-f="pin"]').value = pinAleatorio();
    toast('PIN generado. Toca "Guardar" para aplicarlo.');
  }
}

function onParticipantesClick(e) {
  const b = e.target.closest('[data-quitar]');
  if (b) quitarParticipante(Number(b.dataset.quitar), b.dataset.nombre).catch(logError);
}

function eventos() {
  // Delegación: cualquier botón "votar"
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-votar]');
    if (b) abrirVoto(Number(b.dataset.votar));
  });

  // Cierre de modales (botón ✕ o clic en el fondo)
  document.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
  document.querySelectorAll('dialog.modal').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

  // Boleta
  $('#form-voto').addEventListener('submit', (e) => { enviarVoto(e).catch(logError); });
  $('#voto-participante').addEventListener('change', () => $('#voto-error').classList.add('hidden'));
  $('#voto-pin').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });
  $('#voto-comentario').addEventListener('input', (e) => { $('#voto-contador').textContent = `${e.target.value.length}/280`; });

  // Admin
  $('#btn-admin').addEventListener('click', abrirAdmin);
  $('#form-login').addEventListener('submit', (e) => { loginAdmin(e).catch(logError); });
  $('#btn-salir').addEventListener('click', salirAdmin);
  $('#modal-admin').addEventListener('close', detenerPollAdmin);
  $('#form-participante').addEventListener('submit', (e) => { agregarParticipante(e).catch(logError); });
  $('#lista-participantes').addEventListener('click', onParticipantesClick);
  const dias = $('#admin-dias');
  dias.addEventListener('input', onAdminInput);
  dias.addEventListener('change', onAdminChange);
  dias.addEventListener('click', onAdminClick);

  // Exportación
  $('#btn-png').addEventListener('click', (e) => { exportarPNG(e.currentTarget).catch(logError); });
  $('#btn-pdf').addEventListener('click', exportarPDF);

  // Al volver a la pestaña, refresca
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) cargarPublico().catch(logError);
  });
}

function init() {
  if (!configurado()) $('#banner-config').classList.remove('hidden');

  ratings.comida = crearRating($('#rating-comida'));
  ratings.ambientacion = crearRating($('#rating-ambientacion'));
  $('#lista-paises').innerHTML = PAISES.map(([nom]) => `<option value="${esc(nom)}"></option>`).join('');

  eventos();
  tick();
  setInterval(tick, 1000);
  cargarPublico().catch(logError);
  setInterval(() => {
    if (!document.hidden) cargarPublico().catch(logError);
  }, POLL_PUBLICO_MS);
}

init();