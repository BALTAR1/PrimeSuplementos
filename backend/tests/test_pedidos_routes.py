import unittest
from types import SimpleNamespace
from unittest.mock import patch

from flask import Flask

from pedidos_utils import ESTADOS_PEDIDO
from routes.pedidos import actualizar_pedido, eliminar_pedido


class PedidoQuery:
    def __init__(self, response):
        self.response = response

    def update(self, payload):
        return self

    def delete(self):
        return self

    def eq(self, field, value):
        return self

    def execute(self):
        return self.response


class PedidosRoutesTests(unittest.TestCase):
    def setUp(self):
        self.app = Flask(__name__)

    def crear_cliente_supabase_falso(self, data):
        query = PedidoQuery(SimpleNamespace(data=data))
        table = SimpleNamespace(
            update=query.update,
            delete=query.delete,
            eq=query.eq,
            execute=query.execute,
        )
        return SimpleNamespace(table=lambda nombre: table)

    def test_actualiza_estado_sin_select_en_el_builder_filtrado(self):
        cliente = self.crear_cliente_supabase_falso([{'pedido_id': 1}])
        with patch('routes.pedidos.supabase', cliente):
            with self.app.test_request_context(
                '/pedidos/admin/1',
                method='PUT',
                json={'estado': ESTADOS_PEDIDO[2]},
            ):
                respuesta, estado = actualizar_pedido.__wrapped__(1)

        self.assertEqual(estado, 200)
        self.assertEqual(respuesta.get_json()['mensaje'], 'Estado del pedido actualizado.')

    def test_elimina_pedido_sin_select_en_el_builder_filtrado(self):
        cliente = self.crear_cliente_supabase_falso([{'pedido_id': 1}])
        with patch('routes.pedidos.supabase', cliente):
            with self.app.test_request_context('/pedidos/admin/1', method='DELETE'):
                respuesta, estado = eliminar_pedido.__wrapped__(1)

        self.assertEqual(estado, 200)
        self.assertEqual(respuesta.get_json()['mensaje'], 'Pedido eliminado.')

    def test_no_permite_marcar_pendiente_de_pago_manualmente(self):
        with self.app.test_request_context(
            '/pedidos/admin/1',
            method='PUT',
            json={'estado': ESTADOS_PEDIDO[1]},
        ):
            respuesta, estado = actualizar_pedido.__wrapped__(1)

        self.assertEqual(estado, 400)
        self.assertIn('estado', respuesta.get_json()['error'])


if __name__ == '__main__':
    unittest.main()
