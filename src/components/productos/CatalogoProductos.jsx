import { useState, useEffect, useRef } from 'react';
import FilterSidebar from './FilterSidebar.jsx';
import ProductCard from './ProductCard.jsx';
import ComboCard from '../combos/ComboCard.jsx';
import Pagination from './Pagination.jsx';
import { productosPublicosService, categoriasPublicasService, combosPublicosService } from '../../services/productosPublicos.js';

/**
 * Componente principal del catálogo de productos
 * Gestiona el estado de filtros, paginación y carga de datos
 * 
 * @param {Object} props
 * @param {string|null} props.categoriaInicial - Nombre o slug de la categoría inicial a filtrar
 * @param {string} props.busquedaInicial - Texto de búsqueda inicial
 * @param {boolean} props.soloOfertas - Si debe mostrar solo productos con ofertas
 */
export default function CatalogoProductos({ 
    categoriaInicial = null, 
    busquedaInicial = '', 
    soloOfertas = false 
}) {
    const normalizarTexto = (texto) => texto
        .trim()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[\s-]+/g, '');

    // Estados
    const [productos, setProductos] = useState([]);
    const [combos, setCombos] = useState([]);
    const [items, setItems] = useState([]); // Items mezclados (productos o combos)
    const [categorias, setCategorias] = useState([]);
    const [marcas, setMarcas] = useState([]);
    const [rangoPrecios, setRangoPrecios] = useState({ min: 0, max: 0 });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    
    // Estados para modal de filtros mobile
    const [mostrarModalFiltrar, setMostrarModalFiltrar] = useState(false);
    const [filtrosTemporales, setFiltrosTemporales] = useState(null); // Para mobile

    // Buscador mobile: texto que escribe la persona + última búsqueda enviada a los filtros
    const [textoBusqueda, setTextoBusqueda] = useState(busquedaInicial || '');
    const ultimaBusquedaEnviada = useRef(busquedaInicial || '');
    
    // Estado de paginación y filtros
    const [paginacion, setPaginacion] = useState({
        paginaActual: 1,
        totalPaginas: 1,
        total: 0,
        porPagina: 16 // 2 columnas x 8 filas en mobile, 4 columnas x 4 filas en desktop
    });
    
    const [filtros, setFiltros] = useState({
        busqueda: busquedaInicial || '',
        categoria_id: null,
        marca_ids: [],
        precioMin: null,
        precioMax: null,
        ordenar: 'relevancia',
        ordenAsc: true,
        soloOfertas: soloOfertas,
        soloCombos: false
    });

    // Carga inicial de categorías, marcas y rango de precios
    useEffect(() => {
        const cargarDatosIniciales = async () => {
            try {
                const [cats, marcasData, rango] = await Promise.all([
                    categoriasPublicasService.obtenerTodas(),
                    categoriasPublicasService.obtenerMarcas(),
                    categoriasPublicasService.obtenerRangoPrecios()
                ]);
                
                setCategorias(cats);
                setMarcas(marcasData);
                setRangoPrecios(rango);

                // Si se especificó una categoría inicial, encontrarla y establecerla
                if (categoriaInicial && cats.length > 0) {
                    const categoriaEncontrada = cats.find(
                        cat => normalizarTexto(cat.nombre) === normalizarTexto(categoriaInicial)
                    );
                    if (categoriaEncontrada) {
                        // Priorizar filtro por categoria_id de la BD
                        setFiltros(prev => ({
                            ...prev,
                            categoria_id: categoriaEncontrada.categoria_id,
                            busqueda: '' // Limpiar búsqueda si se encontró categoría
                        }));
                    } else if (busquedaInicial) {
                        // Si no se encontró la categoría en BD, usar búsqueda por palabras clave
                        setFiltros(prev => ({
                            ...prev,
                            busqueda: busquedaInicial
                        }));
                    }
                } else if (busquedaInicial) {
                    // Si no hay categoría inicial pero sí búsqueda, aplicarla
                    setFiltros(prev => ({
                        ...prev,
                        busqueda: busquedaInicial
                    }));
                }
            } catch (err) {
                setError('Error al cargar categorías y precios');
            }
        };

        cargarDatosIniciales();
    }, [categoriaInicial, busquedaInicial]);

    // Carga de productos cuando cambian los filtros o la página
    useEffect(() => {
        cargarProductos();
    }, [filtros, paginacion.paginaActual]);

    // Buscador mobile: espera 400ms después de dejar de escribir y recién ahí busca
    useEffect(() => {
        if (textoBusqueda === ultimaBusquedaEnviada.current) return;

        const temporizador = setTimeout(() => {
            ultimaBusquedaEnviada.current = textoBusqueda;
            handleFiltrosChange({ busqueda: textoBusqueda, pagina: 1 });
        }, 400);

        return () => clearTimeout(temporizador);
    }, [textoBusqueda]);

    // Si la búsqueda cambia desde afuera (Limpiar filtros, categoría inicial), refleja el cambio en el input
    useEffect(() => {
        if (filtros.busqueda !== ultimaBusquedaEnviada.current) {
            ultimaBusquedaEnviada.current = filtros.busqueda;
            setTextoBusqueda(filtros.busqueda);
        }
    }, [filtros.busqueda]);

    // Función para cargar productos
    const cargarProductos = async () => {
        try {
            setLoading(true);
            setError(null);

            if (filtros.soloCombos) {
                // Cargar solo combos
                const resultadoCombos = await combosPublicosService.obtenerActivos({
                    pagina: paginacion.paginaActual,
                    porPagina: paginacion.porPagina
                });
                
                setCombos(resultadoCombos.combos);
                setItems(resultadoCombos.combos.map(c => ({ ...c, tipo: 'combo' })));
                setPaginacion(prev => ({
                    ...prev,
                    totalPaginas: resultadoCombos.paginas,
                    total: resultadoCombos.total
                }));
            } else {
                // Cargar productos normalmente
                const opciones = {
                    pagina: paginacion.paginaActual,
                    porPagina: paginacion.porPagina,
                    busqueda: filtros.busqueda,
                    categoria_id: filtros.categoria_id,
                    marca_ids: filtros.marca_ids,
                    precioMin: filtros.precioMin,
                    precioMax: filtros.precioMax,
                    ordenar: filtros.ordenar === 'precio_asc' || filtros.ordenar === 'precio_desc' 
                        ? 'precio' 
                        : filtros.ordenar === 'recientes' 
                        ? 'created_at' 
                        : filtros.ordenar === 'relevancia'
                        ? 'nombre'
                        : 'nombre',
                    ordenAsc: filtros.ordenar === 'precio_desc' ? false : true,
                    soloOfertas: filtros.soloOfertas
                };

                const resultado = await productosPublicosService.obtenerConFiltros(opciones);
                
                setProductos(resultado.productos);
                setItems(resultado.productos.map(p => ({ ...p, tipo: 'producto' })));
                setPaginacion(prev => ({
                    ...prev,
                    totalPaginas: resultado.paginas,
                    total: resultado.total
                }));
            }
        } catch (err) {
            console.error("Error detallado al cargar items:", err);
            setError(`Error al cargar los items: ${err.message}. Por favor, intenta de nuevo.`);
        } finally {
            setLoading(false);
        }
    };

    // Maneja el cambio de filtros
    const handleFiltrosChange = (nuevosFiltros) => {
        setFiltros(prev => ({ ...prev, ...nuevosFiltros }));
        // Reset a página 1 si hay nuevos filtros
        if (nuevosFiltros.pagina) {
            setPaginacion(prev => ({ ...prev, paginaActual: nuevosFiltros.pagina }));
        }
    };

    // Maneja el cambio de página
    const handleCambioPagina = (nuevaPagina) => {
        setPaginacion(prev => ({ ...prev, paginaActual: nuevaPagina }));
    };

    // Buscador mobile: Enter cierra el teclado y busca al instante
    const handleSubmitBusqueda = (e) => {
        e.preventDefault();
        ultimaBusquedaEnviada.current = textoBusqueda;
        handleFiltrosChange({ busqueda: textoBusqueda, pagina: 1 });
        if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
        }
    };

    // Buscador mobile: botón X para borrar
    const handleLimpiarBusqueda = () => {
        setTextoBusqueda('');
        ultimaBusquedaEnviada.current = '';
        handleFiltrosChange({ busqueda: '', pagina: 1 });
    };

    return (
        <div className="w-full overflow-x-hidden">
            <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-5 sm:px-6 md:flex-row md:gap-8 md:py-10">
                {/* Sidebar de filtros - Solo visible en desktop */}
                <div className="hidden lg:block lg:w-1/4">
                    <FilterSidebar
                        categorias={categorias}
                        marcas={marcas}
                        rangoPrecios={rangoPrecios}
                        filtrosActuales={filtros}
                        onFiltrosChange={handleFiltrosChange}
                    />
                </div>

                {/* Área de productos */}
                <div className="w-full lg:w-3/4">
                    {/* Header con resultados y controles mobile */}
                    <div className="mb-4 md:mb-6">
                        {/* Desktop Header */}
                        <div className="hidden md:block">
                            <h2 className="mb-2 text-3xl font-black uppercase tracking-tight text-[#171717]">
                                {filtros.soloOfertas 
                                    ? 'Ofertas Activas' 
                                    : filtros.soloCombos 
                                    ? 'Combos Especiales'
                                    : filtros.categoria_id 
                                    ? categorias.find(c => c.categoria_id === filtros.categoria_id)?.nombre 
                                    : 'Todos los productos'
                                }
                            </h2>
                            <div className="flex justify-between items-center">
                                <p className="font-semibold text-gray-500">
                                    {loading 
                                        ? 'Cargando...' 
                                        : `${paginacion.total} ${paginacion.total === 1 ? 'resultado encontrado' : 'resultados encontrados'}`
                                    }
                                </p>
                            </div>
                        </div>

                        {/* Mobile Header con buscador y botón Filtrar */}
                        <div className="md:hidden">
                            {/* Buscador con lupa */}
                            <form onSubmit={handleSubmitBusqueda} className="relative mb-3">
                                <svg
                                    className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400"
                                    fill="none"
                                    stroke="currentColor"
                                    viewBox="0 0 24 24"
                                    aria-hidden="true"
                                >
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 11-13 0 6.5 6.5 0 0113 0z"/>
                                </svg>
                                <input
                                    type="search"
                                    inputMode="search"
                                    enterKeyHint="search"
                                    value={textoBusqueda}
                                    onChange={(e) => setTextoBusqueda(e.target.value)}
                                    placeholder="Buscar productos..."
                                    aria-label="Buscar productos"
                                    className="w-full rounded-sm border border-black/15 bg-white py-2.5 pl-10 pr-10 text-base text-[#171717] placeholder-gray-400 outline-none focus:border-[#c68b52] [&::-webkit-search-cancel-button]:hidden"
                                />
                                {textoBusqueda && (
                                    <button
                                        type="button"
                                        onClick={handleLimpiarBusqueda}
                                        aria-label="Borrar búsqueda"
                                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-[#a8763e]"
                                    >
                                        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"/>
                                        </svg>
                                    </button>
                                )}
                            </form>

                            <p className="text-sm text-gray-600 mb-3">
                                {loading 
                                    ? 'Cargando...' 
                                    : `${paginacion.total} ${paginacion.total === 1 ? 'resultado' : 'resultados'}`
                                }
                            </p>

                            {/* Botón Filtrar */}
                            <button 
                                onClick={() => {
                                    setFiltrosTemporales(filtros); // Inicializar con filtros actuales
                                    setMostrarModalFiltrar(true);
                                }}
                                className="flex w-full items-center justify-center gap-2 rounded-sm border border-black/15 bg-white px-4 py-2.5 text-sm font-semibold text-[#171717] hover:border-[#c68b52] active:bg-[#f7f7f5]"
                            >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"/>
                                </svg>
                                <span>Filtrar</span>
                            </button>
                        </div>
                    </div>

                    {/* Mostrar error si existe */}
                    {error && (
                        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg mb-6">
                            <p className="font-semibold">Error</p>
                            <p className="text-sm">{error}</p>
                            <button 
                                onClick={() => cargarProductos()}
                                className="mt-3 bg-red-600 hover:bg-red-700 text-white font-medium py-2 px-4 rounded-md text-sm transition-colors"
                            >
                                Intentar de nuevo
                            </button>
                        </div>
                    )}

                    {/* Loading spinner */}
                    {loading && (
                        <div className="flex justify-center items-center h-64">
                            <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-[#a8763e]"></div>
                        </div>
                    )}

                    {/* Grid de productos - Responsive: 2 cols mobile, 4 cols desktop */}
                    {!loading && !error && (
                        <>
                            {items.length > 0 ? (
                                <>
                                    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                                        {items.map((item) => (
                                            item.tipo === 'combo' ? (
                                                <ComboCard 
                                                    key={`combo-${item.combo_id}`} 
                                                    combo={item} 
                                                />
                                            ) : (
                                                <ProductCard 
                                                    key={`producto-${item.producto_id}`} 
                                                    producto={item} 
                                                />
                                            )
                                        ))}
                                    </div>

                                    {/* Paginación */}
                                    <Pagination
                                        paginaActual={paginacion.paginaActual}
                                        totalPaginas={paginacion.totalPaginas}
                                        onCambioPagina={handleCambioPagina}
                                    />
                                </>
                            ) : (
                                <div className="text-center py-12">
                                    <div className="text-6xl mb-4">🔍</div>
                                    <h3 className="mb-2 text-xl font-bold text-[#171717]">
                                        No se encontraron {filtros.soloCombos ? 'combos' : 'productos'}
                                    </h3>
                                    <p className="text-gray-600 mb-4">
                                        Intenta ajustar los filtros o buscar con otros términos
                                    </p>
                                    <button
                                        onClick={() => handleFiltrosChange({
                                            busqueda: '',
                                            categoria_id: null,
                                            marca_ids: [],
                                            precioMin: null,
                                            precioMax: null,
                                            ordenar: 'nombre',
                                            soloOfertas: false,
                                            soloCombos: false,
                                            pagina: 1
                                        })}
                                        className="rounded-sm bg-[#a8763e] px-6 py-2 font-semibold text-white transition-colors hover:bg-[#c68b52]"
                                    >
                                        Limpiar filtros
                                    </button>
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>

            {/* Modal de Filtros - Mobile */}
            {mostrarModalFiltrar && (
                <div className="lg:hidden fixed inset-0 z-50 flex items-end justify-center bg-black bg-opacity-50" onClick={() => {
                    setFiltrosTemporales(null);
                    setMostrarModalFiltrar(false);
                }}>
                    <div className="flex max-h-[85vh] w-full max-w-lg flex-col animate-slide-up rounded-t-2xl bg-[#fbfbfa]" onClick={(e) => e.stopPropagation()}>
                        {/* Header fijo */}
                        <div className="flex flex-shrink-0 items-center justify-between border-b border-white/10 bg-[#171717] p-4">
                            <h3 className="text-lg font-bold uppercase tracking-wide text-white">Filtros</h3>
                            <button 
                                onClick={() => {
                                    setFiltrosTemporales(null);
                                    setMostrarModalFiltrar(false);
                                }}
                                className="text-white/60 hover:text-[#c68b52]"
                            >
                                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"/>
                                </svg>
                            </button>
                        </div>
                        
                        {/* Contenido scrolleable del filtro */}
                        <div className="flex-1 overflow-y-auto">
                            <FilterSidebar
                                categorias={categorias}
                                marcas={marcas}
                                rangoPrecios={rangoPrecios}
                                filtrosActuales={filtrosTemporales || filtros}
                                onFiltrosChange={(nuevosFiltros) => {
                                    // En mobile, guardar en estado temporal, NO aplicar inmediatamente
                                    setFiltrosTemporales(nuevosFiltros);
                                }}
                                isMobile={true}
                            />
                        </div>
                        
                        {/* Footer con botones - Fijo en la parte inferior */}
                        <div className="flex-shrink-0 border-t border-black/10 bg-[#fbfbfa] p-4">
                            <div className="flex gap-3">
                                <button
                                    onClick={() => {
                                        // Limpiar filtros temporales y aplicar filtros limpios
                                        const filtrosLimpios = {
                                            busqueda: '',
                                            categoria_id: null,
                                            marca_ids: [],
                                            precioMin: null,
                                            precioMax: null,
                                            ordenar: 'relevancia',
                                            soloOfertas: false,
                                            soloCombos: false,
                                            pagina: 1
                                        };
                                        setFiltrosTemporales(null);
                                        handleFiltrosChange(filtrosLimpios);
                                        setMostrarModalFiltrar(false);
                                    }}
                                    className="flex-1 rounded-sm border border-black/10 bg-white px-4 py-3 font-semibold text-[#171717] transition-colors hover:border-[#c68b52] hover:text-[#a8763e]"
                                >
                                    Limpiar
                                </button>
                                <button
                                    onClick={() => {
                                        // Aplicar filtros temporales y cerrar modal
                                        if (filtrosTemporales) {
                                            handleFiltrosChange(filtrosTemporales);
                                        }
                                        setFiltrosTemporales(null);
                                        setMostrarModalFiltrar(false);
                                    }}
                                    className="flex-1 rounded-sm bg-[#a8763e] px-4 py-3 font-semibold text-white transition-colors hover:bg-[#c68b52]"
                                >
                                    Ver resultados
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
