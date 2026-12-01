from flask import Blueprint, current_app, jsonify, request

from routes.admin import supabase_token_required
from supabase_client import supabase


resenas_bp = Blueprint('resenas', __name__)
ESTADOS_RESENA = {'pendiente', 'aprobada', 'rechazada'}
MAXIMO_RESENAS_LISTADAS = 500


def _texto_requerido(payload, campo, minimo, maximo, etiqueta):
    valor = payload.get(campo)
    if not isinstance(valor, str):
        return None, f'El campo {etiqueta} es obligatorio.'

    valor = valor.strip()
    if not minimo <= len(valor) <= maximo:
        return None, f'{etiqueta} debe tener entre {minimo} y {maximo} caracteres.'
    return valor, None


def _validar_resena(payload):
    if not isinstance(payload, dict):
        return None, 'Los datos de la reseña no son válidos.'

    campos = (
        ('nombre', 2, 80, 'el nombre'),
        ('ciudad', 2, 100, 'la ciudad'),
        ('producto', 2, 120, 'el producto'),
        ('comentario', 15, 1200, 'el comentario'),
    )
    valores = {}
    for campo, minimo, maximo, etiqueta in campos:
        valor, error = _texto_requerido(payload, campo, minimo, maximo, etiqueta)
        if error:
            return None, error
        valores[campo] = valor

    calificacion = payload.get('calificacion')
    if type(calificacion) is not int or not 1 <= calificacion <= 5:
        return None, 'La calificación debe ser un número entero entre 1 y 5.'
    if payload.get('autorizo_publicacion') is not True:
        return None, 'Debes autorizar la publicación de la reseña si es aprobada.'

    valores['calificacion'] = calificacion
    valores['autorizo_publicacion'] = True
    return valores, None


def _resena_existe(resena_id):
    response = (
        supabase.table('resenas')
        .select('resena_id')
        .eq('resena_id', str(resena_id))
        .limit(1)
        .execute()
    )
    return bool(response.data)


@resenas_bp.route('/resenas', methods=['POST'])
def crear_resena():
    resena, error = _validar_resena(request.get_json(silent=True))
    if error:
        return jsonify({'error': error}), 400

    resena['estado'] = 'pendiente'
    try:
        response = supabase.table('resenas').insert(resena).execute()
        if not response.data:
            return jsonify({'error': 'No se pudo guardar la reseña.'}), 500
        return jsonify({
            'mensaje': 'Gracias. Tu reseña quedó pendiente de revisión.',
        }), 201
    except Exception:
        current_app.logger.exception('No se pudo guardar una reseña.')
        return jsonify({'error': 'No se pudo guardar la reseña.'}), 500


@resenas_bp.route('/resenas', methods=['GET'])
def listar_resenas_publicas():
    try:
        response = (
            supabase.table('resenas')
            .select('resena_id, nombre, ciudad, producto, calificacion, comentario, created_at')
            .eq('estado', 'aprobada')
            .order('created_at', desc=True)
            .limit(3)
            .execute()
        )
        resultado = jsonify({'resenas': response.data or []})
        resultado.headers['Cache-Control'] = 'no-store'
        return resultado, 200
    except Exception:
        current_app.logger.exception('No se pudieron consultar las reseñas publicadas.')
        return jsonify({'error': 'No se pudieron cargar las reseñas.'}), 500


@resenas_bp.route('/resenas/admin', methods=['GET'])
@supabase_token_required
def listar_resenas_admin():
    estado = request.args.get('estado', 'pendiente')
    if estado != 'todas' and estado not in ESTADOS_RESENA:
        return jsonify({'error': 'El estado de reseña no es válido.'}), 400

    try:
        query = (
            supabase.table('resenas')
            .select('*')
            .order('created_at', desc=True)
            .limit(MAXIMO_RESENAS_LISTADAS)
        )
        if estado != 'todas':
            query = query.eq('estado', estado)
        response = query.execute()
        return jsonify({'resenas': response.data or []}), 200
    except Exception:
        current_app.logger.exception('No se pudieron consultar las reseñas del panel.')
        return jsonify({'error': 'No se pudieron consultar las reseñas.'}), 500


@resenas_bp.route('/resenas/admin/<uuid:resena_id>', methods=['PUT'])
@supabase_token_required
def actualizar_estado_resena(resena_id):
    payload = request.get_json(silent=True)
    estado = payload.get('estado') if isinstance(payload, dict) else None
    if not isinstance(estado, str) or estado not in ESTADOS_RESENA:
        return jsonify({'error': 'El estado de reseña no es válido.'}), 400

    try:
        if not _resena_existe(resena_id):
            return jsonify({'error': 'No se encontró la reseña.'}), 404

        query = (
            supabase.table('resenas')
            .update({'estado': estado})
            .eq('resena_id', str(resena_id))
        )
        query.execute()
        return jsonify({'mensaje': 'Estado de la reseña actualizado.'}), 200
    except Exception:
        current_app.logger.exception('No se pudo actualizar el estado de una reseña.')
        return jsonify({'error': 'No se pudo actualizar la reseña.'}), 500


@resenas_bp.route('/resenas/admin/<uuid:resena_id>', methods=['DELETE'])
@supabase_token_required
def eliminar_resena(resena_id):
    try:
        if not _resena_existe(resena_id):
            return jsonify({'error': 'No se encontró la reseña.'}), 404

        query = (
            supabase.table('resenas')
            .delete()
            .eq('resena_id', str(resena_id))
        )
        query.execute()
        return jsonify({'mensaje': 'Reseña eliminada.'}), 200
    except Exception:
        current_app.logger.exception('No se pudo eliminar una reseña.')
        return jsonify({'error': 'No se pudo eliminar la reseña.'}), 500
