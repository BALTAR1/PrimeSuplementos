import hashlib
import hmac
import unittest
from decimal import Decimal
from unittest.mock import patch

from routes.pagos import _verificar_firma_webhook, preparar_pedido_desde_catalogo


class PagosTests(unittest.TestCase):
    def test_endpoints_de_pago_no_estan_registrados_en_la_api(self):
        from main import app

        rutas = {regla.rule for regla in app.url_map.iter_rules()}
        self.assertNotIn(
            '/pedidos/admin/<int:pedido_id>/mercadopago',
            rutas,
        )
        self.assertNotIn('/pagos/mercadopago/webhook', rutas)

    def test_pedido_usa_precio_catalogo_y_no_bloquea_por_stock(self):
        producto = {
            'producto_id': 5,
            'nombre': 'Proteína vigente',
            'precio': '12500.00',
            'stock': 0,
            'activo': True,
        }
        with (
            patch('routes.pagos._producto_por_id', return_value=producto),
            patch('routes.pagos._ofertas_vigentes', return_value={}),
        ):
            pedido = preparar_pedido_desde_catalogo([{
                'producto_id': 5,
                'nombre': 'Precio manipulado',
                'precio': 1,
                'cantidad': 2,
            }])

        self.assertEqual(pedido['total'], Decimal('25000.00'))
        self.assertEqual(pedido['detalle'][0]['nombre'], 'Proteína vigente')
        self.assertEqual(pedido['detalle'][0]['producto_id'], 5)

    def test_verifica_firma_hmac_y_rechaza_firma_modificada(self):
        payment_id = '123456'
        request_id = 'request-abc'
        timestamp = '1704908010'
        secret = 'secreto-de-prueba'
        manifiesto = (
            f'id:{payment_id};request-id:{request_id};ts:{timestamp};'
        )
        firma = hmac.new(
            secret.encode('utf-8'),
            manifiesto.encode('utf-8'),
            hashlib.sha256,
        ).hexdigest()

        self.assertTrue(_verificar_firma_webhook(
            payment_id,
            f'ts={timestamp},v1={firma}',
            request_id,
            secret,
        ))
        self.assertFalse(_verificar_firma_webhook(
            payment_id,
            f'ts={timestamp},v1={firma}',
            'otro-request',
            secret,
        ))


if __name__ == '__main__':
    unittest.main()
