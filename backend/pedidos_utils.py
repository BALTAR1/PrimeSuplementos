from decimal import Decimal, InvalidOperation, ROUND_HALF_UP


CENTAVO = Decimal('0.01')
TOTAL_MAXIMO = Decimal('9999999999.99')
ESTADOS_PEDIDO = (
    'Pendiente de confirmación',
    'Pendiente de pago',
    'En preparación',
    'Entregado',
    'Cancelado',
)


def _texto_requerido(valor, campo, maximo):
    if not isinstance(valor, str):
        raise ValueError(f'El campo {campo} no es válido.')
    texto = valor.strip()
    if not texto or len(texto) > maximo:
        raise ValueError(f'El campo {campo} no es válido.')
    return texto


def _importe(valor, campo):
    if valor is None or isinstance(valor, bool):
        raise ValueError(f'El importe de {campo} no es válido.')
    try:
        importe = Decimal(str(valor)).quantize(CENTAVO, rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError):
        raise ValueError(f'El importe de {campo} no es válido.') from None
    if not importe.is_finite() or importe < 0:
        raise ValueError(f'El importe de {campo} no es válido.')
    return importe


def _cantidad(valor, campo):
    if valor is None or isinstance(valor, bool):
        raise ValueError(f'La cantidad de {campo} no es válida.')
    try:
        cantidad = Decimal(str(valor))
    except (InvalidOperation, ValueError):
        raise ValueError(f'La cantidad de {campo} no es válida.') from None
    if (
        not cantidad.is_finite()
        or cantidad != cantidad.to_integral_value()
        or cantidad < 1
        or cantidad > 999
    ):
        raise ValueError(f'La cantidad de {campo} no es válida.')
    return int(cantidad)


def _identificador(valor, campo):
    if valor is None:
        return None
    if isinstance(valor, bool):
        raise ValueError(f'El identificador de {campo} no es válido.')
    try:
        identificador = int(valor)
    except (InvalidOperation, TypeError, ValueError):
        raise ValueError(f'El identificador de {campo} no es válido.') from None
    if identificador < 1 or str(identificador) != str(valor).strip():
        raise ValueError(f'El identificador de {campo} no es válido.')
    return identificador


def _caracteristicas(valor):
    if valor is None:
        return None
    if isinstance(valor, str):
        texto = valor.strip()
        return texto[:500] or None
    if isinstance(valor, dict):
        resultado = {}
        for clave, dato in list(valor.items())[:20]:
            if dato is None:
                continue
            resultado[str(clave)[:80]] = str(dato)[:120]
        return resultado or None
    raise ValueError('Las características del producto no son válidas.')


def _componentes(valor):
    if valor is None:
        return []
    if not isinstance(valor, list) or len(valor) > 50:
        raise ValueError('Los productos del combo no son válidos.')

    resultado = []
    for componente in valor:
        if not isinstance(componente, dict):
            raise ValueError('Los productos del combo no son válidos.')
        producto = componente.get('productos')
        producto = producto if isinstance(producto, dict) else {}
        nombre = producto.get('nombre') or componente.get('nombre') or 'Producto'
        marca = producto.get('marca') or componente.get('marca')
        resultado.append({
            'nombre': _texto_requerido(nombre, 'producto del combo', 200),
            'marca': str(marca).strip()[:100] if marca else None,
            'cantidad': _cantidad(componente.get('cantidad', 1), 'producto del combo'),
        })
    return resultado


def preparar_pedido(payload):
    if not isinstance(payload, dict):
        raise ValueError('Los datos del pedido no son válidos.')
    items = payload.get('items')
    if not isinstance(items, list) or not items or len(items) > 100:
        raise ValueError('El pedido debe contener entre 1 y 100 productos.')

    detalle = []
    total = Decimal('0.00')
    for indice, item in enumerate(items, start=1):
        if not isinstance(item, dict):
            raise ValueError(f'El producto {indice} no es válido.')

        nombre = _texto_requerido(item.get('nombre'), f'nombre del producto {indice}', 200)
        cantidad = _cantidad(item.get('cantidad'), nombre)
        precio = _importe(item.get('precio'), nombre)
        producto_id = _identificador(item.get('producto_id'), 'producto')
        combo_id = _identificador(item.get('combo_id'), 'combo')
        if producto_id is not None and combo_id is not None:
            raise ValueError('Cada artículo debe ser un producto o un combo.')
        subtotal = (precio * cantidad).quantize(CENTAVO, rounding=ROUND_HALF_UP)
        total += subtotal

        item_detalle = {
            'nombre': nombre,
            'cantidad': cantidad,
            'precio': str(precio),
            'subtotal': str(subtotal),
            'tipo': 'combo' if combo_id is not None else 'producto',
            'caracteristicas': _caracteristicas(item.get('caracteristicas')),
            'componentes': _componentes(item.get('productos')),
        }
        if producto_id is not None:
            item_detalle['producto_id'] = producto_id
        if combo_id is not None:
            item_detalle['combo_id'] = combo_id
        detalle.append(item_detalle)

    if total > TOTAL_MAXIMO:
        raise ValueError('El total del pedido supera el límite permitido.')

    return {
        'detalle': detalle,
        'total': total.quantize(CENTAVO, rounding=ROUND_HALF_UP),
    }


def codigo_pedido(pedido_id):
    return f'PED-{int(pedido_id):06d}'
