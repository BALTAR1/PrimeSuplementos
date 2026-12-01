import hashlib
import hmac
import os
import re
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation

import requests
from flask import Blueprint, current_app, jsonify, request

from pedidos_utils import ESTADOS_PEDIDO, codigo_pedido, preparar_pedido
from routes.admin import supabase_token_required
from supabase_client import supabase


pagos_bp = Blueprint('pagos', __name__)
URL_API_MERCADO_PAGO = 'https://api.mercadopago.com'
ESTADO_PENDIENTE_PAGO = ESTADOS_PEDIDO[1]
ESTADO_PAGO_APROBADO = ESTADOS_PEDIDO[2]


def _id_positivo(valor, campo):
    if isinstance(valor, bool):
        raise ValueError(f'El identificador de {campo} no es válido.')
    try:
        identificador = int(valor)
    except (TypeError, ValueError):
        raise ValueError(f'El identificador de {campo} no es válido.') from None
    if identificador < 1 or str(identificador) != str(valor).strip():
        raise ValueError(f'El identificador de {campo} no es válido.')
    return identificador


def _producto_por_id(producto_id):
    response = (
        supabase.table('productos')
        .select('producto_id, nombre, precio, activo')
        .eq('producto_id', producto_id)
        .limit(1)
        .execute()
    )
    return response.data[0] if response.data else None


def _combo_por_id(combo_id):
    ahora = datetime.now(timezone.utc).isoformat()
    response = (
        supabase.table('combos')
        .select('combo_id, nombre, precio_combo, activo')
        .eq('combo_id', combo_id)
        .eq('activo', True)
        .lte('fecha_inicio', ahora)
        .gte('fecha_fin', ahora)
        .limit(1)
        .execute()
    )
    return response.data[0] if response.data else None


def _ofertas_vigentes(producto_ids):
    if not producto_ids:
        return {}
    ahora = datetime.now(timezone.utc).isoformat()
    response = (
        supabase.table('ofertas')
        .select('*')
        .in_('producto_id', producto_ids)
        .eq('activo', True)
        .lte('fecha_inicio', ahora)
        .gte('fecha_fin', ahora)
        .execute()
    )
    return {
        oferta['producto_id']: oferta
        for oferta in response.data or []
    }


def _precio_con_oferta(precio, oferta):
    if not oferta:
        return precio
    try:
        descuento = Decimal(str(
            oferta.get('descuento_porcentaje') or oferta.get('descuento')
        ))
    except (InvalidOperation, TypeError, ValueError):
        return precio
    if not descuento.is_finite() or descuento <= 0 or descuento > 100:
        return precio
    return precio * (Decimal('100') - descuento) / Decimal('100')


def preparar_pedido_desde_catalogo(items):
    if not isinstance(items, list) or not items or len(items) > 100:
        raise ValueError('El pedido debe contener entre 1 y 100 productos.')

    productos = {}
    combos = {}
    producto_ids = set()
    for item in items:
        if not isinstance(item, dict):
            raise ValueError('Los datos del pedido no son válidos.')
        tiene_producto = item.get('producto_id') is not None
        tiene_combo = item.get('combo_id') is not None
        if tiene_producto == tiene_combo:
            raise ValueError('Cada artículo debe ser un producto o un combo.')

        if tiene_producto:
            producto_id = _id_positivo(item['producto_id'], 'producto')
            if producto_id not in productos:
                producto = _producto_por_id(producto_id)
                if not producto or not producto.get('activo', True):
                    raise ValueError('Uno de los productos ya no está disponible.')
                productos[producto_id] = producto
                producto_ids.add(producto_id)
        else:
            combo_id = _id_positivo(item['combo_id'], 'combo')
            if combo_id not in combos:
                combo = _combo_por_id(combo_id)
                if not combo or not combo.get('activo', False):
                    raise ValueError('Uno de los combos ya no está disponible.')
                combos[combo_id] = combo

    ofertas = _ofertas_vigentes(producto_ids)
    items_canonicos = []
    for item in items:
        if item.get('producto_id') is not None:
            producto_id = int(item['producto_id'])
            producto = productos[producto_id]
            precio = Decimal(str(producto['precio']))
            precio = _precio_con_oferta(precio, ofertas.get(producto_id))
            canonico = {
                'producto_id': producto_id,
                'nombre': producto['nombre'],
                'precio': str(precio),
                'cantidad': item.get('cantidad'),
                'caracteristicas': item.get('caracteristicas'),
            }
        else:
            combo_id = int(item['combo_id'])
            combo = combos[combo_id]
            canonico = {
                'combo_id': combo_id,
                'nombre': combo['nombre'],
                'precio': str(combo['precio_combo']),
                'cantidad': item.get('cantidad'),
                'caracteristicas': item.get('caracteristicas'),
                'productos': item.get('productos'),
            }
        items_canonicos.append(canonico)

    return preparar_pedido({'items': items_canonicos})


def _verificar_firma_webhook(payment_id, firma, request_id, secreto):
    if not firma or not request_id or not secreto:
        return False

    partes = {}
    for parte in firma.split(','):
        clave, separador, valor = parte.strip().partition('=')
        if separador:
            partes[clave] = valor
    timestamp = partes.get('ts')
    firma_recibida = partes.get('v1')
    if not timestamp or not firma_recibida:
        return False

    manifiesto = (
        f'id:{payment_id.lower()};'
        f'request-id:{request_id};'
        f'ts:{timestamp};'
    )
    firma_esperada = hmac.new(
        secreto.encode('utf-8'),
        manifiesto.encode('utf-8'),
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(firma_esperada, firma_recibida)


def _configuracion_mercado_pago():
    access_token = os.getenv('MP_ACCESS_TOKEN')
    webhook_secret = os.getenv('MP_WEBHOOK_SECRET')
    frontend_url = os.getenv('FRONTEND_URL', '').rstrip('/')
    backend_url = os.getenv('PUBLIC_API_URL', '').rstrip('/')
    if not access_token or not webhook_secret or not frontend_url or not backend_url:
        raise ValueError(
            'Falta configurar MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET, FRONTEND_URL '
            'o PUBLIC_API_URL en el backend.'
        )
    return access_token, frontend_url, backend_url


def _crear_preferencia_mp(pedido_id, pedido, access_token, frontend_url, backend_url):
    referencia = codigo_pedido(pedido_id)
    preferencia = {
        'items': [{
            'title': detalle['nombre'],
            'quantity': detalle['cantidad'],
            'unit_price': float(Decimal(detalle['precio'])),
            'currency_id': 'ARS',
        } for detalle in pedido['detalle']],
        'external_reference': referencia,
        'notification_url': f'{backend_url}/pagos/mercadopago/webhook',
        'back_urls': {
            destino: f'{frontend_url}/pago/resultado?ref={referencia}'
            for destino in ('success', 'failure', 'pending')
        },
        'auto_return': 'approved',
    }
    respuesta = requests.post(
        f'{URL_API_MERCADO_PAGO}/checkout/preferences',
        json=preferencia,
        headers={
            'Authorization': f'Bearer {access_token}',
            'Content-Type': 'application/json',
        },
        timeout=15,
    )
    respuesta.raise_for_status()
    datos = respuesta.json()
    url_checkout = (
        datos.get('sandbox_init_point')
        if access_token.startswith('TEST-')
        else datos.get('init_point')
    )
    if not url_checkout:
        raise ValueError('Mercado Pago no devolvió una URL de pago.')
    return datos, url_checkout


@pagos_bp.route('/pedidos/admin/<int:pedido_id>/mercadopago', methods=['POST'])
@supabase_token_required
def crear_link_pago_pedido(pedido_id):
    try:
        access_token, frontend_url, backend_url = _configuracion_mercado_pago()
    except ValueError as error:
        return jsonify({'error': str(error)}), 503

    try:
        response_pedido = (
            supabase.table('pedidos')
            .select('pedido_id, detalle, total, estado')
            .eq('pedido_id', pedido_id)
            .limit(1)
            .execute()
        )
        if not response_pedido.data:
            return jsonify({'error': 'No se encontró el pedido.'}), 404
        pedido_actual = response_pedido.data[0]

        detalle_actual = pedido_actual.get('detalle')
        if pedido_actual.get('estado') == ESTADO_PENDIENTE_PAGO:
            pago_guardado = (
                detalle_actual[0].get('pago')
                if isinstance(detalle_actual, list) and detalle_actual
                else None
            )
            if pago_guardado and pago_guardado.get('init_point'):
                return jsonify({
                    'codigo': codigo_pedido(pedido_id),
                    'init_point': pago_guardado['init_point'],
                    'total': str(pedido_actual['total']),
                    'detalle': detalle_actual,
                }), 200
            return jsonify({'error': 'El pedido ya tiene un pago pendiente.'}), 409
        if pedido_actual.get('estado') != ESTADOS_PEDIDO[0]:
            return jsonify({
                'error': 'Solo se puede generar un pago para pedidos pendientes de confirmación.'
            }), 409
        if not isinstance(detalle_actual, list) or not detalle_actual:
            return jsonify({'error': 'El pedido no contiene un detalle válido.'}), 400

        items = []
        for detalle in detalle_actual:
            item = {
                'cantidad': detalle.get('cantidad'),
                'caracteristicas': detalle.get('caracteristicas'),
            }
            if detalle.get('producto_id') is not None:
                item['producto_id'] = detalle['producto_id']
            elif detalle.get('combo_id') is not None:
                item['combo_id'] = detalle['combo_id']
                item['productos'] = [{
                    'cantidad': componente['cantidad'],
                    'productos': {
                        'nombre': componente['nombre'],
                        'marca': componente.get('marca'),
                    },
                } for componente in detalle.get('componentes', [])]
            else:
                return jsonify({
                    'error': 'Este pedido es anterior y no permite generar un link de pago.'
                }), 400

            items.append(item)

        try:
            pedido_canonico = preparar_pedido_desde_catalogo(items)
        except ValueError as error:
            return jsonify({'error': str(error)}), 400

        _, url_checkout = _crear_preferencia_mp(
            pedido_id,
            pedido_canonico,
            access_token,
            frontend_url,
            backend_url,
        )
        detalle_con_pago = pedido_canonico['detalle']
        detalle_con_pago[0]['pago'] = {'init_point': url_checkout}
        actualizado = (
            supabase.table('pedidos')
            .update({
                'detalle': detalle_con_pago,
                'total': str(pedido_canonico['total']),
                'estado': ESTADO_PENDIENTE_PAGO,
            })
            .eq('pedido_id', pedido_id)
            .eq('estado', ESTADOS_PEDIDO[0])
            .execute()
        )
        if not actualizado.data:
            return jsonify({
                'error': 'No se pudo actualizar el pedido con el link de pago.'
            }), 409

        return jsonify({
            'codigo': codigo_pedido(pedido_id),
            'init_point': url_checkout,
            'total': str(pedido_canonico['total']),
            'detalle': detalle_con_pago,
        }), 201
    except requests.RequestException:
        current_app.logger.exception(
            'No se pudo crear la preferencia de Mercado Pago para el pedido %s.',
            pedido_id,
        )
        return jsonify({'error': 'Mercado Pago no pudo generar el enlace de pago.'}), 502
    except (KeyError, TypeError, ValueError):
        current_app.logger.exception(
            'Mercado Pago devolvió una preferencia inválida para el pedido %s.',
            pedido_id,
        )
        return jsonify({'error': 'No se pudo preparar el enlace de pago.'}), 502
    except Exception:
        current_app.logger.exception('No se pudo generar el pago del pedido %s.', pedido_id)
        return jsonify({'error': 'No se pudo iniciar el pago. Inténtalo nuevamente.'}), 500


@pagos_bp.route('/pagos/mercadopago/webhook', methods=['POST'])
def recibir_webhook():
    payload = request.get_json(silent=True) or {}
    tipo = request.args.get('type') or payload.get('type')
    if tipo != 'payment':
        return '', 200

    payment_id = request.args.get('data.id')
    secreto = os.getenv('MP_WEBHOOK_SECRET')
    if not secreto:
        current_app.logger.error('Falta configurar MP_WEBHOOK_SECRET.')
        return jsonify({'error': 'Webhook de Mercado Pago no configurado.'}), 503
    if (
        not payment_id
        or not re.fullmatch(r'\d+', payment_id)
        or not _verificar_firma_webhook(
            payment_id,
            request.headers.get('x-signature'),
            request.headers.get('x-request-id'),
            secreto,
        )
    ):
        return jsonify({'error': 'Firma de Mercado Pago no válida.'}), 401

    access_token = os.getenv('MP_ACCESS_TOKEN')
    if not access_token:
        current_app.logger.error('Falta configurar MP_ACCESS_TOKEN para procesar webhooks.')
        return jsonify({'error': 'Mercado Pago no está configurado.'}), 503

    try:
        respuesta_mp = requests.get(
            f'{URL_API_MERCADO_PAGO}/v1/payments/{payment_id}',
            headers={'Authorization': f'Bearer {access_token}'},
            timeout=15,
        )
        respuesta_mp.raise_for_status()
        pago = respuesta_mp.json()

        referencia = pago.get('external_reference', '')
        coincidencia = re.fullmatch(r'PED-(\d+)', referencia)
        if not coincidencia:
            current_app.logger.warning(
                'Pago %s sin una referencia de pedido reconocida.',
                payment_id,
            )
            return '', 200

        pedido_id = int(coincidencia.group(1))
        pedido_response = (
            supabase.table('pedidos')
            .select('pedido_id, total, estado')
            .eq('pedido_id', pedido_id)
            .limit(1)
            .execute()
        )
        if not pedido_response.data:
            current_app.logger.warning('No se encontró el pedido %s del pago %s.', pedido_id, payment_id)
            return '', 200

        pedido = pedido_response.data[0]
        try:
            importe_pago = Decimal(str(pago.get('transaction_amount'))).quantize(Decimal('0.01'))
            importe_pedido = Decimal(str(pedido['total'])).quantize(Decimal('0.01'))
        except (InvalidOperation, TypeError, ValueError, KeyError):
            current_app.logger.error('Importe inválido para el pago %s.', payment_id)
            return '', 200

        if pago.get('currency_id') != 'ARS' or importe_pago != importe_pedido:
            current_app.logger.error(
                'El importe o moneda del pago %s no coincide con el pedido %s.',
                payment_id,
                pedido_id,
            )
            return '', 200

        if pago.get('status') == 'approved' and pedido['estado'] == ESTADO_PENDIENTE_PAGO:
            supabase.table('pedidos').update({
                'estado': ESTADO_PAGO_APROBADO,
            }).eq('pedido_id', pedido_id).eq('estado', ESTADO_PENDIENTE_PAGO).execute()

        return '', 200
    except requests.RequestException:
        current_app.logger.exception('No se pudo consultar el pago %s en Mercado Pago.', payment_id)
        return jsonify({'error': 'No se pudo consultar el pago en Mercado Pago.'}), 503
    except Exception:
        current_app.logger.exception('No se pudo procesar la notificación de pago %s.', payment_id)
        return jsonify({'error': 'No se pudo procesar la notificación de pago.'}), 500
