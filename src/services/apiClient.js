import { supabase } from '../lib/supabaseCliente.js';

const API_URL = (
  import.meta.env.PUBLIC_API_URL || 'http://localhost:5000'
).replace(/\/+$/, '');
const TOKEN_KEY = 'supabase_token';
let renovacionEnCurso = null;

async function obtenerTokenVigente() {
  if (typeof window === 'undefined') return null;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
      return token;
    }
  } catch (error) {
    // Falls back to the cached token; a rejected token triggers refresh below.
  }
  return localStorage.getItem(TOKEN_KEY);
}

function renovarToken() {
  if (!renovacionEnCurso) {
    renovacionEnCurso = (async () => {
      try {
        const { data, error } = await supabase.auth.refreshSession();
        const token = data?.session?.access_token;
        if (!error && token) {
          localStorage.setItem(TOKEN_KEY, token);
          return token;
        }
      } catch (error) {
        // The request will sign out if the session cannot be renewed.
      }
      return null;
    })().finally(() => {
      renovacionEnCurso = null;
    });
  }
  return renovacionEnCurso;
}

async function cerrarSesionPorVencimiento() {
  try {
    await supabase.auth.signOut();
  } catch (error) {
    // The local token is cleared even if remote sign-out fails.
  }
  localStorage.removeItem(TOKEN_KEY);
  if (window.location.pathname.startsWith('/dashboard')) {
    window.location.href = '/login';
  }
}

export async function apiRequest(path, options = {}) {
  const token = await obtenerTokenVigente();
  const esFormulario = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const enviar = (tokenActual) => {
    const headers = new Headers(options.headers || {});
    if (!headers.has('Content-Type') && !esFormulario) {
      headers.set('Content-Type', 'application/json');
    }
    if (tokenActual) headers.set('Authorization', `Bearer ${tokenActual}`);
    return fetch(`${API_URL}${path}`, { ...options, headers });
  };
  const enviarConManejoDeRed = async (tokenActual) => {
    try {
      return await enviar(tokenActual);
    } catch (error) {
      throw new Error(
        'No se pudo conectar con el backend. Verificá que esté publicado y que PUBLIC_API_URL en Vercel apunte a su URL HTTPS, no a localhost.',
      );
    }
  };

  let response = await enviarConManejoDeRed(token);
  if (response.status === 401 && token) {
    const tokenNuevo = await renovarToken();
    if (tokenNuevo) response = await enviarConManejoDeRed(tokenNuevo);
    if (response.status === 401) {
      await cerrarSesionPorVencimiento();
      throw new Error('Tu sesión venció. Volvé a iniciar sesión.');
    }
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || data.message || `Error ${response.status}: ${response.statusText}`);
  }
  return data;
}
