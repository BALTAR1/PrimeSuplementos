import { useState } from 'react';
import { crearResena } from '../../services/resenasService.js';

const formularioInicial = {
  nombre: '',
  ciudad: '',
  producto: '',
  calificacion: '',
  comentario: '',
  autorizo_publicacion: false,
};

export default function ReviewForm() {
  const [formulario, setFormulario] = useState(formularioInicial);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  function actualizarCampo(event) {
    const { name, value, checked, type } = event.target;
    setFormulario((actual) => ({
      ...actual,
      [name]: type === 'checkbox' ? checked : value,
    }));
  }

  async function enviarResena(event) {
    event.preventDefault();
    setEnviando(true);
    setError('');
    setMensaje('');

    try {
      await crearResena({
        ...formulario,
        calificacion: Number(formulario.calificacion),
      });
      setFormulario({ ...formularioInicial });
      setMensaje('¡Gracias! Tu reseña quedó pendiente de revisión.');
    } catch (fallo) {
      setError(fallo.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form
      onSubmit={enviarResena}
      className="mx-auto max-w-3xl space-y-4 rounded-sm border border-black/10 bg-white p-5 shadow-md md:p-8"
    >
      <div>
        <h2 className="text-xl font-black uppercase text-[#111] md:text-2xl">Tu experiencia</h2>
        <p className="mt-2 text-sm text-gray-600">
          La reseña solo aparecerá en el sitio si es aprobada.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="text-sm font-semibold text-gray-700">
          Nombre
          <input
            name="nombre"
            type="text"
            required
            minLength={2}
            maxLength={80}
            autoComplete="name"
            value={formulario.nombre}
            onChange={actualizarCampo}
            className="mt-1 block w-full rounded-sm border border-gray-300 px-3 py-2 font-normal"
          />
        </label>
        <label className="text-sm font-semibold text-gray-700">
          Ciudad
          <input
            name="ciudad"
            type="text"
            required
            minLength={2}
            maxLength={100}
            autoComplete="address-level2"
            value={formulario.ciudad}
            onChange={actualizarCampo}
            className="mt-1 block w-full rounded-sm border border-gray-300 px-3 py-2 font-normal"
          />
        </label>
        <label className="text-sm font-semibold text-gray-700">
          Producto que compraste
          <input
            name="producto"
            type="text"
            required
            minLength={2}
            maxLength={120}
            value={formulario.producto}
            onChange={actualizarCampo}
            className="mt-1 block w-full rounded-sm border border-gray-300 px-3 py-2 font-normal"
          />
        </label>
        <label className="text-sm font-semibold text-gray-700">
          Calificación
          <select
            name="calificacion"
            required
            value={formulario.calificacion}
            onChange={actualizarCampo}
            className="mt-1 block w-full rounded-sm border border-gray-300 bg-white px-3 py-2 font-normal"
          >
            <option value="" disabled>Elegí una calificación</option>
            {[5, 4, 3, 2, 1].map((valor) => (
              <option key={valor} value={valor}>{valor} de 5 estrellas</option>
            ))}
          </select>
        </label>
      </div>

      <label className="block text-sm font-semibold text-gray-700">
        Tu comentario
        <textarea
          name="comentario"
          required
          minLength={15}
          maxLength={1200}
          rows={4}
          value={formulario.comentario}
          onChange={actualizarCampo}
          className="mt-1 block w-full resize-y rounded-sm border border-gray-300 px-3 py-2 font-normal"
        />
      </label>

      <label className="flex items-start gap-3 text-sm text-gray-600">
        <input
          name="autorizo_publicacion"
          type="checkbox"
          required
          checked={formulario.autorizo_publicacion}
          onChange={actualizarCampo}
          className="mt-1 accent-[#a8763e]"
        />
        <span>
          Autorizo que, si se aprueba, se publique mi nombre, ciudad, producto, calificación y comentario.
        </span>
      </label>

      {error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {mensaje && <p role="status" className="rounded bg-green-50 p-3 text-sm text-green-700">{mensaje}</p>}

      <button
        type="submit"
        disabled={enviando}
        className="rounded-sm bg-[#a8763e] px-6 py-3 font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#c68b52] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {enviando ? 'Enviando...' : 'Enviar para revisión'}
      </button>
    </form>
  );
}
