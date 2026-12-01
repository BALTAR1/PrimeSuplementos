from flask import Blueprint, jsonify, request

from pedidos_utils import ESTADOS_PEDIDO, codigo_pedido, preparar_pedido
from routes.admin import supabase_token_required
from supabase_client import supabase


pedidos_bp = Blueprint('pedidos', __name__)
MAXIMO_PEDIDOS_LISTADOS = 500
ESTADO_INICIAL = ESTADOS_PEDIDO[0]


def _pedido_para_respuesta(pedido):
    resultado = dict(pedido)
    resultado['codigo'] = codigo_pedido(resultado['pedido_id'])
    return resultado


@pedidos_bp.route('/pedidos/crear', methods=['POST'])
def crear_pedido():
    payload = request.get_json(silent=True)
    try:
        pedido = preparar_pedido(payload)
    except ValueError as error:
        return jsonify({'error': str(error)}), 400

    try:
        response = supabase.table('pedidos').insert({
            'detalle': pedido['detalle'],
            'total': str(pedido['total']),
            'estado': ESTADO_INICIAL,
        }).execute()
        if not response.data:
            return jsonify({'error': 'No se pudo registrar el pedido.'}), 500

        pedido_id = response.data[0]['pedido_id']
        return jsonify({
            'pedido_id': pedido_id,
            'codigo': codigo_pedido(pedido_id),
            'total': str(pedido['total']),
        }), 201
    except Exception as error:
        return jsonify({'error': f'No se pudo registrar el pedido: {error}'}), 500


@pedidos_bp.route('/pedidos/admin', methods=['GET'])
@supabase_token_required
def listar_pedidos():
    try:
        response = (
            supabase.table('pedidos')
            .select('pedido_id, detalle, total, estado, created_at')
            .order('created_at', desc=True)
            .limit(MAXIMO_PEDIDOS_LISTADOS)
            .execute()
        )
        return jsonify({
            'pedidos': [_pedido_para_respuesta(pedido) for pedido in response.data or []],
        }), 200
    except Exception as error:
        return jsonify({'error': f'No se pudieron consultar los pedidos: {error}'}), 500


@pedidos_bp.route('/pedidos/admin/<int:pedido_id>', methods=['PUT'])
@supabase_token_required
def actualizar_pedido(pedido_id):
    payload = request.get_json(silent=True)
    estado = payload.get('estado') if isinstance(payload, dict) else None
    if estado not in ESTADOS_PEDIDO or estado == ESTADOS_PEDIDO[1]:
        return jsonify({'error': 'El estado del pedido no es válido.'}), 400

    try:
        response = (
            supabase.table('pedidos')
            .update({'estado': estado})
            .eq('pedido_id', pedido_id)
            .execute()
        )
        if not response.data:
            return jsonify({'error': 'No se encontró el pedido.'}), 404
        return jsonify({'mensaje': 'Estado del pedido actualizado.'}), 200
    except Exception as error:
        return jsonify({'error': f'No se pudo actualizar el pedido: {error}'}), 500


@pedidos_bp.route('/pedidos/admin/<int:pedido_id>', methods=['DELETE'])
@supabase_token_required
def eliminar_pedido(pedido_id):
    try:
        response = (
            supabase.table('pedidos')
            .delete()
            .eq('pedido_id', pedido_id)
            .execute()
        )
        if not response.data:
            return jsonify({'error': 'No se encontró el pedido.'}), 404
        return jsonify({'mensaje': 'Pedido eliminado.'}), 200
    except Exception as error:
        return jsonify({'error': f'No se pudo eliminar el pedido: {error}'}), 500
