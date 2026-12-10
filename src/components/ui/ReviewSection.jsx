import { useEffect, useState } from 'react';
import { listarResenas } from '../../services/resenasService.js';

function fechaResena(valor) {
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return '';
  return new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium' }).format(fecha);
}

export default function ReviewSection() {
  const [resenas, setResenas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let vigente = true;
    listarResenas()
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
  }, []);

  return (
    <section className="mb-8 w-full bg-[#f7f7f5] px-4 py-16 md:px-8 md:py-24">
      <div className="mx-auto max-w-7xl">
        <div className="mb-10 text-center">
          <p className="mb-3 text-sm font-bold uppercase tracking-[0.3em] text-[#a8763e]">
            Comunidad Prime
          </p>
          <h2 className="text-3xl font-black uppercase tracking-tight text-[#111] md:text-5xl">
            Experiencias de clientes
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-black/60 md:text-lg">
            Reseñas compartidas por quienes ya compraron en Prime.
          </p>
        </div>

        {error && (
          <p role="alert" className="mb-6 rounded-sm border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            No se pudieron cargar las reseñas publicadas: {error}
          </p>
        )}

        {cargando ? (
          <p className="mb-8 text-center text-sm text-gray-500">Cargando reseñas...</p>
        ) : resenas.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {resenas.map((resena) => (
              <article key={resena.resena_id} className="rounded-sm border border-black/10 bg-white p-6 shadow-sm">
                <p className="mb-3 text-[#a8763e]" aria-label={`${resena.calificacion} de 5 estrellas`}>
                  {'★'.repeat(resena.calificacion)}{'☆'.repeat(5 - resena.calificacion)}
                </p>
                <p className="mb-5 h-[4.875rem] line-clamp-3 leading-relaxed text-gray-800">
                  “{resena.comentario.replace(/\s+,/g, ',')}”
                </p>
                <div className="border-t border-black/10 pt-4">
                  <p className="font-bold text-[#111]">{resena.nombre}, {resena.ciudad}</p>
                  <p className="mt-1 text-sm text-gray-500">{resena.producto}</p>
                  {resena.created_at && (
                    <p className="mt-1 text-xs text-gray-400">{fechaResena(resena.created_at)}</p>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : !error ? (
          <p className="text-center text-gray-500">Todavía no hay reseñas aprobadas.</p>
        ) : null}

        <div className="mt-8 text-center">
          <a
            href="/dejar-resena"
            className="inline-flex items-center gap-2 rounded-sm bg-[#a8763e] px-7 py-3 font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#c68b52] focus:outline-none focus:ring-2 focus:ring-[#c68b52] focus:ring-offset-2"
          >
            Dejá tu reseña
            <span aria-hidden="true">→</span>
          </a>
        </div>
      </div>
    </section>
  );
}
