from collections import defaultdict
from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from io import BytesIO
import re
import unicodedata
from zipfile import BadZipFile

from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException


CENTAVO = Decimal('0.01')
ENCABEZADOS = {
    'producto': {'suplementos', 'producto', 'productovendido'},
    'precio_costo': {'costo', 'costos', 'preciocosto'},
    'precio_venta': {'venta', 'sventa', 'precioventa'},
    'deben': {'deben', 'deuda', 'debenpesos'},
    'estado': {'estado'},
    'fecha_pago': {'fechadepago', 'fechaventa', 'fecha'},
}


def _normalizar_encabezado(valor):
    texto = unicodedata.normalize('NFKD', str(valor or ''))
    texto = ''.join(caracter for caracter in texto if not unicodedata.combining(caracter))
    return re.sub(r'[^a-z0-9]', '', texto.lower())


def _mapear_encabezados(fila):
    columnas = {}
    for indice, valor in enumerate(fila):
        normalizado = _normalizar_encabezado(valor)
        for campo, alias in ENCABEZADOS.items():
            if normalizado in alias and campo not in columnas:
                columnas[campo] = indice
    requeridos = {'producto', 'precio_costo', 'precio_venta'}
    return columnas if requeridos.issubset(columnas) else None


def _parsear_mes_importacion(valor):
    if not valor:
        return None
    texto = str(valor)
    if not re.fullmatch(r'\d{4}-\d{2}', texto):
        raise ValueError('El mes/año de respaldo debe tener el formato AAAA-MM.')
    try:
        return datetime.strptime(texto, '%Y-%m').date().replace(day=1)
    except ValueError:
        raise ValueError('El mes/año de respaldo no es válido.') from None


def parsear_importe(valor, contexto):
    if valor is None or isinstance(valor, bool):
        raise ValueError(f'Falta un importe válido en {contexto}.')

    if isinstance(valor, (int, float, Decimal)):
        texto = str(valor)
    else:
        texto = str(valor).strip()
        negativo_parentesis = texto.startswith('(') and texto.endswith(')')
        texto = re.sub(r'[^0-9,.\-+]', '', texto)
        if negativo_parentesis and not texto.startswith('-'):
            texto = f'-{texto}'

        if ',' in texto and '.' in texto:
            separador_decimal = ',' if texto.rfind(',') > texto.rfind('.') else '.'
            separador_miles = '.' if separador_decimal == ',' else ','
            texto = texto.replace(separador_miles, '').replace(separador_decimal, '.')
        elif ',' in texto:
            partes = texto.split(',')
            if len(partes) == 2 and len(partes[1]) in (1, 2):
                texto = '.'.join(partes)
            else:
                texto = ''.join(partes)
        elif '.' in texto:
            partes = texto.split('.')
            if len(partes) > 2:
                if len(partes[-1]) in (1, 2):
                    texto = ''.join(partes[:-1]) + '.' + partes[-1]
                else:
                    texto = ''.join(partes)
            elif len(partes) == 2 and len(partes[1]) > 2:
                texto = ''.join(partes)

    try:
        importe = Decimal(texto).quantize(CENTAVO, rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError):
        raise ValueError(f'Importe inválido en {contexto}: {valor!r}.') from None

    if not importe.is_finite():
        raise ValueError(f'Importe inválido en {contexto}: {valor!r}.')
    return importe


def _parsear_fecha(valor, contexto):
    if isinstance(valor, datetime):
        return valor.date()
    if isinstance(valor, date):
        return valor
    if isinstance(valor, str):
        texto = valor.strip()
        for formato in ('%d/%m/%Y', '%d-%m-%Y', '%Y-%m-%d'):
            try:
                return datetime.strptime(texto, formato).date()
            except ValueError:
                continue
    raise ValueError(f'Fecha inválida o vacía en {contexto}: {valor!r}.')


def parsear_excel(archivo, mes_importacion=None):
    fecha_respaldo = _parsear_mes_importacion(mes_importacion)
    try:
        libro = load_workbook(BytesIO(archivo), read_only=True, data_only=True)
    except (BadZipFile, InvalidFileException, OSError, ValueError) as error:
        raise ValueError('El archivo no es un Excel .xlsx válido.') from error

    registros = []
    filas_omitidas = 0
    deudas_como_nota = 0
    filas_fuera_mes = []
    cantidad_filas_fuera_mes = 0
    encontro_encabezados = False

    try:
        for hoja in libro.worksheets:
            columnas = None
            fila_encabezado = None
            for numero_fila, valores in enumerate(
                hoja.iter_rows(min_row=1, max_row=min(20, hoja.max_row or 20), values_only=True),
                start=1,
            ):
                columnas = _mapear_encabezados(valores)
                if columnas:
                    fila_encabezado = numero_fila
                    encontro_encabezados = True
                    break

            if not columnas or fila_encabezado is None:
                continue

            if 'fecha_pago' not in columnas and fecha_respaldo is None:
                raise ValueError(
                    f"El Excel no tiene FECHA DE PAGO en la hoja '{hoja.title}'. "
                    'Selecciona un mes/año para asignarlo a las filas sin fecha.'
                )

            for numero_fila, valores in enumerate(
                hoja.iter_rows(min_row=fila_encabezado + 1, values_only=True),
                start=fila_encabezado + 1,
            ):
                producto_valor = valores[columnas['producto']] if columnas['producto'] < len(valores) else None
                if producto_valor is None or not str(producto_valor).strip():
                    continue

                contexto = f"hoja '{hoja.title}', fila {numero_fila}"
                costo_valor = valores[columnas['precio_costo']] if columnas['precio_costo'] < len(valores) else None
                venta_valor = valores[columnas['precio_venta']] if columnas['precio_venta'] < len(valores) else None
                fecha_valor = (
                    valores[columnas['fecha_pago']]
                    if 'fecha_pago' in columnas and columnas['fecha_pago'] < len(valores)
                    else None
                )
                deben_valor = (
                    valores[columnas['deben']]
                    if 'deben' in columnas and columnas['deben'] < len(valores)
                    else None
                )
                estado_valor = (
                    valores[columnas['estado']]
                    if 'estado' in columnas and columnas['estado'] < len(valores)
                    else None
                )

                try:
                    costo = parsear_importe(costo_valor, f'{contexto}, COSTO')
                    venta = parsear_importe(venta_valor, f'{contexto}, $ VENTA')
                    nota_deuda = ''
                    if deben_valor in (None, ''):
                        deben = Decimal('0.00')
                    elif isinstance(deben_valor, str) and any(
                        caracter.isalpha() for caracter in deben_valor
                    ):
                        deben = Decimal('0.00')
                        nota_deuda = deben_valor.strip()
                    else:
                        deben = parsear_importe(deben_valor, f'{contexto}, DEBEN $')
                    if costo < 0 or venta < 0 or deben < 0:
                        raise ValueError(f'Los importes no pueden ser negativos en {contexto}.')

                    fecha_pago = fecha_respaldo if 'fecha_pago' not in columnas else (
                        fecha_respaldo
                        if fecha_valor is None or not str(fecha_valor).strip()
                        else _parsear_fecha(fecha_valor, f'{contexto}, FECHA DE PAGO')
                    )
                    if fecha_pago is None:
                        raise ValueError(f'Falta FECHA DE PAGO en {contexto}.')
                except ValueError:
                    filas_omitidas += 1
                    continue

                if (
                    fecha_respaldo is not None
                    and fecha_pago.strftime('%Y-%m') != fecha_respaldo.strftime('%Y-%m')
                ):
                    cantidad_filas_fuera_mes += 1
                    if len(filas_fuera_mes) < 20:
                        filas_fuera_mes.append({
                            'hoja': hoja.title,
                            'fila': numero_fila,
                            'producto': str(producto_valor).strip(),
                            'fecha_pago': fecha_pago.isoformat(),
                        })

                if nota_deuda:
                    deudas_como_nota += 1
                estado = str(estado_valor).strip() if estado_valor is not None else ''
                if nota_deuda:
                    estado = ' | '.join(valor for valor in (estado, nota_deuda) if valor)
                registros.append({
                    'producto': str(producto_valor).strip(),
                    'precio_costo': costo,
                    'precio_venta': venta,
                    'deben': deben,
                    'estado': estado or None,
                    'fecha_pago': fecha_pago,
                })
    finally:
        libro.close()

    if not encontro_encabezados:
        raise ValueError(
            'No encontré las columnas SUPLEMENTOS, COSTO y $ VENTA en las primeras 20 filas.'
        )
    if not registros:
        detalle = f' Se omitieron {filas_omitidas} filas incompletas o inválidas.' if filas_omitidas else ''
        raise ValueError(f'El Excel no contiene filas válidas para importar.{detalle}')
    return {
        'registros': registros,
        'filas_omitidas': filas_omitidas,
        'deudas_como_nota': deudas_como_nota,
        'cantidad_filas_fuera_mes': cantidad_filas_fuera_mes,
        'filas_fuera_mes': filas_fuera_mes,
    }


def resumir_ventas(registros, limite_productos=10):
    ventas = sum((Decimal(str(registro.get('precio_venta') or 0)) for registro in registros), Decimal('0'))
    costos = sum((Decimal(str(registro.get('precio_costo') or 0)) for registro in registros), Decimal('0'))
    deuda = sum((Decimal(str(registro.get('deben') or 0)) for registro in registros), Decimal('0'))
    ganancia = ventas - costos
    margen = (ganancia / ventas * 100) if ventas else None

    productos = defaultdict(lambda: {
        'producto': '',
        'unidades': 0,
        'ventas': Decimal('0'),
        'ganancia': Decimal('0'),
    })
    for registro in registros:
        nombre = str(registro.get('producto') or '').strip()
        clave = nombre.casefold()
        resumen = productos[clave]
        resumen['producto'] = resumen['producto'] or nombre
        resumen['unidades'] += 1
        resumen['ventas'] += Decimal(str(registro.get('precio_venta') or 0))
        resumen['ganancia'] += (
            Decimal(str(registro.get('precio_venta') or 0))
            - Decimal(str(registro.get('precio_costo') or 0))
        )

    mas_vendidos = sorted(
        productos.values(),
        key=lambda item: (-item['unidades'], -item['ventas'], item['producto'].casefold()),
    )
    if limite_productos is not None:
        mas_vendidos = mas_vendidos[:limite_productos]

    return {
        'unidades': len(registros),
        'ventas_totales': float(ventas.quantize(CENTAVO, rounding=ROUND_HALF_UP)),
        'costo_total': float(costos.quantize(CENTAVO, rounding=ROUND_HALF_UP)),
        'ganancia_bruta': float(ganancia.quantize(CENTAVO, rounding=ROUND_HALF_UP)),
        'margen_pct': float(margen.quantize(CENTAVO, rounding=ROUND_HALF_UP)) if margen is not None else None,
        'saldo_pendiente': float(deuda.quantize(CENTAVO, rounding=ROUND_HALF_UP)),
        'productos_mas_vendidos': [
            {
                'producto': item['producto'],
                'unidades': item['unidades'],
                'ventas': float(item['ventas'].quantize(CENTAVO, rounding=ROUND_HALF_UP)),
                'ganancia': float(item['ganancia'].quantize(CENTAVO, rounding=ROUND_HALF_UP)),
            }
            for item in mas_vendidos
        ],
    }


def calcular_variaciones(actual, comparacion):
    variaciones = {}
    for campo in ('ventas_totales', 'costo_total', 'ganancia_bruta', 'margen_pct', 'saldo_pendiente', 'unidades'):
        valor_actual = Decimal(str(actual.get(campo) or 0))
        valor_comparacion = Decimal(str(comparacion.get(campo) or 0))
        diferencia = valor_actual - valor_comparacion
        porcentaje = None
        if valor_comparacion != 0:
            porcentaje = diferencia / abs(valor_comparacion) * 100
        elif valor_actual == 0:
            porcentaje = Decimal('0')

        variaciones[campo] = {
            'diferencia': float(diferencia.quantize(CENTAVO, rounding=ROUND_HALF_UP)),
            'variacion_pct': (
                float(porcentaje.quantize(CENTAVO, rounding=ROUND_HALF_UP))
                if porcentaje is not None
                else None
            ),
        }
    return variaciones


def resumir_anio(anio, registros):
    por_mes = defaultdict(list)
    registros_anio = []
    for registro in registros:
        fecha = registro.get('fecha_pago')
        if isinstance(fecha, (date, datetime)):
            mes = fecha.strftime('%Y-%m')
        else:
            mes = str(fecha or '')[:7]
        if mes.startswith(f'{anio:04d}-'):
            por_mes[mes].append(registro)
            registros_anio.append(registro)

    meses = []
    for numero_mes in range(1, 13):
        mes = f'{anio:04d}-{numero_mes:02d}'
        resumen = resumir_ventas(por_mes[mes])
        meses.append({
            'mes': mes,
            'unidades': resumen['unidades'],
            'ventas_totales': resumen['ventas_totales'],
            'costo_total': resumen['costo_total'],
            'ganancia_bruta': resumen['ganancia_bruta'],
            'saldo_pendiente': resumen['saldo_pendiente'],
        })

    meses_con_ventas = [mes for mes in meses if mes['unidades'] > 0]
    mejor_mes = max(meses_con_ventas, key=lambda mes: mes['ganancia_bruta']) if meses_con_ventas else None
    resumen_anual = resumir_ventas(registros_anio, limite_productos=None)
    return {
        'anio': anio,
        'mejor_mes': mejor_mes,
        'meses': meses,
        'productos_mas_vendidos': resumen_anual['productos_mas_vendidos'],
    }
