DESCRIPCION_DESTACADA_MAX_LENGTH = 160


def normalizar_descripcion_destacada(valor):
    if valor is None:
        return None
    if not isinstance(valor, str):
        raise ValueError('La descripción breve debe ser un texto')

    descripcion = ' '.join(valor.split())
    if len(descripcion) > DESCRIPCION_DESTACADA_MAX_LENGTH:
        raise ValueError(
            f'La descripción breve no puede superar {DESCRIPCION_DESTACADA_MAX_LENGTH} caracteres'
        )
    return descripcion or None
