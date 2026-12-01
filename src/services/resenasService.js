import { apiRequest } from './apiClient.js';

export function listarResenas() {
  return apiRequest('/resenas');
}

export function crearResena(resena) {
  return apiRequest('/resenas', {
    method: 'POST',
    body: JSON.stringify(resena),
  });
}

export function listarResenasAdmin(estado) {
  return apiRequest(`/resenas/admin?estado=${encodeURIComponent(estado)}`);
}

export function actualizarEstadoResena(resenaId, estado) {
  return apiRequest(`/resenas/admin/${resenaId}`, {
    method: 'PUT',
    body: JSON.stringify({ estado }),
  });
}

export function eliminarResena(resenaId) {
  return apiRequest(`/resenas/admin/${resenaId}`, {
    method: 'DELETE',
  });
}
