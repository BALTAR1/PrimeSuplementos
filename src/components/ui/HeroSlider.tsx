// Importa hooks de React para estado y efectos
import { useState, useEffect, useCallback } from 'react';
// Importa íconos para navegación del slider
import { ChevronLeft, ChevronRight } from 'lucide-react';

// Interfaz para los datos de cada banner
interface Banner {
  banner_id: number;
  titulo: string;
  descripcion: string;
  imagen_url: string;
  orden: number;
  activo: boolean;
}

// Props: los banners pueden venir ya cargados desde el servidor (Astro)
interface HeroSliderProps {
  banners?: Banner[] | null;
}

// URL base de la API
const API_URL = import.meta.env.PUBLIC_API_URL || 'http://localhost:5000';

// Componente principal HeroSlider
export default function HeroSlider({ banners: bannersIniciales = null }: HeroSliderProps) {
  // Estado para los banners: si ya vienen del servidor, se usan de inmediato
  const [banners, setBanners] = useState<Banner[]>(bannersIniciales ?? []);
  // Estado para el índice actual del slider
  const [currentIndex, setCurrentIndex] = useState(0);
  // Estado para saber si el mouse está sobre el slider
  const [isHovered, setIsHovered] = useState(false);

  // Efecto de respaldo: si no llegaron del servidor, los pide desde el navegador
  useEffect(() => {
    if (bannersIniciales !== null) return; // ya los tenemos
    const cargarBanners = async () => {
      try {
        const response = await fetch(`${API_URL}/banners`);
        if (response.ok) {
          const data = await response.json();
          if (Array.isArray(data)) setBanners(data); // Guarda banners en estado
        }
      } catch (error) {
        // Error silencioso: queda el banner local
      }
    };
    cargarBanners();
  }, []);

  // Total de slides
  const totalSlides = banners.length;

  // Función para ir al siguiente slide
  const nextSlide = useCallback(() => {
    setCurrentIndex((prev) => (prev + 1) % totalSlides);
  }, [totalSlides]);

  // Función para ir al slide anterior
  const prevSlide = useCallback(() => {
    setCurrentIndex((prev) => (prev - 1 + totalSlides) % totalSlides);
  }, [totalSlides]);

  // Efecto para auto-slide cada 3 segundos si no está el mouse encima
  useEffect(() => {
    if (!isHovered && totalSlides > 0) {
      const interval = setInterval(nextSlide, 3000);
      return () => clearInterval(interval);
    }
  }, [isHovered, nextSlide, totalSlides]);

  // Banner local: se muestra si no hay banners de la API
  if (banners.length === 0) {
    return (
      <section className="relative w-screen overflow-hidden bg-[#090909] h-[440px] md:h-[650px]">
        <div className="max-w-7xl mx-auto px-6 md:px-12 h-full relative z-10">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_40%,rgba(168,118,62,0.3),transparent_38%)]" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center h-full">
            <div className="relative text-center md:text-left order-2 md:order-1">
              <p className="text-[#c68b52] font-bold uppercase tracking-[0.3em] text-xs md:text-sm mb-5">Prime Suplementos</p>
              <h1 className="text-4xl md:text-6xl lg:text-7xl font-black text-white mb-5 leading-[0.95] uppercase">
                Potenciá tu
                <span className="block text-[#c68b52]">rendimiento</span>
              </h1>
              <p className="text-base md:text-xl text-white/65 max-w-lg mb-8">Suplementación de calidad para acompañar cada objetivo.</p>
              <div className="flex flex-col items-center gap-3 sm:flex-row md:justify-start">
                <a href="/productos" className="inline-block w-full rounded-sm bg-[#a8763e] px-7 py-3 font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#c68b52] sm:w-auto">Ver productos</a>
                <a href="/combos" className="inline-block w-full rounded-sm border border-white/25 px-7 py-3 text-center font-bold uppercase tracking-wider text-white transition-colors hover:border-[#c68b52] hover:text-[#c68b52] sm:w-auto">Ver combos →</a>
              </div>
              <p className="mt-5 text-xs font-bold uppercase tracking-[0.2em] text-white/60 md:hidden">
                Fuerza • Energía • Resultados
              </p>
            </div>
            <div className="order-1 md:order-2 relative flex justify-center items-center">
              <img
                src="/images/ShakerHeader.webp"
                alt="Shaker de proteína"
                width={1024}
                height={1024}
                fetchPriority="high"
                className="shaker-float relative z-10 w-56 h-56 md:w-96 md:h-96 lg:w-[500px] lg:h-[500px] object-contain drop-shadow-[0_20px_40px_rgba(0,0,0,0.5)]"
              />
            </div>
          </div>
        </div>
      </section>
    );
  }

  // Renderiza el slider de banners
  return (
    <section 
      className="relative w-screen overflow-hidden bg-[#090909] h-[320px] md:h-[600px] left-1/2 right-1/2 -ml-[50vw] -mr-[50vw]"
      style={{ left: '50%', right: '50%', marginLeft: '-50vw', marginRight: '-50vw' }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Wrapper del slider, mueve los banners según el índice */}
      <div 
        className="flex transition-transform duration-500 ease-in-out h-full"
        style={{ transform: `translateX(-${currentIndex * 100}vw)` }}
      >
        {/* Renderiza cada banner: el primero carga con prioridad, los demás esperan */}
        {banners.map((banner, i) => (
          <div key={banner.banner_id} className="min-w-screen flex-shrink-0 h-full">
            <img
              src={banner.imagen_url}
              alt={banner.titulo || 'Banner'}
              loading={i === 0 ? 'eager' : 'lazy'}
              fetchPriority={i === 0 ? 'high' : 'auto'}
              decoding="async"
              className="w-screen h-full object-contain md:object-cover md:object-center"
              style={{objectPosition: 'center top'}}
            />
          </div>
        ))}
      </div>

      {/* Botón para ir al slide anterior */}
      <button
        onClick={prevSlide}
        className="absolute left-4 top-1/2 -translate-y-1/2 z-10 
                   bg-white/70 hover:bg-white rounded-full p-2 
                   transition-all duration-200 shadow-md hover:shadow-lg
                   focus:outline-none focus:ring-2 focus:ring-white/50"
        aria-label="Anterior"
      >
        <ChevronLeft className="w-6 h-6 text-gray-800" />
      </button>

      {/* Botón para ir al slide siguiente */}
      <button
        onClick={nextSlide}
        className="absolute right-4 top-1/2 -translate-y-1/2 z-10 
                   bg-white/70 hover:bg-white rounded-full p-2 
                   transition-all duration-200 shadow-md hover:shadow-lg
                   focus:outline-none focus:ring-2 focus:ring-white/50"
        aria-label="Siguiente"
      >
        <ChevronRight className="w-6 h-6 text-gray-800" />
      </button>
    </section>
  );
}