import { apiRequest } from './apiClient.js';

export function crearPedido(items) {
  return apiRequest('/pedidos/crear', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items }),
  });
}

export function listarPedidos() {
  return apiRequest('/pedidos/admin');
}

export function actualizarEstadoPedido(pedidoId, estado) {
  return apiRequest(`/pedidos/admin/${pedidoId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ estado }),
  });
}

export function eliminarPedido(pedidoId) {
  return apiRequest(`/pedidos/admin/${pedidoId}`, {
    method: 'DELETE',
  });
}
