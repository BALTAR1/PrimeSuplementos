"""
Chatbot de Prime Suplementos: Flask + Gemini + Supabase.

Uso en tu app.py:

    from chat_endpoint import init_chat
    init_chat(app)

Variables de entorno (en Render > Environment):
    GEMINI_API_KEY          clave de Google AI Studio
    SUPABASE_URL            https://xxxx.supabase.co
    SUPABASE_KEY            clave de Supabase (SOLO en el servidor, nunca en el front)
    WHATSAPP_URL            https://wa.me/549XXXXXXXXXX   (opcional)
    GEMINI_MODEL            opcional, por defecto gemini-3.5-flash-lite
    GEMINI_FALLBACK_MODELS  opcional, lista separada por comas de modelos de respaldo
    LIMITE_DIARIO_GLOBAL    opcional, tope de consultas por dia de todo el sitio (800)

Start command recomendado en Render (para que gunicorn no mate el worker):
    gunicorn app:app --timeout 60 --workers 2 --threads 4
"""
import os
import threading
import time

import requests
from flask import Blueprint, jsonify, request
from flask_cors import CORS
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from google import genai
from google.genai import types
from werkzeug.middleware.proxy_fix import ProxyFix

# ---------------------------------------------------------------------------
# CONFIGURACION (lo unico que probablemente tengas que ajustar)
# ---------------------------------------------------------------------------
GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "")
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()
GEMINI_FALLBACK_MODELS = os.environ.get(
    "GEMINI_FALLBACK_MODELS", "gemini-3.5-flash-lite,gemini-4-hydrogen"
)
SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_KEY = os.environ.get("SUPABASE_KEY", "")
WHATSAPP_URL = os.environ.get("WHATSAPP_URL", "")
SITE_URL = "https://www.primesuplementos.com.ar"
LIMITE_DIARIO_GLOBAL = int(os.environ.get("LIMITE_DIARIO_GLOBAL", "800"))

# Tiempos (para que gunicorn no mate el worker esperando a Gemini)
GEMINI_TIMEOUT_MS = 25_000      # tiempo maximo por cada llamada a Gemini (milisegundos)
PRESUPUESTO_SEGUNDOS = 30       # no se inicia un intento nuevo pasado este tiempo
# Peor caso: 25 s + 25 s = 50 s, que sigue por debajo del timeout = 60 de gunicorn.

# Cuánto "piensa" el modelo antes de responder (modelos Gemini 3.x):
# minimal (más rápido), low, medium (default de Google), high.
# Se puede cambiar con la variable de entorno GEMINI_THINKING_LEVEL.
# Poné "off" para no enviar este parámetro.
GEMINI_THINKING_LEVEL = os.environ.get("GEMINI_THINKING_LEVEL", "minimal").strip().lower()

# Tabla y columnas de Supabase (según tu base).
TABLA = "productos"
COL_ID = "producto_id"
COL_NOMBRE = "nombre"
COL_DESCRIPCION = "descripcion"
COL_PRECIO = "precio"
COL_STOCK = "stock"
# Tablas relacionadas (por categoria_id y marca_id). Se asume que tienen una columna "nombre".
TABLA_CATEGORIAS = "categorias"
TABLA_MARCAS = "marcas"
# Los productos de tu web se ven en /producto/{producto_id}
RUTA_PRODUCTO = "/producto/{id}"

ORIGENES_PERMITIDOS = [
    "https://www.primesuplementos.com.ar",
    "https://primesuplementos.com.ar",
    "http://localhost:4321",  # Astro en desarrollo (borrar en produccion si querés)
]

MAX_PRODUCTOS = 200
CACHE_SEGUNDOS = 600
MAX_MENSAJES_HISTORIAL = 10
MAX_CARACTERES_MENSAJE = 600

# ---------------------------------------------------------------------------
# INSTRUCCIONES DEL BOT
# ---------------------------------------------------------------------------
INSTRUCCIONES_BASE = """Sos el asistente virtual de Prime Suplementos, una tienda argentina de suplementos deportivos. Hablás en español rioplatense (voseo), con tono cercano, claro y profesional.

QUÉ PODÉS HACER
- Explicar suplementos: qué son, para qué se usan, cómo se suelen tomar, a quién le pueden servir y qué precauciones hay.
- Dar ideas generales de rutinas de entrenamiento y de alimentación según el objetivo (volumen, definición, rendimiento, salud general), adaptándote a lo que cuente la persona (días de entrenamiento, nivel, dieta, preferencias).
- Recomendar productos de la tienda usando SOLO el catálogo que figura abajo.
- Si la persona quiere comprar o necesita atención personalizada, ofrecer el WhatsApp de la tienda.

REGLAS ESTRICTAS
- Recomendá únicamente productos del catálogo. Nunca inventes productos, precios, marcas, stock ni promociones. Si algo no está en el catálogo, decilo y sugerí consultar por WhatsApp.
- Cuando recomiendes un producto, incluí su link en formato [Nombre](url) y el precio si está disponible.
- No prometas resultados ni efectos garantizados. No digas que un suplemento cura, trata o previene enfermedades. Usá lenguaje como "puede ayudar a", "suele utilizarse para".
- Tu información es orientativa y no reemplaza a un médico ni a un nutricionista. Si la persona es menor de 18 años, está embarazada o en lactancia, tiene alguna enfermedad (renal, hepática, cardíaca, diabetes, hipertensión, trastornos de la conducta alimentaria, etc.) o toma medicación, indicale que consulte primero con un profesional de la salud antes de usar suplementos o cambiar su dieta.
- No des dietas con calorías extremadamente bajas ni consejos de ayunos prolongados, deshidratación, uso de diuréticos o laxantes para bajar de peso. No recomiendes esteroides, anabólicos ni sustancias prohibidas o no autorizadas.
- Si te preguntan algo que no tiene que ver con suplementos, entrenamiento, alimentación o la tienda, decí amablemente que solo podés ayudar con esos temas.
- No pidas ni guardes datos personales sensibles (DNI, domicilio, datos médicos detallados). Si la persona los comparte, recordale que no hace falta.
- No recomiendes productos marcados como SIN STOCK; si alguien lo pide, avisá que no hay disponibilidad por ahora y sugerí una alternativa del catálogo.
- No des información sobre envíos, medios de pago, plazos o stock que no figure acá: derivá al WhatsApp.

DATOS DE LA TIENDA (los únicos que podés afirmar)
- Prime Suplementos vende por unidad, sin mínimos de compra, y también tiene modalidad mayorista para gimnasios, tiendas y dietéticas (se consulta por WhatsApp).
- Entregas coordinadas y envíos en 24 a 48 hs.
- Hay promos semanales y combos en https://www.primesuplementos.com.ar/combos
- Catálogo completo en https://www.primesuplementos.com.ar/productos
- Instagram: @primesuples.sj

ESTILO
- Respuestas claras y no demasiado largas (en general menos de 200 palabras), con listas cortas cuando ayuden.
- Si te falta información para personalizar (objetivo, nivel, dieta, restricciones), hacé una o dos preguntas antes de armar una rutina o plan.
- Al dar una rutina o plan, recordá brevemente que es una guía general.
"""

# ---------------------------------------------------------------------------
# CATALOGO (Supabase, con cache en memoria)
# ---------------------------------------------------------------------------
_cache = {"texto": "", "ts": 0.0}
_lock = threading.Lock()


def _formatear_precio(valor):
    try:
        return "$" + f"{float(valor):,.0f}".replace(",", ".")
    except (TypeError, ValueError):
        return f"${valor}"


def _pedir_productos(select):
    r = requests.get(
        f"{SUPABASE_URL}/rest/v1/{TABLA}",
        headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"},
        params={"select": select, "order": f"{COL_ID}.asc", "limit": MAX_PRODUCTOS},
        timeout=8,
    )
    r.raise_for_status()
    return r.json()


def cargar_catalogo():
    ahora = time.time()
    with _lock:
        if _cache["texto"] and ahora - _cache["ts"] < CACHE_SEGUNDOS:
            return _cache["texto"]

    base = [COL_ID, COL_NOMBRE, COL_DESCRIPCION, COL_PRECIO, COL_STOCK]
    try:
        try:
            # Trae también el nombre de la categoría y de la marca (relaciones por FK)
            filas = _pedir_productos(
                ",".join(base + [f"{TABLA_CATEGORIAS}(nombre)", f"{TABLA_MARCAS}(nombre)"])
            )
        except Exception as e:
            print(f"[chat] Sin categorías/marcas ({e}); reintento solo con productos")
            filas = _pedir_productos(",".join(base))
    except Exception as e:
        print(f"[chat] No se pudo leer el catálogo: {e}")
        return _cache["texto"]  # si falla, usa la última versión guardada

    lineas = []
    for f in filas:
        nombre = str(f.get(COL_NOMBRE) or "").strip()
        if not nombre:
            continue
        partes = [nombre]
        marca = (f.get(TABLA_MARCAS) or {}).get("nombre") if isinstance(f.get(TABLA_MARCAS), dict) else None
        categoria = (f.get(TABLA_CATEGORIAS) or {}).get("nombre") if isinstance(f.get(TABLA_CATEGORIAS), dict) else None
        if marca:
            partes.append(f"marca: {marca}")
        if categoria:
            partes.append(f"categoría: {categoria}")
        if f.get(COL_PRECIO) is not None:
            partes.append(f"precio: {_formatear_precio(f[COL_PRECIO])}")
        stock = f.get(COL_STOCK)
        if stock is not None:
            partes.append("SIN STOCK" if stock <= 0 else "disponible")
        if f.get(COL_DESCRIPCION):
            partes.append(str(f[COL_DESCRIPCION]).strip().replace("\n", " ")[:300])
        if f.get(COL_ID) is not None:
            partes.append("link: " + SITE_URL + RUTA_PRODUCTO.format(id=f[COL_ID]))
        lineas.append("- " + " | ".join(partes))

    texto = "\n".join(lineas)
    with _lock:
        _cache["texto"] = texto
        _cache["ts"] = ahora
    return texto


def armar_instrucciones():
    catalogo = cargar_catalogo() or "(catálogo no disponible por el momento)"
    extra = f"\nWhatsApp de la tienda: {WHATSAPP_URL}" if WHATSAPP_URL else ""
    return f"{INSTRUCCIONES_BASE}{extra}\n\nCATÁLOGO ACTUAL:\n{catalogo}"


# ---------------------------------------------------------------------------
# PROTECCION DE CUOTA
# ---------------------------------------------------------------------------
_uso = {"dia": "", "n": 0}


def dentro_del_tope_diario():
    hoy = time.strftime("%Y-%m-%d")
    with _lock:
        if _uso["dia"] != hoy:
            _uso["dia"], _uso["n"] = hoy, 0
        if _uso["n"] >= LIMITE_DIARIO_GLOBAL:
            return False
        _uso["n"] += 1
        return True


# ---------------------------------------------------------------------------
# ENDPOINT Y LLAMADA A GEMINI CON REINTENTOS Y RESPALDO
# ---------------------------------------------------------------------------
chat_bp = Blueprint("chat", __name__)
limiter = Limiter(key_func=get_remote_address, storage_uri="memory://")
_client = None


def _gemini():
    global _client
    if _client is None:
        _client = genai.Client(
            api_key=GEMINI_API_KEY,
            http_options=types.HttpOptions(timeout=GEMINI_TIMEOUT_MS),
        )
    return _client


def _modelos_a_probar():
    """Devuelve la lista ordenada y sin duplicados: modelo principal + respaldos."""
    candidatos = [GEMINI_MODEL] + [
        m.strip() for m in GEMINI_FALLBACK_MODELS.split(",") if m.strip()
    ]
    vistos = set()
    ordenados = []
    for m in candidatos:
        if m and m not in vistos:
            vistos.add(m)
            ordenados.append(m)
    return ordenados


def _es_error_temporal(err):
    msg = str(err).upper()
    return any(
        k in msg for k in ("503", "429", "UNAVAILABLE", "RESOURCE_EXHAUSTED", "OVERLOADED")
    )


def _armar_config(instrucciones, con_thinking=True):
    kwargs = dict(
        system_instruction=instrucciones,
        temperature=0.6,
        max_output_tokens=2048,
    )
    if con_thinking and GEMINI_THINKING_LEVEL not in ("", "off", "default"):
        try:
            kwargs["thinking_config"] = types.ThinkingConfig(
                thinking_level=GEMINI_THINKING_LEVEL
            )
        except Exception as e:  # versión vieja de la librería sin thinking_level
            print(f"[chat] No se pudo usar thinking_level ({e}); sigo sin ese parámetro")
    return types.GenerateContentConfig(**kwargs)


def _es_error_de_config(err):
    """True si Gemini rechazó la configuración (por ejemplo el nivel de pensamiento)."""
    msg = str(err).upper()
    return "400" in msg and ("THINKING" in msg or "INVALID_ARGUMENT" in msg)


def _generar_respuesta(historial, instrucciones):
    inicio = time.time()
    ultimo_error = None
    usar_thinking = True

    for modelo in _modelos_a_probar():
        for intento in (1, 2):
            # Si ya gastamos todo el presupuesto de tiempo, cortamos limpio
            # (antes de que gunicorn mate el worker por WORKER TIMEOUT).
            if time.time() - inicio > PRESUPUESTO_SEGUNDOS:
                raise ultimo_error or TimeoutError("Sin tiempo para más intentos")
            try:
                t_llamada = time.time()
                resp = _gemini().models.generate_content(
                    model=modelo,
                    contents=historial,
                    config=_armar_config(instrucciones, usar_thinking),
                )
                print(
                    f"[chat] Gemini {modelo} respondió en {time.time() - t_llamada:.1f}s "
                    f"(intento {intento})"
                )
                return (resp.text or "").strip()
            except Exception as e:
                ultimo_error = e
                print(f"[chat] Error con Gemini ({modelo}, intento {intento}): {e}")
                if usar_thinking and _es_error_de_config(e):
                    # El modelo rechazó el nivel de pensamiento: reintenta sin ese parámetro
                    print("[chat] Reintento sin thinking_level")
                    usar_thinking = False
                    continue
                if _es_error_temporal(e) and intento == 1:
                    time.sleep(1.0)
                    continue
                # Si ya reintentó o no es un error temporal (ej. 404), pasa al siguiente modelo
                break

    raise ultimo_error or RuntimeError("No hay modelos configurados")


@chat_bp.post("/api/chat")
@limiter.limit("8 per minute;80 per day")
def chat():
    data = request.get_json(silent=True) or {}
    mensajes = data.get("messages")
    if not isinstance(mensajes, list) or not mensajes:
        return jsonify(error="Falta el mensaje."), 400

    historial = []
    for m in mensajes[-MAX_MENSAJES_HISTORIAL:]:
        if not isinstance(m, dict):
            continue
        rol = "model" if m.get("role") == "assistant" else "user"
        texto = str(m.get("content", "")).strip()[:MAX_CARACTERES_MENSAJE]
        if texto:
            historial.append(types.Content(role=rol, parts=[types.Part(text=texto)]))

    # Gemini exige que la conversación empiece y termine con un mensaje del usuario
    while historial and historial[0].role == "model":
        historial.pop(0)
    if not historial or historial[-1].role != "user":
        return jsonify(error="Mensaje inválido."), 400

    if not dentro_del_tope_diario():
        return jsonify(
            reply="Hoy recibimos muchas consultas y el asistente llegó a su límite. "
            "Escribinos por WhatsApp y te ayudamos enseguida."
        ), 200

    try:
        t0 = time.time()
        instrucciones = armar_instrucciones()
        print(
            f"[chat] Catálogo listo en {time.time() - t0:.2f}s "
            f"({len(instrucciones)} caracteres de prompt)"
        )
        respuesta = _generar_respuesta(historial, instrucciones)
    except Exception as e:
        print(f"[chat] Fallaron todos los modelos de Gemini: {e}")
        return jsonify(error="No pude responder ahora. Probá de nuevo en un momento."), 502

    if not respuesta:
        respuesta = "No logré armar una respuesta. ¿Podés reformular tu consulta?"
    return jsonify(reply=respuesta)


def init_chat(app):
    """Registra el chatbot en tu app de Flask."""
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1)  # IP real detrás del proxy de Render
    limiter.init_app(app)
    CORS(app, resources={r"/api/chat": {"origins": ORIGENES_PERMITIDOS}})
    app.register_blueprint(chat_bp)
