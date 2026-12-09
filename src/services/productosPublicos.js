// Servicio para obtener productos públicos directamente desde Supabase
// Este servicio se usa en páginas públicas que no requieren autenticación
import { supabase } from '../lib/supabaseCliente.js';
 
const API_BASE_URL = import.meta.env.PUBLIC_API_URL || 'http://localhost:5000';
 
/**
 * Función auxiliar para reintentar consultas fallidas
 * @param {Function} fn - Función asíncrona a ejecutar
 * @param {number} retries - Número de reintentos (default: 2)
 * @param {number} delay - Delay entre reintentos en ms (default: 1000)
 */
const retryQuery = async (fn, retries = 2, delay = 1000) => {
    let lastError;
    for (let i = 0; i <= retries; i++) {
        try {
            return await fn();
        } catch (error) {
            lastError = error;
            if (i < retries) {
                // Esperar antes de reintentar
                await new Promise(resolve => setTimeout(resolve, delay));
                console.warn(`Reintento ${i + 1}/${retries} después de error:`, error.message);
            }
        }
    }
    throw lastError;
};
 
/**
 * Aplica el filtro de vigencia a una consulta de ofertas o combos.
 * - Sin fecha_inicio / fecha_fin (null) => se considera vigente.
 * - fecha_fin se compara contra el INICIO del día de hoy, así una oferta que
 *   termina "hoy" (fecha guardada a las 00:00 UTC) sigue vigente todo ese día.
 * Dos .or() consecutivos se combinan con AND.
 */
const aplicarVigencia = (query) => {
    const ahora = new Date().toISOString();
    const hoy = ahora.slice(0, 10); // YYYY-MM-DD
    return query
        .or(`fecha_inicio.is.null,fecha_inicio.lte.${ahora}`)
        .or(`fecha_fin.is.null,fecha_fin.gte.${hoy}`);
};
 
/**
 * La tabla productos NO tiene columna "marca", solo marca_id.
 * Esta función toma el join marcas(nombre) y lo deja como producto.marca (texto)
 * para que los componentes (ComboCard, etc.) sigan funcionando igual.
 */
const aplanarMarca = (producto) => {
    if (!producto) return producto;
    const { marcas, ...resto } = producto;
    return { ...resto, marca: marcas?.nombre || null };
};

// ---------------------------------------------------------------------------
// Ayudas para el buscador
// ---------------------------------------------------------------------------

/**
 * Saca caracteres que rompen los filtros de Supabase (comas, paréntesis, comillas, %, *)
 */
const limpiarTermino = (termino) => termino.replace(/[,()%*\\"]/g, ' ').trim();

/**
 * Pasa a minúsculas y quita tildes, para comparar "Proteína" con "proteina"
 */
const normalizar = (texto) => String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * true si alguna palabra del texto EMPIEZA con el término.
 * Ej: "Star Nutrition" + "star" → true, "nut" → true, "tion" → false
 */
const empiezaPalabra = (texto, termino) => {
    const buscado = normalizar(termino);
    return normalizar(texto)
        .split(/\s+/)
        .some(palabra => palabra.startsWith(buscado));
};

/**
 * Lista de marcas: se pide UNA sola vez y se guarda, así buscar no hace consultas extra
 */
let marcasEnMemoria = null;
const obtenerMarcasEnMemoria = async () => {
    if (marcasEnMemoria) return marcasEnMemoria;
    const { data, error } = await supabase.from('marcas').select('marca_id, nombre');
    if (error || !data) return [];
    marcasEnMemoria = data;
    return data;
};

/**
 * Lista de categorías: se pide UNA sola vez y se guarda
 */
let categoriasEnMemoria = null;
const obtenerCategoriasEnMemoria = async () => {
    if (categoriasEnMemoria) return categoriasEnMemoria;
    const { data, error } = await supabase.from('categorias').select('categoria_id, nombre');
    if (error || !data) return [];
    categoriasEnMemoria = data;
    return data;
};

/**
 * Condiciones para UNA palabra de la lupa: el nombre del producto, la marca
 * o la categoría deben EMPEZAR con esa palabra (no se mira la descripción).
 * Para el nombre: "star..." al inicio, o " star..." después de un espacio.
 */
const condicionesEmpiezaCon = (termino, marcas, categorias = []) => {
    const condiciones = [
        `nombre.ilike.${termino}*`,
        `nombre.ilike."* ${termino}*"`
    ];

    const idsMarcas = marcas
        .filter(marca => empiezaPalabra(marca.nombre, termino))
        .map(marca => marca.marca_id);

    if (idsMarcas.length > 0) {
        condiciones.push(`marca_id.in.(${idsMarcas.join(',')})`);
    }

    // Categorías: si la palabra coincide con el comienzo de una categoría, trae sus productos
    const idsCategorias = categorias
        .filter(categoria => empiezaPalabra(categoria.nombre, termino))
        .map(categoria => categoria.categoria_id);

    if (idsCategorias.length > 0) {
        condiciones.push(`categoria_id.in.(${idsCategorias.join(',')})`);
    }

    return condiciones;
};

/**
 * Condiciones para búsquedas con comas (palabras clave de categoría):
 * el texto puede estar en cualquier parte del nombre, la descripción o la marca.
 */
const condicionesContiene = (termino, marcas) => {
    const condiciones = [
        `nombre.ilike.*${termino}*`,
        `descripcion.ilike.*${termino}*`
    ];

    const ids = marcas
        .filter(marca => normalizar(marca.nombre).includes(normalizar(termino)))
        .map(marca => marca.marca_id);

    if (ids.length > 0) {
        condiciones.push(`marca_id.in.(${ids.join(',')})`);
    }

    return condiciones;
};
 
/**
 * Servicio para consultas públicas de productos
 * No requiere autenticación, ideal para el catálogo público
 */
export const productosPublicosService = {
    /**
     * Obtiene productos con filtros y paginación
     * @param {Object} opciones - Opciones de filtrado y paginación
     * @param {number} opciones.pagina - Número de página (empieza en 1)
     * @param {number} opciones.porPagina - Cantidad de productos por página (default: 12)
     * @param {number} opciones.categoria_id - ID de categoría para filtrar
     * @param {number[]} opciones.marca_ids - IDs de marcas para filtrar
     * @param {number} opciones.precioMin - Precio mínimo
     * @param {number} opciones.precioMax - Precio máximo
     * @param {string} opciones.busqueda - Texto de búsqueda (nombre, marca o categoría, por comienzo de palabra)
     * @param {string} opciones.ordenar - Campo para ordenar (nombre, precio, created_at)
     * @param {boolean} opciones.ordenAsc - true = ascendente, false = descendente
     * @param {boolean} opciones.soloOfertas - true = solo productos con ofertas activas
     * @returns {Promise<{productos: Array, total: number, paginas: number}>}
     */
    obtenerConFiltros: async (opciones = {}) => {
        const {
            pagina = 1,
            porPagina = 12,
            categoria_id = null,
            marca_ids = [],
            precioMin = null,
            precioMax = null,
            busqueda = '',
            ordenar = 'nombre',
            ordenAsc = true,
            soloOfertas = false
        } = opciones;
        // Calcula el rango para la paginación
        const desde = (pagina - 1) * porPagina;
        const hasta = desde + porPagina - 1;
 
        // Para el catálogo normal, las ofertas se cargan en paralelo con los productos.
        // Solo "Solo Ofertas" necesita esperar sus IDs antes de filtrar y paginar.
        const ofertasPromise = (async () => {
            try {
                const { data, error } = await aplicarVigencia(
                    supabase.from('ofertas').select('*').eq('activo', true)
                );
                if (error) {
                    console.error('Error al cargar ofertas:', error);
                    return [];
                }
                return data || [];
            } catch (err) {
                console.error('Excepción al cargar ofertas:', err);
                return [];
            }
        })();
        let ofertasActivas = soloOfertas ? await ofertasPromise : [];
 
        const idsConOferta = [...new Set(ofertasActivas.map(o => o.producto_id))];
 
        // Si piden solo ofertas y no hay ninguna vigente, no hace falta consultar productos
        if (soloOfertas && idsConOferta.length === 0) {
            return { productos: [], total: 0, paginas: 0, paginaActual: pagina, porPagina };
        }
 
        // 2) Construye la consulta base
        let query = supabase
            .from('productos')
            .select(`
                producto_id,
                nombre,
                precio,
                imagen_url,
                stock,
                mostrar_sin_stock,
                mostrar_ultimas,
                marca_id,
                categorias (
                    categoria_id,
                    nombre
                ),
                marcas (
                    marca_id,
                    nombre
                )
            `, { count: 'exact' })
            .eq('activo', true); // Solo productos activos
 
        // Solo productos que tienen una oferta vigente (filtrado ANTES de paginar)
        if (soloOfertas) {
            query = query.in('producto_id', idsConOferta);
        }
 
        // Aplica filtros
        if (categoria_id) {
            query = query.eq('categoria_id', categoria_id);
        }
 
        if (Array.isArray(marca_ids) && marca_ids.length > 0) {
            query = query.in('marca_id', marca_ids);
        }
 
        if (precioMin !== null && precioMin > 0) {
            query = query.gte('precio', precioMin);
        }
 
        if (precioMax !== null && precioMax > 0) {
            query = query.lte('precio', precioMax);
        }
 
        if (busqueda && busqueda.trim() !== '') {
            const marcas = await obtenerMarcasEnMemoria();
            const categorias = await obtenerCategoriasEnMemoria();

            if (busqueda.includes(',')) {
                // Con comas (palabras clave de categoría): alcanza con que coincida CUALQUIERA,
                // en cualquier parte del nombre, la descripción o la marca
                const frases = busqueda.split(',').map(limpiarTermino).filter(p => p !== '');
                if (frases.length > 0) {
                    const condiciones = frases.flatMap(frase => condicionesContiene(frase, marcas));
                    query = query.or(condiciones.join(','));
                }
            } else {
                // Sin comas (lupa y buscador lateral): TODAS las palabras deben coincidir,
                // cada una con el COMIENZO de una palabra del nombre, de la marca o de la categoría.
                // Ej: "star" → marca Star Nutrition · "star nut" → también Star Nutrition
                //     "gold whey" → whey de la marca Gold
                //     "proteina" → productos de la categoría Proteínas
                const palabras = limpiarTermino(busqueda).split(/\s+/).filter(p => p !== '');
                palabras.forEach((palabra) => {
                    query = query.or(condicionesEmpiezaCon(palabra, marcas, categorias).join(','));
                });
            }
        }
 
        // Aplica ordenamiento
        query = query.order(ordenar, { ascending: ordenAsc });
 
        // Aplica paginación
        query = query.range(desde, hasta);

        // Productos y datos complementarios se solicitan en paralelo.
        const combosPromise = (async () => {
            try {
                const { data, error } = await supabase
                    .from('combos')
                    .select(`
                        combo_id,
                        nombre,
                        precio_combo,
                        activo,
                        productos:combo_productos(
                            cantidad,
                            producto_id
                        )
                    `)
                    .eq('activo', true);

                if (error) {
                    console.error('Error al cargar combos:', error);
                    return [];
                }
                return data || [];
            } catch (err) {
                console.error('Excepción al cargar combos:', err);
                return [];
            }
        })();

        const productosPromise = retryQuery(async () => {
            const queryResult = await query;
            if (queryResult.error) {
                throw queryResult.error;
            }
            return queryResult;
        });
        const [result, ofertasResultado, combosActivos] = await Promise.all([
            productosPromise,
            soloOfertas ? Promise.resolve(ofertasActivas) : ofertasPromise,
            combosPromise
        ]);
        ofertasActivas = ofertasResultado;
        const { data, count } = result;
 
        // Crear mapa de ofertas por producto_id
        const ofertasMap = {};
        (ofertasActivas || []).forEach(oferta => {
            ofertasMap[oferta.producto_id] = oferta;
        });
 
        // Crear mapa de combos por producto_id
        const combosMap = {};
        (combosActivos || []).forEach(combo => {
            combo.productos?.forEach(cp => {
                if (!combosMap[cp.producto_id]) {
                    combosMap[cp.producto_id] = [];
                }
                combosMap[cp.producto_id].push({
                    combo_id: combo.combo_id,
                    nombre: combo.nombre,
                    precio_combo: combo.precio_combo
                });
            });
        });
 
        // Procesa los productos para agregar la imagen principal, ofertas y combos
        const productosFormateados = (data || []).map(producto => {
            // Usa imagen_url del producto o la primera imagen de producto_imagenes
            const imagenPrincipal = producto.imagen_url || producto.imagenes?.[0]?.url || '/images/placeholder.svg';
 
            // Buscar oferta activa para este producto
            const ofertaActiva = ofertasMap[producto.producto_id];
 
            // Calcular precio con descuento si hay oferta
            let precioConDescuento = null;
            let descuento = null;
            if (ofertaActiva) {
                // Intenta obtener el descuento (puede ser descuento_porcentaje o descuento)
                descuento = Number(ofertaActiva.descuento_porcentaje || ofertaActiva.descuento);
                if (descuento) {
                    precioConDescuento = producto.precio * (1 - descuento / 100);
                }
            }
 
            // Obtener combos de este producto
            const combosProducto = combosMap[producto.producto_id] || [];
 
            return {
                ...producto,
                imagen_principal: imagenPrincipal,
                categoria_nombre: producto.categorias?.nombre || 'Sin categoría',
                marca: producto.marcas?.nombre || null,
                todas_imagenes: [], // Vaciado temporalmente
                // Datos de oferta
                tiene_oferta: !!ofertaActiva && !!descuento,
                descuento: descuento,
                precio_con_descuento: precioConDescuento,
                precio_original: producto.precio,
                // Datos de combos
                tiene_combo: combosProducto.length > 0,
                combos: combosProducto
            };
        });
 
        // El total ya viene filtrado desde la base (incluye "Solo Ofertas")
        return {
            productos: productosFormateados,
            total: count || 0,
            paginas: count ? Math.ceil(count / porPagina) : 0,
            paginaActual: pagina,
            porPagina
        };
    },
 
    /**
     * Obtiene un producto por su ID con todas sus imágenes y ofertas activas
     * Las imágenes ocultas (visible = false) se descartan y el resto se ordena por "orden".
     * @param {number} id - ID del producto
     * @returns {Promise<Object>}
     */
    obtenerPorId: async (id) => {
        const { data, error } = await supabase
            .from('productos')
            .select(`
                *,
                categorias (
                    categoria_id,
                    nombre
                ),
                marcas (
                    marca_id,
                    nombre
                ),
                imagenes:producto_imagenes (
                    imagen_id,
                    url,
                    descripcion,
                    orden,
                    visible
                ),
                sabores:producto_sabores (
                    sabor_id,
                    nombre
                )
            `)
            .eq('producto_id', id)
            .eq('activo', true)
            .single();
 
        if (error) {
            throw error;
        }
 
        // La tabla productos solo tiene marca_id: dejamos la marca como texto (producto.marca)
        data.marca = data.marcas?.nombre || null;
 
        // Saca las imágenes ocultas y ordena el resto por el campo orden
        if (data?.imagenes && data.imagenes.length > 0) {
            data.imagenes = data.imagenes
                .filter(img => img.visible !== false)
                .sort((a, b) => (a.orden || 0) - (b.orden || 0) || a.imagen_id - b.imagen_id);
        }
 
        const saboresPromise = fetch(`${API_BASE_URL}/producto/${id}/sabores`)
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`No se pudieron cargar los sabores (${response.status})`);
                }
                return response.json();
            })
            .catch((saboresError) => {
                console.error('Error al cargar sabores del producto:', saboresError);
                return data.sabores || [];
            });
 
        const ofertaPromise = aplicarVigencia(
            supabase
                .from('ofertas')
                .select('*')
                .eq('producto_id', id)
                .eq('activo', true)
        )
            .limit(1)
            .single();
 
        const [sabores, ofertaResult] = await Promise.all([saboresPromise, ofertaPromise]);
        data.sabores = sabores;
        const { data: ofertas, error: errorOferta } = ofertaResult;
 
        // Si hay oferta activa, calcular precio con descuento
        if (ofertas && !errorOferta) {
            data.oferta = ofertas;
            data.precio_original = data.precio;
            data.precio_con_descuento = data.precio * (1 - ofertas.descuento / 100);
            data.descuento = ofertas.descuento;
        }
 
        if (errorOferta && errorOferta.code !== 'PGRST116') {
            // PGRST116 = no rows returned, no es un error real
            console.error('Error al cargar oferta del producto:', errorOferta);
        }
 
        return data;
    },
 
    /**
     * Obtiene los productos marcados como destacados, ordenados por "orden_destacado".
     * Los que no tienen posición asignada van al final (más nuevos primero).
     * @param {number} limite - Cantidad de productos a obtener
     * @returns {Promise<Array>}
     */
    obtenerDestacados: async (limite = 8) => {
        const { data, error } = await supabase
            .from('productos')
            .select(`
                *,
                categorias (
                    categoria_id,
                    nombre
                )
            `)
            .eq('activo', true)
            .eq('destacado', true)
            .order('orden_destacado', { ascending: true, nullsFirst: false })
            .order('created_at', { ascending: false })
            .limit(limite);

        if (error) {
            throw error;
        }

        // Procesa las imágenes y expone la posición como "orden"
        return (data || []).map(producto => {
            // Usa imagen_url del producto o la primera imagen de producto_imagenes
            const imagenPrincipal = producto.imagen_url || producto.imagenes?.[0]?.url || '/images/placeholder.svg';

            return {
                ...producto,
                imagen_principal: imagenPrincipal,
                orden: producto.orden_destacado
            };
        });
    }
};
 
/**
 * Servicio para obtener categorías públicas
 */
export const categoriasPublicasService = {
    /**
     * Obtiene todas las categorías activas
     * @returns {Promise<Array>}
     */
    obtenerTodas: async () => {
        const { data, error } = await supabase
            .from('categorias')
            .select('*')
            .order('nombre', { ascending: true });
 
        if (error) {
            console.error('Error al obtener categorías:', error);
            throw error;
        }
 
        return data || [];
    },
 
    /**
     * Obtiene una categoría por su ID
     * @param {number} id - ID de la categoría
     * @returns {Promise<Object>}
     */
    obtenerPorId: async (id) => {
        const { data, error } = await supabase
            .from('categorias')
            .select('*')
            .eq('categoria_id', id)
            .single();
 
        if (error) {
            throw error;
        }
 
        return data;
    },
 
    /**
     * Obtiene el rango de precios disponible en el catálogo
     * @returns {Promise<{min: number, max: number}>}
     */
    obtenerRangoPrecios: async () => {
        const { data, error } = await supabase
            .from('productos')
            .select('precio')
            .eq('activo', true);
 
        if (error || !data || data.length === 0) {
            return { min: 0, max: 0 };
        }
 
        const precios = data.map(p => p.precio).filter(p => p !== null);
 
        return {
            min: Math.min(...precios),
            max: Math.max(...precios)
        };
    },
 
    /**
     * Obtiene todas las marcas únicas disponibles
     * @returns {Promise<Array<string>>}
     */
    obtenerMarcas: async () => {
        const { data, error } = await supabase
            .from('productos')
            .select('marcas (marca_id, nombre)')
            .eq('activo', true);
 
        if (error || !data) {
            return [];
        }
 
        // Extrae marcas únicas y cuenta productos por marca
        const marcasMap = {};
        data.forEach(p => {
            const marca = p.marcas?.nombre;
            if (marca) {
                marcasMap[marca] = {
                    marca_id: p.marcas.marca_id,
                    count: (marcasMap[marca]?.count || 0) + 1
                };
            }
        });
 
        // Convierte a array y ordena por cantidad
        return Object.entries(marcasMap)
            .map(([marca, details]) => ({
                marca,
                marca_id: details.marca_id,
                count: details.count
            }))
            .sort((a, b) => b.count - a.count);
    }
};
 
/**
 * Servicio para obtener combos públicos
 */
export const combosPublicosService = {
    /**
     * Obtiene todos los combos activos y vigentes con paginación
     * @param {Object} opciones - Opciones de paginación
     * @param {number} opciones.pagina - Número de página (empieza en 1)
     * @param {number} opciones.porPagina - Cantidad de combos por página
     * @returns {Promise<{combos: Array, total: number, paginas: number}>}
     */
    obtenerActivos: async (opciones = {}) => {
        const {
            pagina = 1,
            porPagina = 12
        } = opciones;
 
        const desde = (pagina - 1) * porPagina;
        const hasta = desde + porPagina - 1;
 
        // productos(*, marcas(nombre)): antes pedía las columnas "marca" y "modelo",
        // que no existen en la tabla productos y hacían fallar toda la consulta.
        const { data, error, count } = await aplicarVigencia(
            supabase
                .from('combos')
                .select(`
                    *,
                    combo_productos(
                        cantidad,
                        productos(
                            *,
                            marcas(nombre)
                        )
                    )
                `, { count: 'exact' })
                .eq('activo', true)
        )
            .order('created_at', { ascending: false })
            .range(desde, hasta);
 
        if (error) {
            throw error;
        }
 
        // Deja producto.marca como texto, igual que antes
        const combos = (data || []).map(combo => ({
            ...combo,
            combo_productos: (combo.combo_productos || []).map(item => ({
                ...item,
                productos: aplanarMarca(item.productos)
            }))
        }));
 
        const totalPaginas = count ? Math.ceil(count / porPagina) : 0;
 
        return {
            combos,
            total: count || 0,
            paginas: totalPaginas,
            paginaActual: pagina,
            porPagina
        };
    },
 
    /**
     * Obtiene un combo por su ID
     * @param {number} id - ID del combo
     * @returns {Promise<Object>}
     */
    obtenerPorId: async (id) => {
        const { data, error } = await supabase
            .from('combos')
            .select(`
                *,
                combo_productos(
                    cantidad,
                    productos(
                        *,
                        marcas(nombre)
                    )
                )
            `)
            .eq('combo_id', id)
            .eq('activo', true)
            .single();
 
        if (error) {
            throw error;
        }
 
        if (data?.combo_productos) {
            data.combo_productos = data.combo_productos.map(item => ({
                ...item,
                productos: aplanarMarca(item.productos)
            }));
 
            // Calcular precio de ahorro
            let precioTotal = 0;
            data.combo_productos.forEach(item => {
                if (item.productos) {
                    precioTotal += item.productos.precio * item.cantidad;
                }
            });
            data.precio_total_individual = precioTotal;
            data.ahorro = precioTotal - data.precio_combo;
            data.porcentaje_ahorro = precioTotal > 0 ? ((data.ahorro / precioTotal) * 100).toFixed(2) : '0.00';
        }
 
        return data;
    }
};
 
/**
 * Servicio para obtener ofertas públicas
 */
export const ofertasPublicasService = {
    /**
     * Obtiene todas las ofertas activas y vigentes
     * @returns {Promise<Array>}
     */
    obtenerActivas: async () => {
        const { data, error } = await aplicarVigencia(
            supabase
                .from('ofertas')
                .select(`
                    *,
                    productos(
                        *,
                        marcas(nombre),
                        categoria:categorias(categoria_id, nombre)
                    )
                `)
                .eq('activo', true)
        )
            .order('descuento', { ascending: false });
 
        if (error) {
            throw error;
        }
 
        // Calcular precio con descuento
        return (data || []).map(oferta => {
            if (oferta.productos) {
                oferta.productos = aplanarMarca(oferta.productos);
                oferta.productos.precio_original = oferta.productos.precio;
                oferta.productos.precio_con_descuento = oferta.productos.precio * (1 - oferta.descuento / 100);
                oferta.productos.descuento = oferta.descuento;
            }
            return oferta;
        });
    },
 
    /**
     * Obtiene ofertas para un producto específico
     * @param {number} productoId - ID del producto
     * @returns {Promise<Object|null>}
     */
    obtenerPorProducto: async (productoId) => {
        const { data, error } = await aplicarVigencia(
            supabase
                .from('ofertas')
                .select('*')
                .eq('producto_id', productoId)
                .eq('activo', true)
        )
            .order('descuento', { ascending: false })
            .limit(1)
            .single();
 
        if (error) {
            // No hay oferta activa, no es un error crítico
            return null;
        }
 
        return data;
    }
};
