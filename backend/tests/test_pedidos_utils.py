import unittest

from pedidos_utils import ESTADOS_PEDIDO, codigo_pedido, preparar_pedido


class PedidosUtilsTests(unittest.TestCase):
    def test_prepara_detalle_y_calcula_total_desde_items(self):
        pedido = preparar_pedido({
            'items': [
                {
                    'producto_id': 7,
                    'nombre': 'Proteína',
                    'cantidad': 2,
                    'precio': 12500,
                    'caracteristicas': {'sabor': 'Vainilla'},
                },
                {
                    'nombre': 'Combo energía',
                    'cantidad': 1,
                    'precio': '30000.50',
                    'combo_id': 9,
                    'productos': [{
                        'cantidad': 2,
                        'productos': {'nombre': 'Creatina', 'marca': 'Prime'},
                    }],
                },
            ],
            'total': 1,
        })

        self.assertEqual(pedido['total'], 55000.50)
        self.assertEqual(pedido['detalle'][0]['subtotal'], '25000.00')
        self.assertEqual(pedido['detalle'][0]['producto_id'], 7)
        self.assertEqual(pedido['detalle'][1]['combo_id'], 9)
        self.assertEqual(pedido['detalle'][0]['caracteristicas'], {'sabor': 'Vainilla'})
        self.assertEqual(pedido['detalle'][1]['tipo'], 'combo')
        self.assertEqual(pedido['detalle'][1]['componentes'][0]['nombre'], 'Creatina')

    def test_rechaza_pedidos_invalidos(self):
        with self.assertRaisesRegex(ValueError, 'entre 1 y 100'):
            preparar_pedido({'items': []})

        with self.assertRaisesRegex(ValueError, 'cantidad'):
            preparar_pedido({
                'items': [{'nombre': 'Producto', 'cantidad': 0, 'precio': 100}],
            })

        with self.assertRaisesRegex(ValueError, 'importe'):
            preparar_pedido({
                'items': [{'nombre': 'Producto', 'cantidad': 1, 'precio': -100}],
            })

    def test_codigo_y_estados_de_pedido(self):
        self.assertEqual(codigo_pedido(42), 'PED-000042')
        self.assertEqual(
            ESTADOS_PEDIDO,
            (
                'Pendiente de confirmación',
                'Pendiente de pago',
                'En preparación',
                'Entregado',
                'Cancelado',
            ),
        )


if __name__ == '__main__':
    unittest.main()
