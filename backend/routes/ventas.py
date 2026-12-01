from datetime import date, datetime, timedelta
import hashlib
import re

from flask import Blueprint, jsonify, request
from werkzeug.utils import secure_filename

from routes.admin import supabase_token_required
from supabase_client import supabase
from ventas_utils import (
    calcular_variaciones,
    parsear_excel,
    resumir_anio,
    resumir_ventas,
)


ventas_bp = Blueprint('ventas', __name__)
TAMANO_MAXIMO_ARCHIVO = 10 * 1024 * 1024
MAXIMO_REGISTROS = 10000
TAMANO_PAGINA = 1000


def _mes_inicio(valor):
    if not re.fullmatch(r'\d{4}-\d{2}', valor or ''):
        raise ValueError('El mes debe tener el formato AAAA-MM.')
    try:
        return datetime.strptime(valor, '%Y-%m').date().replace(day=1)
    except ValueError:
        raise ValueError('El mes indicado no es válido.') from None


def _mes_siguiente(inicio):
    if inicio.month == 12:
        return date(inicio.year + 1, 1, 1)
    return date(inicio.year, inicio.month + 1, 1)


def _mes_anterior(inicio):
    return (inicio - timedelta(days=1)).strftime('%Y-%m')


def _obtener_meses_disponibles():
    meses = set()
    offset = 0
    while True:
        response = (
            supabase.table('ventas')
            .select('fecha_pago')
            .order('fecha_pago')
            .range(offset, offset + TAMANO_PAGINA - 1)
            .execute()
        )
        filas = response.data or []
        meses.update(fila['fecha_pago'][:7] for fila in filas if fila.get('fecha_pago'))
        if len(filas) < TAMANO_PAGINA:
            break
        offset += TAMANO_PAGINA
    return sorted(meses, reverse=True)


def _obtener_ventas_mes(mes):
    inicio = _mes_inicio(mes)
    fin = _mes_siguiente(inicio)
    filas = []
    offset = 0
    while True:
        response = (
            supabase.table('ventas')
            .select('producto, precio_costo, precio_venta, deben, fecha_pago')
            .gte('fecha_pago', inicio.isoformat())
            .lt('fecha_pago', fin.isoformat())
            .order('fecha_pago')
            .range(offset, offset + TAMANO_PAGINA - 1)
            .execute()
        )
        pagina = response.data or []
        filas.extend(pagina)
        if len(pagina) < TAMANO_PAGINA:
            break
        offset += TAMANO_PAGINA
    return filas


def _obtener_ventas_anio(anio):
    inicio = date(anio, 1, 1)
    fin = date(anio + 1, 1, 1)
    filas = []
    offset = 0
    while True:
        response = (
            supabase.table('ventas')
            .select('producto, precio_costo, precio_venta, deben, fecha_pago')
            .gte('fecha_pago', inicio.isoformat())
            .lt('fecha_pago', fin.isoformat())
            .order('fecha_pago')
            .range(offset, offset + TAMANO_PAGINA - 1)
            .execute()
        )
        pagina = response.data or []
        filas.extend(pagina)
        if len(pagina) < TAMANO_PAGINA:
            break
        offset += TAMANO_PAGINA
    return filas


@ventas_bp.route('/ventas/importar', methods=['POST'])
@supabase_token_required
def importar_ventas():
    archivo = request.files.get('file')
    if archivo is None or not archivo.filename:
        return jsonify({'error': 'Selecciona un archivo Excel .xlsx.'}), 400

    nombre_archivo = secure_filename(archivo.filename)
    if not nombre_archivo.lower().endswith('.xlsx'):
        return jsonify({'error': 'El archivo debe tener formato .xlsx.'}), 400

    contenido = archivo.stream.read(TAMANO_MAXIMO_ARCHIVO + 1)
    if not contenido:
        return jsonify({'error': 'El archivo está vacío.'}), 400
    if len(contenido) > TAMANO_MAXIMO_ARCHIVO:
        return jsonify({'error': 'El archivo no puede superar los 10 MB.'}), 413

    mes_importacion = (request.form.get('mes') or '').strip()
    if not mes_importacion:
        return jsonify({
            'error': 'Selecciona el mes/año al que corresponde el archivo para validar sus fechas.'
        }), 400

    try:
        resultado_parseo = parsear_excel(contenido, mes_importacion)
    except ValueError as error:
        return jsonify({'error': str(error)}), 400

    registros = resultado_parseo['registros']
    filas_omitidas = resultado_parseo['filas_omitidas']
    deudas_como_nota = resultado_parseo['deudas_como_nota']
    cantidad_filas_fuera_mes = resultado_parseo['cantidad_filas_fuera_mes']
    if cantidad_filas_fuera_mes:
        filas_fuera_mes = resultado_parseo['filas_fuera_mes']
        detalle = '; '.join(
            f"hoja '{fila['hoja']}', fila {fila['fila']} "
            f"({fila['fecha_pago']}): {fila['producto']}"
            for fila in filas_fuera_mes
        )
        filas_adicionales = cantidad_filas_fuera_mes - len(filas_fuera_mes)
        if filas_adicionales:
            detalle += f'; y {filas_adicionales} filas más'
        return jsonify({
            'error': (
                f'No se importó el archivo: {cantidad_filas_fuera_mes} filas tienen '
                f'FECHA DE PAGO fuera de {mes_importacion}. Corrige esas fechas en el '
                f'Excel y vuelve a cargarlo. Filas: {detalle}.'
            ),
            'cantidad_filas_fuera_mes': cantidad_filas_fuera_mes,
            'filas_fuera_mes': filas_fuera_mes,
        }), 400

    if len(registros) > MAXIMO_REGISTROS:
        return jsonify({'error': f'El archivo supera el límite de {MAXIMO_REGISTROS} filas de ventas.'}), 400

    archivo_hash = hashlib.sha256(contenido).hexdigest()
    try:
        existente = (
            supabase.table('ventas_importaciones')
            .select('importacion_id')
            .eq('archivo_sha256', archivo_hash)
            .limit(1)
            .execute()
        )
        if existente.data:
            return jsonify({'error': 'Este mismo archivo ya fue importado.'}), 409

        meses = sorted({
            registro['fecha_pago'].strftime('%Y-%m')
            for registro in registros
        })
        importacion = supabase.table('ventas_importaciones').insert({
            'archivo_sha256': archivo_hash,
            'archivo_nombre': nombre_archivo,
            'cantidad_registros': len(registros),
            'meses': meses,
        }).execute()
        if not importacion.data:
            return jsonify({'error': 'No se pudo registrar la importación.'}), 500

        importacion_id = importacion.data[0]['importacion_id']
        filas = [{
            'importacion_id': importacion_id,
            'producto': registro['producto'],
            'precio_costo': str(registro['precio_costo']),
            'precio_venta': str(registro['precio_venta']),
            'deben': str(registro['deben']),
            'estado': registro['estado'],
            'fecha_pago': registro['fecha_pago'].isoformat(),
        } for registro in registros]

        try:
            supabase.table('ventas').insert(filas).execute()
        except Exception as error:
            try:
                supabase.table('ventas_importaciones').delete().eq(
                    'importacion_id',
                    importacion_id,
                ).execute()
            except Exception as cleanup_error:
                return jsonify({
                    'error': 'No se guardaron las ventas y no se pudo limpiar el registro de importación.',
                    'details': str(error),
                    'cleanup_details': str(cleanup_error),
                }), 500
            return jsonify({'error': f'No se pudieron guardar las ventas: {error}'}), 500

        return jsonify({
            'mensaje': 'Ventas importadas correctamente.',
            'registros': len(registros),
            'filas_omitidas': filas_omitidas,
            'deudas_como_nota': deudas_como_nota,
            'meses': meses,
        }), 201
    except Exception as error:
        return jsonify({'error': f'No se pudo completar la importación: {error}'}), 500


@ventas_bp.route('/ventas/meses', methods=['GET'])
@supabase_token_required
def obtener_meses_ventas():
    try:
        return jsonify({'meses': _obtener_meses_disponibles()}), 200
    except Exception as error:
        return jsonify({'error': f'No se pudieron consultar los meses importados: {error}'}), 500


@ventas_bp.route('/ventas/analisis', methods=['GET'])
@supabase_token_required
def obtener_analisis_ventas():
    try:
        meses_disponibles = _obtener_meses_disponibles()
        mes = request.args.get('mes') or (
            meses_disponibles[0] if meses_disponibles else date.today().strftime('%Y-%m')
        )
        inicio_mes = _mes_inicio(mes)
        mes_comparacion = request.args.get('comparar') or _mes_anterior(inicio_mes)
        _mes_inicio(mes_comparacion)

        actual = resumir_ventas(_obtener_ventas_mes(mes))
        comparacion = resumir_ventas(_obtener_ventas_mes(mes_comparacion))
        return jsonify({
            'mes': mes,
            'mes_comparacion': mes_comparacion,
            'actual': actual,
            'comparacion': comparacion,
            'variaciones': calcular_variaciones(actual, comparacion),
        }), 200
    except ValueError as error:
        return jsonify({'error': str(error)}), 400
    except Exception as error:
        return jsonify({'error': f'No se pudo generar el análisis de ventas: {error}'}), 500


@ventas_bp.route('/ventas/analisis-anual', methods=['GET'])
@supabase_token_required
def obtener_analisis_anual_ventas():
    try:
        anio_solicitado = request.args.get('anio')
        if anio_solicitado:
            if not re.fullmatch(r'\d{4}', anio_solicitado):
                raise ValueError('El año debe tener el formato AAAA.')
            anio = int(anio_solicitado)
        else:
            meses_disponibles = _obtener_meses_disponibles()
            anio = int(meses_disponibles[0][:4]) if meses_disponibles else date.today().year

        if anio < 1 or anio > 9998:
            raise ValueError('El año indicado no es válido.')

        return jsonify(resumir_anio(anio, _obtener_ventas_anio(anio))), 200
    except ValueError as error:
        return jsonify({'error': str(error)}), 400
    except Exception as error:
        return jsonify({'error': f'No se pudo generar el análisis anual: {error}'}), 500
