import { useEffect, useState } from 'react';
import {
  actualizarEstadoPedido,
  eliminarPedido,
  listarPedidos,
} from '../../../services/pedidosService.js';

const estados = [
  'Pendiente de confirmación',
  'Pendiente de pago',
  'En preparación',
  'Entregado',
  'Cancelado',
];

const moneda = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  maximumFractionDigits: 2,
});

function fechaPedido(valor) {
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return 'Fecha no disponible';
  return new Intl.DateTimeFormat('es-AR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(fecha);
}

function textoCaracteristicas(valor) {
  if (!valor) return '';
  if (typeof valor === 'string') return valor;
  if (typeof valor !== 'object' || Array.isArray(valor)) return '';
  return Object.entries(valor)
    .map(([clave, dato]) => `${clave}: ${dato}`)
    .join(' · ');
}

export default function PedidosManager() {
  const [pedidos, setPedidos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [pedidoEnProceso, setPedidoEnProceso] = useState(null);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [recarga, setRecarga] = useState(0);

  useEffect(() => {
    let vigente = true;
    setCargando(true);
    setError('');

    listarPedidos()
      .then(({ pedidos: resultado }) => {
        if (vigente) setPedidos(resultado);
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
  }, [recarga]);

  async function cambiarEstado(pedido, estado) {
    if (estado === pedido.estado) return;
    setPedidoEnProceso(pedido.pedido_id);
    setError('');
    setMensaje('');
    try {
      await actualizarEstadoPedido(pedido.pedido_id, estado);
      setPedidos((actuales) => actuales.map((actual) => (
        actual.pedido_id === pedido.pedido_id ? { ...actual, estado } : actual
      )));
      setMensaje(`${pedido.codigo}: estado actualizado.`);
    } catch (fallo) {
      setError(fallo.message);
    } finally {
      setPedidoEnProceso(null);
    }
  }

  async function borrarPedido(pedido) {
    if (!window.confirm(`¿Eliminar permanentemente el pedido ${pedido.codigo}?`)) return;
    setPedidoEnProceso(pedido.pedido_id);
    setError('');
    setMensaje('');
    try {
      await eliminarPedido(pedido.pedido_id);
      setPedidos((actuales) => actuales.filter(
        (actual) => actual.pedido_id !== pedido.pedido_id,
      ));
      setMensaje(`${pedido.codigo}: pedido eliminado.`);
    } catch (fallo) {
      setError(fallo.message);
    } finally {
      setPedidoEnProceso(null);
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <details className="max-w-2xl text-sm text-gray-600">
          <summary className="cursor-pointer font-medium text-gray-700">
            Información sobre los pedidos
          </summary>
          <p className="mt-2">
            Los pedidos quedan registrados al pulsar el botón de WhatsApp. El código único también
            se incluye en el mensaje para que puedas corroborarlo; WhatsApp no confirma si el mensaje
            finalmente fue enviado.
          </p>
        </details>
        <button
          type="button"
          onClick={() => setRecarga((valor) => valor + 1)}
          disabled={cargando}
          className="shrink-0 rounded border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          Actualizar
        </button>
      </div>

      {error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {mensaje && <p role="status" className="rounded bg-green-50 p-3 text-sm text-green-700">{mensaje}</p>}

      {cargando ? (
        <p className="py-10 text-center text-gray-500">Cargando pedidos...</p>
      ) : pedidos.length === 0 ? (
        <p className="rounded-lg border border-dashed border-gray-300 py-10 text-center text-gray-500">
          Todavía no hay pedidos registrados.
        </p>
      ) : (
        <div className="space-y-4">
          {pedidos.map((pedido) => (
            <article
              key={pedido.pedido_id}
              className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm md:p-5"
            >
              <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h2 className="text-lg font-bold text-gray-900">{pedido.codigo}</h2>
                    <span className="text-sm text-gray-500">{fechaPedido(pedido.created_at)}</span>
                  </div>
                  <ul className="mt-3 space-y-2">
                    {(Array.isArray(pedido.detalle) ? pedido.detalle : []).map((item, index) => (
                      <li key={`${pedido.pedido_id}-${index}`} className="text-sm text-gray-700">
                        <span className="font-medium">
                          {item.cantidad} × {item.nombre}
                          {item.tipo === 'combo' ? ' (combo)' : ''}
                        </span>
                        <span className="ml-2 text-gray-500">
                          {moneda.format(Number(item.subtotal) || 0)}
                        </span>
                        {textoCaracteristicas(item.caracteristicas) && (
                          <p className="text-xs text-gray-500">
                            {textoCaracteristicas(item.caracteristicas)}
                          </p>
                        )}
                        {item.componentes?.length > 0 && (
                          <p className="text-xs text-gray-500">
                            Incluye: {item.componentes.map((componente) => (
                              `${componente.cantidad} × ${componente.nombre}${componente.marca ? ` - ${componente.marca}` : ''}`
                            )).join(', ')}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-base font-bold text-gray-900">
                    Total: {moneda.format(Number(pedido.total) || 0)}
                  </p>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row md:min-w-64 md:flex-col">
                  <label className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Estado
                    <select
                      value={pedido.estado}
                      onChange={(event) => cambiarEstado(pedido, event.target.value)}
                      disabled={pedidoEnProceso === pedido.pedido_id}
                      className="mt-1 block w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal text-gray-800 disabled:opacity-50"
                    >
                      {estados.map((estado) => (
                        <option
                          key={estado}
                          value={estado}
                          disabled={estado === 'Pendiente de pago'}
                        >
                          {estado}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => borrarPedido(pedido)}
                    disabled={pedidoEnProceso === pedido.pedido_id}
                    className="rounded border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    Eliminar pedido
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
