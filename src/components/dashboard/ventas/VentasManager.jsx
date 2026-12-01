import { useEffect, useState } from 'react';
import {
  obtenerAnalisisAnualVentas,
  importarVentasExcel,
  obtenerAnalisisVentas,
  obtenerMesesVentas,
} from '../../../services/ventasService.js';

const moneda = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  maximumFractionDigits: 2,
});

const porcentaje = new Intl.NumberFormat('es-AR', {
  maximumFractionDigits: 2,
  signDisplay: 'always',
});

function mesActual() {
  const hoy = new Date();
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
}

function mesAnterior(mes) {
  const [anio, numeroMes] = mes.split('-').map(Number);
  const fecha = new Date(Date.UTC(anio, numeroMes - 2, 1));
  return fecha.toISOString().slice(0, 7);
}

function nombreMes(mes) {
  if (!mes) return '';
  const [anio, numeroMes] = mes.split('-').map(Number);
  return new Intl.DateTimeFormat('es-AR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(anio, numeroMes - 1, 1)));
}

function valorComparacion(variacion, tipoValor) {
  if (!variacion) return '';
  const cambio = tipoValor === 'moneda'
    ? moneda.format(variacion.diferencia)
    : tipoValor === 'porcentaje'
      ? `${porcentaje.format(variacion.diferencia)} pp`
      : new Intl.NumberFormat('es-AR', { signDisplay: 'always' }).format(variacion.diferencia);
  const cambioPct = variacion.variacion_pct === null
    ? 'sin base anterior'
    : `${porcentaje.format(variacion.variacion_pct)}%`;
  return `${cambio} (${cambioPct} vs. mes comparado)`;
}

export default function VentasManager() {
  const [mesesDisponibles, setMesesDisponibles] = useState([]);
  const [mes, setMes] = useState('');
  const [mesComparacion, setMesComparacion] = useState('');
  const [anio, setAnio] = useState('');
  const [analisis, setAnalisis] = useState(null);
  const [analisisAnual, setAnalisisAnual] = useState(null);
  const [mostrarDiezProductosAnuales, setMostrarDiezProductosAnuales] = useState(false);
  const [mostrarResumenAnual, setMostrarResumenAnual] = useState(true);
  const [cargando, setCargando] = useState(true);
  const [cargandoAnual, setCargandoAnual] = useState(true);
  const [cargandoArchivo, setCargandoArchivo] = useState(false);
  const [errorAnalisis, setErrorAnalisis] = useState('');
  const [errorAnual, setErrorAnual] = useState('');
  const [errorArchivo, setErrorArchivo] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [archivo, setArchivo] = useState(null);
  const [mesImportacion, setMesImportacion] = useState('');
  const [actualizacion, setActualizacion] = useState(0);

  useEffect(() => {
    let vigente = true;
    obtenerMesesVentas()
      .then(({ meses }) => {
        if (!vigente) return;
        const mesInicial = meses[0] || mesActual();
        setMesesDisponibles(meses);
        setAnio(mesInicial.slice(0, 4));
      })
      .catch((error) => {
        if (vigente) {
          setErrorAnalisis(error.message);
          setAnio(mesActual().slice(0, 4));
        }
      });

    return () => {
      vigente = false;
    };
  }, []);

  useEffect(() => {
    if (!mes) return undefined;
    let vigente = true;
    setCargando(true);
    setErrorAnalisis('');

    obtenerAnalisisVentas(mes, mesComparacion)
      .then((resultado) => {
        if (vigente) setAnalisis(resultado);
      })
      .catch((error) => {
        if (vigente) {
          setAnalisis(null);
          setErrorAnalisis(error.message);
        }
      })
      .finally(() => {
        if (vigente) setCargando(false);
      });

    return () => {
      vigente = false;
    };
  }, [mes, mesComparacion, actualizacion]);

  useEffect(() => {
    if (!anio) return undefined;
    let vigente = true;
    setCargandoAnual(true);
    setErrorAnual('');
    setMostrarDiezProductosAnuales(false);

    obtenerAnalisisAnualVentas(anio)
      .then((resultado) => {
        if (vigente) setAnalisisAnual(resultado);
      })
      .catch((error) => {
        if (vigente) {
          setAnalisisAnual(null);
          setErrorAnual(error.message);
        }
      })
      .finally(() => {
        if (vigente) setCargandoAnual(false);
      });

    return () => {
      vigente = false;
    };
  }, [anio, actualizacion]);

  async function handleImportar(event) {
    event.preventDefault();
    const formulario = event.currentTarget;
    if (!archivo) {
      setErrorArchivo('Selecciona un archivo .xlsx para importar.');
      return;
    }
    if (!mesImportacion) {
      setErrorArchivo('Selecciona el mes/año al que corresponde el archivo.');
      return;
    }

    setCargandoArchivo(true);
    setErrorArchivo('');
    setMensaje('');
    try {
      const resultado = await importarVentasExcel(archivo, mesImportacion);
      const meses = [...new Set([...mesesDisponibles, ...resultado.meses])]
        .sort()
        .reverse();
      const mesInicial = resultado.meses.slice().sort().reverse()[0] || mesActual();
      setMesesDisponibles(meses);
      setMes(mesInicial);
      setMesComparacion(mesAnterior(mesInicial));
      setAnio(mesInicial.slice(0, 4));
      const filasOmitidas = resultado.filas_omitidas || 0;
      const detalleOmitidas = filasOmitidas
        ? ` Se omitieron ${filasOmitidas} filas incompletas o inválidas.`
        : '';
      const notasDeuda = resultado.deudas_como_nota || 0;
      const detalleNotas = notasDeuda
        ? ` ${notasDeuda} valores no numéricos de DEBEN $ se guardaron como nota y deuda $0.`
        : '';
      setMensaje(
        `${resultado.mensaje} Se cargaron ${resultado.registros} filas.${detalleOmitidas}${detalleNotas}`,
      );
      setArchivo(null);
      setMesImportacion('');
      formulario.reset();
      setActualizacion((valor) => valor + 1);
    } catch (error) {
      setErrorArchivo(error.message);
    } finally {
      setCargandoArchivo(false);
    }
  }

  const resumen = analisis?.actual;
  const tarjetas = [
    { titulo: 'Ventas totales', campo: 'ventas_totales', moneda: true },
    { titulo: 'Costo total', campo: 'costo_total', moneda: true },
    { titulo: 'Ganancia bruta', campo: 'ganancia_bruta', moneda: true },
    { titulo: 'Margen', campo: 'margen_pct', porcentaje: true },
    { titulo: 'Saldo pendiente', campo: 'saldo_pendiente', moneda: true },
    { titulo: 'Unidades vendidas', campo: 'unidades' },
  ];
  const aniosDisponibles = [...new Set([
    anio || String(new Date().getFullYear()),
    ...mesesDisponibles.map((mesDisponible) => mesDisponible.slice(0, 4)),
  ])].sort().reverse();
  const mesesAnuales = analisisAnual?.meses || [];
  const gananciaPositivaMaxima = Math.max(
    1,
    ...mesesAnuales.map((mesAnual) => Math.max(0, mesAnual.ganancia_bruta)),
  );
  const gananciaNegativaMaxima = Math.max(
    1,
    ...mesesAnuales.map((mesAnual) => Math.abs(Math.min(0, mesAnual.ganancia_bruta))),
  );
  const ventasAnuales = mesesAnuales.reduce((total, mesAnual) => total + mesAnual.ventas_totales, 0);
  const gananciaAnual = mesesAnuales.reduce((total, mesAnual) => total + mesAnual.ganancia_bruta, 0);

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-gray-200 bg-gray-50 p-4 md:p-6">
        <h2 className="text-lg font-bold text-gray-800">Importar ventas desde Excel</h2>
        <details className="mt-1 text-sm text-gray-600">
          <summary className="cursor-pointer font-medium text-gray-700">
            Ver instrucciones de importación
          </summary>
          <p className="mt-2">
            Sube el archivo .xlsx con las columnas SUPLEMENTOS, COSTO y $ VENTA.
            Selecciona el mes/año al que corresponde el archivo. Si falta FECHA DE PAGO, se asignará el primer día de ese mes.
            Las filas incompletas o inválidas se omiten. Cada fila válida cuenta como una unidad.
          </p>
          <p className="mt-2 text-xs">
            El sistema detendrá la importación si encuentra fechas fuera del mes elegido para que puedas corregirlas.
            Ese mes también se usa como respaldo para filas sin fecha. Los archivos idénticos no se pueden importar dos veces.
          </p>
        </details>
        <form onSubmit={handleImportar} className="mt-4 flex flex-col gap-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <input
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(event) => setArchivo(event.target.files?.[0] || null)}
              className="min-w-0 flex-1 rounded border border-gray-300 bg-white p-2 text-sm"
              aria-label="Archivo Excel de ventas"
            />
            <label className="text-sm font-medium text-gray-700">
              Mes del archivo
              <input
                type="month"
                value={mesImportacion}
                onChange={(event) => setMesImportacion(event.target.value)}
                className="mt-1 block rounded border border-gray-300 bg-white p-2 font-normal"
                required
              />
            </label>
            <button
              type="submit"
              disabled={cargandoArchivo || !archivo || !mesImportacion}
              className="rounded bg-[#a8763e] px-5 py-2.5 font-semibold text-white transition hover:bg-[#8e6335] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {cargandoArchivo ? 'Importando...' : 'Importar archivo'}
            </button>
          </div>
        </form>
        {errorArchivo && <p role="alert" className="mt-3 text-sm font-medium text-red-700">{errorArchivo}</p>}
        {mensaje && <p role="status" className="mt-3 text-sm font-medium text-green-700">{mensaje}</p>}
      </section>

      <section className="grid gap-4 rounded-lg border border-gray-200 p-4 sm:grid-cols-2 md:p-6">
        <div>
          <label className="text-sm font-semibold text-gray-700">
            Mes a analizar
            <input
              type="month"
              value={mes}
              onChange={(event) => {
                setMes(event.target.value);
                if (!event.target.value) {
                  setAnalisis(null);
                  setCargando(false);
                }
              }}
              className="mt-1 block w-full rounded border border-gray-300 p-2 font-normal"
            />
          </label>
          {mes && (
            <button
              type="button"
              onClick={() => {
                setMes('');
                setAnalisis(null);
                setCargando(false);
              }}
              className="mt-2 min-h-11 rounded border border-gray-300 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
            >
              Limpiar mes
            </button>
          )}
        </div>
        <div>
          <label className="text-sm font-semibold text-gray-700">
            Comparar con (opcional)
            <input
              type="month"
              value={mesComparacion}
              onChange={(event) => {
                setMesComparacion(event.target.value);
              }}
              className="mt-1 block w-full rounded border border-gray-300 p-2 font-normal"
            />
          </label>
          <p className="mt-1 text-xs text-gray-500">
            Si lo dejás vacío, se compara automáticamente con el mes anterior.
          </p>
          {mesComparacion && (
            <button
              type="button"
              onClick={() => setMesComparacion('')}
              className="mt-2 min-h-11 rounded border border-gray-300 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
            >
              Limpiar comparación
            </button>
          )}
        </div>
        {mesesDisponibles.length === 0 && (
          <p className="text-sm text-gray-500 sm:col-span-2">
            Todavía no hay importaciones. El análisis aparecerá cuando cargues tu primer Excel.
          </p>
        )}
      </section>

      {errorAnalisis && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{errorAnalisis}</p>}

      <section className="space-y-4 rounded-lg border border-gray-200 bg-white p-4 md:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <button
              type="button"
              aria-expanded={mostrarResumenAnual}
              aria-controls="contenido-resumen-anual"
              onClick={() => setMostrarResumenAnual((mostrar) => !mostrar)}
              className="flex items-center gap-2 text-left text-lg font-bold text-gray-800"
            >
              Resumen anual
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                className={`h-5 w-5 transition-transform ${mostrarResumenAnual ? 'rotate-180' : ''}`}
              >
                <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
          <label className="text-sm font-semibold text-gray-700">
            Año
            <select
              value={anio}
              onChange={(event) => setAnio(event.target.value)}
              className="mt-1 block w-full rounded border border-gray-300 bg-white p-2 sm:w-36"
            >
              {aniosDisponibles.map((opcionAnio) => (
                <option key={opcionAnio} value={opcionAnio}>{opcionAnio}</option>
              ))}
            </select>
          </label>
        </div>

        <div id="contenido-resumen-anual" hidden={!mostrarResumenAnual}>
          <p className="mb-4 mt-1 text-sm text-gray-500">
            Historial guardado en Supabase; el mejor mes se determina por ganancia bruta.
          </p>
          {errorAnual && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{errorAnual}</p>}
          {cargandoAnual ? (
            <p className="py-8 text-center text-gray-500">Cargando resumen anual...</p>
          ) : analisisAnual ? (
            <>
            <div className="grid gap-3 sm:grid-cols-3">
              <article className="rounded border border-gray-200 p-4">
                <p className="text-xs font-semibold uppercase text-gray-500">Ventas del año</p>
                <p className="mt-1 text-xl font-bold text-gray-900">{moneda.format(ventasAnuales)}</p>
              </article>
              <article className="rounded border border-gray-200 p-4">
                <p className="text-xs font-semibold uppercase text-gray-500">Ganancia bruta del año</p>
                <p className="mt-1 text-xl font-bold text-gray-900">{moneda.format(gananciaAnual)}</p>
              </article>
              <article className="rounded border border-[#a8763e]/40 bg-[#a8763e]/5 p-4">
                <p className="text-xs font-semibold uppercase text-gray-500">Mejor mes por ganancia</p>
                {analisisAnual.mejor_mes ? (
                  <>
                    <p className="mt-1 text-xl font-bold text-[#8e6335]">
                      {nombreMes(analisisAnual.mejor_mes.mes)}
                    </p>
                    <p className="text-sm font-semibold text-gray-700">
                      {moneda.format(analisisAnual.mejor_mes.ganancia_bruta)}
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-sm text-gray-500">Sin ventas importadas para este año.</p>
                )}
              </article>
            </div>

            <div>
              <div className="mb-3 flex items-center gap-4 text-xs text-gray-600">
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm bg-emerald-500" aria-hidden="true" />
                  Ganancia positiva
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm bg-red-500" aria-hidden="true" />
                  Ganancia negativa
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm bg-[#a8763e]" aria-hidden="true" />
                  Mejor mes
                </span>
              </div>
              <div
                role="list"
                aria-label={`Ganancia bruta por mes durante ${anio}`}
                className="grid grid-cols-4 gap-3 sm:grid-cols-6 lg:grid-cols-12"
              >
                {mesesAnuales.map((mesAnual) => {
                  const ganancia = mesAnual.ganancia_bruta;
                  const esMejorMes = analisisAnual.mejor_mes?.mes === mesAnual.mes;
                  const altura = ganancia >= 0
                    ? Math.max((ganancia / gananciaPositivaMaxima) * 65, ganancia > 0 ? 2 : 0)
                    : Math.max((Math.abs(ganancia) / gananciaNegativaMaxima) * 22, 2);
                  const nombreCorto = new Intl.DateTimeFormat('es-AR', {
                    month: 'short',
                    timeZone: 'UTC',
                  }).format(new Date(Date.UTC(Number(anio), Number(mesAnual.mes.slice(5)) - 1, 1)));
                  return (
                    <div
                      key={mesAnual.mes}
                      role="listitem"
                      title={`${nombreMes(mesAnual.mes)}: ganancia ${moneda.format(ganancia)}, ventas ${moneda.format(mesAnual.ventas_totales)}`}
                      className={`min-w-0 rounded px-1 pb-2 text-center ${esMejorMes ? 'bg-[#a8763e]/10 ring-1 ring-[#a8763e]' : ''}`}
                    >
                      <div className="relative mx-auto h-36 w-full max-w-12">
                        <div className="absolute inset-x-0 top-3/4 border-t border-gray-300" />
                        <div
                          className={`absolute left-1/2 w-5 -translate-x-1/2 ${
                            esMejorMes
                              ? 'bg-[#a8763e]'
                              : ganancia < 0
                                ? 'bg-red-500'
                                : 'bg-emerald-500'
                          } ${ganancia < 0 ? 'rounded-b-sm' : 'rounded-t-sm'}`}
                          style={ganancia < 0
                            ? { top: '75%', height: `${altura}%` }
                            : { bottom: '25%', height: `${altura}%` }}
                        />
                      </div>
                      <p className="truncate text-xs font-semibold capitalize text-gray-700">{nombreCorto}</p>
                      <p className="truncate text-[10px] text-gray-500">{moneda.format(ganancia)}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            <section className="overflow-hidden rounded-lg border border-gray-200">
              <div className="flex flex-col gap-3 border-b border-gray-200 px-4 py-4 sm:flex-row sm:items-center sm:justify-between md:px-6">
                <div>
                  <h3 className="font-bold text-gray-800">Productos más vendidos del año</h3>
                  <p className="mt-1 text-sm text-gray-500">
                    Acumulado de todos los meses cargados de {anio}, ordenado por unidades vendidas.
                  </p>
                </div>
                {analisisAnual.productos_mas_vendidos.length > 5 && (
                  <button
                    type="button"
                    aria-expanded={mostrarDiezProductosAnuales}
                    onClick={() => setMostrarDiezProductosAnuales((mostrar) => !mostrar)}
                    className="min-h-11 rounded border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                  >
                    {mostrarDiezProductosAnuales ? 'Mostrar solo los 5 primeros' : 'Ver 5 más'}
                  </button>
                )}
              </div>
              {analisisAnual.productos_mas_vendidos.length ? (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200 text-sm">
                    <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                      <tr>
                        <th className="px-4 py-3">Producto</th>
                        <th className="px-4 py-3">Unidades</th>
                        <th className="px-4 py-3">Ventas del año</th>
                        <th className="px-4 py-3">Ganancia</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 bg-white">
                      {analisisAnual.productos_mas_vendidos
                        .slice(0, mostrarDiezProductosAnuales ? 10 : 5)
                        .map((producto) => (
                          <tr key={producto.producto}>
                            <td className="px-4 py-3 font-medium text-gray-800">{producto.producto}</td>
                            <td className="px-4 py-3 text-gray-600">{producto.unidades}</td>
                            <td className="px-4 py-3 text-gray-600">{moneda.format(producto.ventas)}</td>
                            <td className="px-4 py-3 text-gray-600">{moneda.format(producto.ganancia)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="px-4 py-8 text-center text-sm text-gray-500">
                  No hay ventas cargadas para {anio}.
                </p>
              )}
            </section>
            </>
          ) : null}
        </div>
      </section>

      {!mes ? (
        <p className="rounded-lg border border-gray-200 p-4 text-sm text-gray-600">
          Seleccioná un mes para ver el análisis y los productos más vendidos.
        </p>
      ) : cargando ? (
        <p className="py-8 text-center text-gray-500">Cargando análisis...</p>
      ) : (
        <>
          <section aria-label="Resumen de ventas" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {tarjetas.map((tarjeta) => {
              const valor = resumen?.[tarjeta.campo];
              const textoValor = valor === null || valor === undefined
                ? '—'
                : tarjeta.moneda
                  ? moneda.format(valor)
                  : tarjeta.porcentaje
                    ? `${porcentaje.format(valor)}%`
                    : new Intl.NumberFormat('es-AR').format(valor);
              const variacion = analisis?.variaciones?.[tarjeta.campo];
              return (
                <article key={tarjeta.campo} className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
                  <h3 className="text-sm font-semibold text-gray-500">{tarjeta.titulo}</h3>
                  <p className="mt-2 text-2xl font-bold text-gray-900">{textoValor}</p>
                  <p className="mt-2 text-xs text-gray-500">
                    {valorComparacion(
                      variacion,
                      tarjeta.moneda ? 'moneda' : tarjeta.porcentaje ? 'porcentaje' : 'numero',
                    )}
                  </p>
                </article>
              );
            })}
          </section>

          <section className="overflow-hidden rounded-lg border border-gray-200">
            <div className="border-b border-gray-200 px-4 py-4 md:px-6">
              <h2 className="font-bold text-gray-800">Productos más vendidos</h2>
              <p className="mt-1 text-sm text-gray-500">
                Ventas de {nombreMes(analisis?.mes)}
              </p>
            </div>
            {resumen?.productos_mas_vendidos?.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-sm">
                  <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                    <tr>
                      <th className="px-4 py-3">Producto</th>
                      <th className="px-4 py-3">Unidades</th>
                      <th className="px-4 py-3">Ventas</th>
                      <th className="px-4 py-3">Ganancia</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white">
                    {resumen.productos_mas_vendidos.map((producto) => (
                      <tr key={producto.producto}>
                        <td className="px-4 py-3 font-medium text-gray-800">{producto.producto}</td>
                        <td className="px-4 py-3 text-gray-600">{producto.unidades}</td>
                        <td className="px-4 py-3 text-gray-600">{moneda.format(producto.ventas)}</td>
                        <td className="px-4 py-3 text-gray-600">{moneda.format(producto.ganancia)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="px-4 py-8 text-center text-sm text-gray-500">
                No hay ventas registradas para {nombreMes(analisis?.mes)}.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
