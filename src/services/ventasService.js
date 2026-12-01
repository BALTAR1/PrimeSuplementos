import { apiRequest } from './apiClient.js';

export function obtenerMesesVentas() {
  return apiRequest('/ventas/meses');
}

export function obtenerAnalisisVentas(mes, comparar) {
  const params = new URLSearchParams({ mes });
  if (comparar) params.set('comparar', comparar);
  return apiRequest(`/ventas/analisis?${params}`);
}

export function obtenerAnalisisAnualVentas(anio) {
  const params = new URLSearchParams({ anio });
  return apiRequest(`/ventas/analisis-anual?${params}`);
}

export function importarVentasExcel(archivo, mes) {
  const formulario = new FormData();
  formulario.append('file', archivo);
  if (mes) formulario.append('mes', mes);
  return apiRequest('/ventas/importar', {
    method: 'POST',
    body: formulario,
  });
}
