import { useEffect, useState } from 'react';
import {
  actualizarEstadoResena,
  eliminarResena,
  listarResenasAdmin,
} from '../../../services/resenasService.js';

const estados = [
  { valor: 'pendiente', nombre: 'Pendientes' },
  { valor: 'aprobada', nombre: 'Aprobadas' },
  { valor: 'rechazada', nombre: 'Rechazadas' },
  { valor: 'todas', nombre: 'Todas' },
];

const nombreEstado = {
  pendiente: 'Pendiente',
  aprobada: 'Aprobada',
  rechazada: 'Rechazada',
};

function fechaResena(valor) {
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return 'Fecha no disponible';
  return new Intl.DateTimeFormat('es-AR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(fecha);
}

export default function ResenasManager() {
  const [resenas, setResenas] = useState([]);
  const [estadoFiltro, setEstadoFiltro] = useState('pendiente');
  const [cargando, setCargando] = useState(true);
  const [resenaEnProceso, setResenaEnProceso] = useState(null);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [recarga, setRecarga] = useState(0);

  useEffect(() => {
    let vigente = true;
    setCargando(true);
    setError('');

    listarResenasAdmin(estadoFiltro)
      .then(({ resenas: resultado }) => {
        if (vigente) setResenas(resultado);
      })
      .catch((fallo) => {
        if (vigente) setError(fallo.message);
      })
      .finally(() => {
        if (vigente) setCargando(false);
      });

    return () => {
      vigente = false;
    };
  }, [estadoFiltro, recarga]);

  async function cambiarEstado(resena, estado) {
    setResenaEnProceso(resena.resena_id);
    setError('');
    setMensaje('');
    try {
      await actualizarEstadoResena(resena.resena_id, estado);
      if (estadoFiltro === 'todas') {
        setResenas((actuales) => actuales.map((actual) => (
          actual.resena_id === resena.resena_id ? { ...actual, estado } : actual
        )));
      } else {
        setResenas((actuales) => actuales.filter(
          (actual) => actual.resena_id !== resena.resena_id,
        ));
      }
      setMensaje(`Reseña de ${resena.nombre}: ${nombreEstado[estado].toLowerCase()}.`);
    } catch (fallo) {
      setError(fallo.message);
    } finally {
      setResenaEnProceso(null);
    }
  }

  async function borrarResena(resena) {
    const avisoPublicada = resena.estado === 'aprobada'
      ? ' Está publicada en el sitio y dejará de mostrarse.'
      : '';
    if (!window.confirm(`¿Eliminar permanentemente la reseña de ${resena.nombre}?${avisoPublicada}`)) return;
    setResenaEnProceso(resena.resena_id);
    setError('');
    setMensaje('');
    try {
      await eliminarResena(resena.resena_id);
      setResenas((actuales) => actuales.filter(
        (actual) => actual.resena_id !== resena.resena_id,
      ));
      setMensaje('Reseña eliminada.');
    } catch (fallo) {
      setError(fallo.message);
    } finally {
      setResenaEnProceso(null);
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <label className="text-sm font-semibold text-gray-700">
          Filtrar reseñas
          <select
            value={estadoFiltro}
            onChange={(event) => setEstadoFiltro(event.target.value)}
            className="mt-1 block w-full rounded border border-gray-300 bg-white px-3 py-2 font-normal sm:w-56"
          >
            {estados.map((estado) => (
              <option key={estado.valor} value={estado.valor}>{estado.nombre}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => setRecarga((valor) => valor + 1)}
          disabled={cargando}
          className="rounded border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          Actualizar
        </button>
      </div>

      <p className="text-sm text-gray-600">
        Las reseñas solo aparecen en el sitio cuando las marcás como aprobadas.
      </p>

      {error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {mensaje && <p role="status" className="rounded bg-green-50 p-3 text-sm text-green-700">{mensaje}</p>}

      {cargando ? (
        <p className="py-10 text-center text-gray-500">Cargando reseñas...</p>
      ) : resenas.length === 0 ? (
        <p className="rounded-lg border border-dashed border-gray-300 py-10 text-center text-gray-500">
          No hay reseñas para este filtro.
        </p>
      ) : (
        <div className="space-y-4">
          {resenas.map((resena) => (
            <article key={resena.resena_id} className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm md:p-5">
              <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h2 className="text-lg font-bold text-gray-900">{resena.nombre}, {resena.ciudad}</h2>
                    <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-700">
                      {nombreEstado[resena.estado] || resena.estado}
                    </span>
                    <span className="text-sm text-gray-500">{fechaResena(resena.created_at)}</span>
                  </div>
                  <p className="mt-2 text-sm font-medium text-gray-700">{resena.producto}</p>
                  <p className="mt-1 text-[#a8763e]" aria-label={`${resena.calificacion} de 5 estrellas`}>
                    {'★'.repeat(resena.calificacion)}{'☆'.repeat(5 - resena.calificacion)}
                  </p>
                  <p className="mt-3 whitespace-pre-wrap text-gray-800">{resena.comentario}</p>
                  <p className="mt-3 text-xs text-gray-500">
                    Autorizó mostrar su nombre, ciudad, producto, calificación y reseña.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 md:w-40 md:flex-col">
                  {resena.estado !== 'aprobada' && (
                    <button
                      type="button"
                      onClick={() => cambiarEstado(resena, 'aprobada')}
                      disabled={resenaEnProceso === resena.resena_id}
                      className="rounded border border-green-200 px-3 py-2 text-sm font-semibold text-green-700 hover:bg-green-50 disabled:opacity-50"
                    >
                      Aprobar
                    </button>
                  )}
                  {resena.estado !== 'rechazada' && (
                    <button
                      type="button"
                      onClick={() => cambiarEstado(resena, 'rechazada')}
                      disabled={resenaEnProceso === resena.resena_id}
                      className="rounded border border-amber-200 px-3 py-2 text-sm font-semibold text-amber-700 hover:bg-amber-50 disabled:opacity-50"
                    >
                      Rechazar
                    </button>
                  )}
                  {resena.estado !== 'pendiente' && (
                    <button
                      type="button"
                      onClick={() => cambiarEstado(resena, 'pendiente')}
                      disabled={resenaEnProceso === resena.resena_id}
                      className="rounded border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                    >
                      Volver a pendiente
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => borrarResena(resena)}
                    disabled={resenaEnProceso === resena.resena_id}
                    className="rounded border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    {resena.estado === 'aprobada' ? 'Eliminar publicada' : 'Eliminar'}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
