#Con esto importamos lo necesario para crear rutas en Flask
from flask import Blueprint, request, jsonify
from supabase_client import supabase
# Importamos el decorador para proteger las rutas
from routes.admin import supabase_token_required
from productos_utils import normalizar_descripcion_destacada

# Creamos el blueprint para las rutas de productos
producto_bp = Blueprint('producto', __name__)

def resolver_marca_id(nombre):
    nombre = str(nombre or '').strip()
    if not nombre:
        return None

    marca = (
        supabase.table('marcas')
        .select('marca_id')
        .ilike('nombre', nombre)
        .limit(1)
        .execute()
    )
    if marca.data:
        return marca.data[0]['marca_id']

    nueva_marca = supabase.table('marcas').insert({'nombre': nombre}).execute()
    if not nueva_marca.data:
        raise ValueError('No se pudo crear la marca')
    return nueva_marca.data[0]['marca_id']

# =========================
# Endpoint: Obtener producto por Id
# =========================
@producto_bp.route('/producto/<int:producto_id>', methods=['GET'])
def obtener_productos(producto_id):
    try:
        #Obtenemos el producto por su id con todos sus campos
        response = supabase.table('productos').select('*, marcas(nombre)').eq('producto_id', producto_id).execute()
        if response.data:
            return jsonify(response.data[0]), 200
        else:
            return jsonify({'error': 'Producto no encontrado'}), 404
    except Exception as e:
        return jsonify({'error': str(e)}), 500
    
# =========================
# Endpoint: Actualizar producto por Id
# =========================
@producto_bp.route('/producto/<int:producto_id>', methods=['PUT'])
@supabase_token_required
def actualizar_producto(producto_id):
    data = request.get_json()
    
    # Validar que se envió data
    if not data:
        return jsonify({'error': 'No se enviaron datos para actualizar'}), 400
    
    # --- INICIO: Conversión explícita de booleanos ---
    # Asegurarse de que los campos booleanos se manejen correctamente
    if 'activo' in data:
        data['activo'] = data['activo'] if isinstance(data['activo'], bool) else str(data['activo']).lower() in ['true', '1', 't', 'y', 'yes']

    if 'destacado' in data:
        data['destacado'] = data['destacado'] if isinstance(data['destacado'], bool) else str(data['destacado']).lower() in ['true', '1', 't', 'y', 'yes']

    # Posición en la página de inicio: número entero, o vacío (None) = sin posición fija
    if 'orden_destacado' in data:
        valor_orden = data['orden_destacado']
        if valor_orden is None or str(valor_orden).strip() == '':
            data['orden_destacado'] = None
        else:
            try:
                data['orden_destacado'] = int(valor_orden)
            except (ValueError, TypeError):
                return jsonify({'error': 'La posición en destacados debe ser un número entero'}), 400

    if 'descripcion_destacada' in data:
        try:
            data['descripcion_destacada'] = normalizar_descripcion_destacada(data['descripcion_destacada'])
        except ValueError as error:
            return jsonify({'error': str(error)}), 400

    if data.get('destacado') is True and not data.get('descripcion_destacada'):
        return jsonify({'error': 'Se requiere una descripción breve para destacar el producto'}), 400

    allowed_fields = {
        'nombre', 'descripcion', 'descripcion_destacada', 'precio', 'stock', 'imagen_url',
        'activo', 'destacado', 'orden_destacado', 'mostrar_ultimas', 'mostrar_sin_stock',
        'categoria_id', 'marca_id', 'marca_nombre'
    }
    data = {key: value for key, value in data.items() if key in allowed_fields}
    
    # --- FIN: Conversión explícita de booleanos ---

    # Opcional: eliminar campos que no deben actualizarse
    data.pop('producto_id', None)
    data.pop('created_at', None)
    data.pop('updated_at', None)
    
    try:
        if 'marca_nombre' in data:
            data['marca_id'] = resolver_marca_id(data.pop('marca_nombre'))
        response = supabase.table('productos').update(data).eq('producto_id', producto_id).execute()
        if response.data:
            return jsonify(response.data[0]), 200

        updated_product = supabase.table('productos').select('*').eq('producto_id', producto_id).execute()
        if updated_product.data:
            return jsonify(updated_product.data[0]), 200

        return jsonify({'error': 'Producto no encontrado'}), 404
    except Exception as e:
        return jsonify({'error': str(e)}), 500
    
# =========================
# Endpoint: Eliminar producto por Id (hard delete)
# =========================
@producto_bp.route('/producto/<int:producto_id>', methods=['DELETE'])
@supabase_token_required
def eliminar_producto(producto_id):
    try: 
        # Hard delete: elimina completamente el producto y sus imágenes asociadas
        # Intentamos eliminar las imágenes asociadas (si la tabla existe)
        try:
            supabase.table('producto_imagenes').delete().eq('producto_id', producto_id).execute()
        except Exception as img_error:
            # Si falla por tabla no existente, continuamos
            print(f'Advertencia al eliminar imágenes: {img_error}')
        
        # Luego eliminamos el producto
        response = supabase.table('productos').delete().eq('producto_id', producto_id).execute()
        if response.data:
            return jsonify({'message': 'Producto eliminado correctamente'}), 200
        else:
            return jsonify({'error': 'Producto no encontrado'}), 404
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# =========================
# Endpoint: Crear producto
# =========================
@producto_bp.route('/producto', methods=['POST'])
@supabase_token_required
def crear_producto():
    data = request.get_json()

    required_fields = [
        'nombre',
        'descripcion',
        'precio',
        'stock',
        'imagen_url'
    ]

    # Validar presencia de campos obligatorios
    for i in required_fields:
        if i not in data:
            return jsonify({'error': f'El campo {i} es obligatorio'}), 400

    # Validaciones específicas
    if not isinstance(data['nombre'], str) or not data['nombre'].strip():
        return jsonify({'error': 'El nombre debe ser un texto no vacío'}), 400
    if not isinstance(data['descripcion'], str) or not data['descripcion'].strip():
        return jsonify({'error': 'La descripción debe ser un texto no vacío'}), 400
    try:
        precio = float(data['precio'])
    except (ValueError, TypeError):
        return jsonify({'error': 'El precio debe ser un número válido'}), 400
    try:
        stock = int(data['stock'])
    except (ValueError, TypeError):
        return jsonify({'error': 'El stock debe ser un número entero válido'}), 400
    if not isinstance(data['imagen_url'], str) or not data['imagen_url'].strip():
        return jsonify({'error': 'La imagen_url es obligatoria'}), 400

    destacado = str(data.get('destacado', False)).lower() in ['true', '1', 't', 'y', 'yes']
    try:
        descripcion_destacada = normalizar_descripcion_destacada(data.get('descripcion_destacada'))
    except ValueError as error:
        return jsonify({'error': str(error)}), 400
    if destacado and not descripcion_destacada:
        return jsonify({'error': 'Se requiere una descripción breve para destacar el producto'}), 400

    # Construir objeto solo con los campos reales
    producto = {
        'nombre': data['nombre'],
        'descripcion': data['descripcion'],
        'descripcion_destacada': descripcion_destacada,
        'precio': precio,
        'stock': stock,
        'imagen_url': data['imagen_url'],
        'activo': str(data.get('activo', True)).lower() in ['true', '1', 't', 'y', 'yes'],
        'destacado': destacado,
        'mostrar_ultimas': str(data.get('mostrar_ultimas', False)).lower() in ['true', '1', 't', 'y', 'yes'],
        'mostrar_sin_stock': str(data.get('mostrar_sin_stock', False)).lower() in ['true', '1', 't', 'y', 'yes']
    }
    if 'marca_nombre' in data:
        producto['marca_id'] = resolver_marca_id(data['marca_nombre'])
    if data.get('categoria_id'):
        producto['categoria_id'] = data['categoria_id']
    if data.get('marca_id'):
        producto['marca_id'] = data['marca_id']
    if data.get('orden_destacado') not in (None, ''):
        try:
            producto['orden_destacado'] = int(data['orden_destacado'])
        except (ValueError, TypeError):
            return jsonify({'error': 'La posición en destacados debe ser un número entero'}), 400

    try:
        response = supabase.table('productos').insert(producto).execute()
        if response.data:
            # Retorna el producto creado con su ID
            return jsonify(response.data[0]), 201
        else:
            return jsonify({'error': 'Error al crear el producto'}), 500
    except Exception as e:
        return jsonify({'error': str(e)}), 500
    
# =========================
# Endpoint: Filtrar productos
# =========================
@producto_bp.route('/productos', methods=['GET'])
def filtrar_productos():
    try:
        args = request.args
        incluir_inactivos = args.get('incluir_inactivos', '').lower() == 'true'

        # Orden: solo columnas permitidas; por defecto, los más nuevos primero
        columnas_orden = {'producto_id', 'nombre', 'precio', 'stock', 'created_at'}
        sort_by = args.get('sort_by', 'producto_id')
        if sort_by not in columnas_orden:
            sort_by = 'producto_id'
        order = args.get('order', 'desc' if 'sort_by' not in args else 'asc')

        def construir_query():
            query = supabase.table('productos').select('*, marcas(nombre)')
            if 'nombre' in args:
                query = query.ilike('nombre', f"%{args['nombre']}%")
            if 'categoria_id' in args:
                query = query.eq('categoria_id', args['categoria_id'])
            if 'precio_min' in args:
                query = query.gte('precio', args['precio_min'])
            if 'precio_max' in args:
                query = query.lte('precio', args['precio_max'])
            if 'destacado' in args:
                query = query.eq('destacado', args['destacado'].lower() == 'true')
            if not incluir_inactivos:
                query = query.eq('activo', True)
            return query.order(sort_by, desc=(order == 'desc'))

        if 'limit' in args or not incluir_inactivos:
            # Modo paginado (front público): por defecto 20, máximo 100
            try:
                limit = int(args.get('limit', 20))
                offset = int(args.get('offset', 0))
                if limit < 1 or limit > 100:
                    return jsonify({'error': 'El limit debe estar entre 1 y 100'}), 400
                if offset < 0:
                    return jsonify({'error': 'El offset no puede ser negativo'}), 400
            except ValueError:
                return jsonify({'error': 'Limit y offset deben ser números enteros'}), 400
            datos = construir_query().range(offset, offset + limit - 1).execute().data
        else:
            # Panel (incluir_inactivos=true sin limit): trae TODOS en tandas de 1000
            datos = []
            desde = 0
            paso = 1000
            while True:
                tanda = construir_query().range(desde, desde + paso - 1).execute().data
                datos.extend(tanda)
                if len(tanda) < paso:
                    break
                desde += paso

        result = jsonify(datos)
        if not incluir_inactivos:
            result.headers['Cache-Control'] = 'public, max-age=30, stale-while-revalidate=120'
        return result, 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# =========================
# Endpoint: Obtener productos destacados
# =========================
@producto_bp.route('/productos/destacados', methods=['GET'])
def obtener_productos_destacados():
    try:
        query = supabase.table('productos').select('*').eq('destacado', True).eq('activo', True)

        # Orden elegido desde el panel (1, 2, 3...). Los que no tienen posición van al final
        # (en PostgreSQL los NULL quedan últimos en orden ascendente), más nuevos primero.
        query = query.order('orden_destacado', desc=False).order('created_at', desc=True)
        
        # Limitar a 8 productos destacados
        limit = int(request.args.get('limit', 8))
        query = query.limit(limit)
        
        response = query.execute()
        result = jsonify(response.data)
        result.headers['Cache-Control'] = 'public, max-age=30, stale-while-revalidate=120'
        return result, 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500