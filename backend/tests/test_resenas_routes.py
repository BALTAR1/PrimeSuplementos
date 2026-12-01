import unittest
from types import SimpleNamespace
from unittest.mock import patch
from uuid import UUID

from flask import Flask

from routes.resenas import (
    actualizar_estado_resena,
    eliminar_resena,
    resenas_bp,
)


class ResenaMutationQuery:
    def __init__(self, response):
        self.response = response
        self.filters = []

    def eq(self, field, value):
        self.filters.append((field, value))
        return self

    def execute(self):
        return self.response


class ResenaQuery:
    def __init__(self, data):
        self.response = SimpleNamespace(data=data)
        self.inserted = None
        self.filters = []
        self.selected = None
        self.updated = None
        self.deleted = False
        self.limits = []

    def insert(self, payload):
        self.inserted = payload
        return self

    def select(self, fields):
        self.selected = fields
        return self

    def update(self, payload):
        self.updated = payload
        return ResenaMutationQuery(self.response)

    def delete(self):
        self.deleted = True
        return ResenaMutationQuery(self.response)

    def eq(self, field, value):
        self.filters.append((field, value))
        return self

    def order(self, field, desc=False):
        return self

    def limit(self, value):
        self.limits.append(value)
        return self

    def execute(self):
        return self.response


class ResenasRoutesTests(unittest.TestCase):
    def setUp(self):
        self.app = Flask(__name__)
        self.app.register_blueprint(resenas_bp)
        self.cliente = self.app.test_client()

    def test_crea_resena_pendiente_con_datos_limpiados(self):
        query = ResenaQuery([{'resena_id': '123'}])
        cliente_supabase = SimpleNamespace(table=lambda nombre: query)
        with patch('routes.resenas.supabase', cliente_supabase):
            respuesta = self.cliente.post('/resenas', json={
                'nombre': '  Martina  ',
                'ciudad': ' San Juan ',
                'producto': ' Creatina ',
                'calificacion': 5,
                'comentario': 'Muy buena experiencia con la compra.',
                'autorizo_publicacion': True,
            })

        self.assertEqual(respuesta.status_code, 201)
        self.assertEqual(query.inserted['nombre'], 'Martina')
        self.assertEqual(query.inserted['estado'], 'pendiente')
        self.assertTrue(query.inserted['autorizo_publicacion'])

    def test_rechaza_resena_sin_autorizacion(self):
        respuesta = self.cliente.post('/resenas', json={
            'nombre': 'Martina',
            'ciudad': 'San Juan',
            'producto': 'Creatina',
            'calificacion': 5,
            'comentario': 'Muy buena experiencia con la compra.',
        })

        self.assertEqual(respuesta.status_code, 400)
        self.assertIn('autorizar', respuesta.get_json()['error'])

    def test_publico_solo_consulta_resenas_aprobadas(self):
        query = ResenaQuery([{'resena_id': '123', 'estado': 'aprobada'}])
        cliente_supabase = SimpleNamespace(table=lambda nombre: query)
        with patch('routes.resenas.supabase', cliente_supabase):
            respuesta = self.cliente.get('/resenas')

        self.assertEqual(respuesta.status_code, 200)
        self.assertIn(('estado', 'aprobada'), query.filters)
        self.assertEqual(query.limits, [3])

    def test_admin_requiere_token(self):
        respuesta = self.cliente.get('/resenas/admin')

        self.assertEqual(respuesta.status_code, 401)

    def test_rechaza_estado_no_textual_al_modificar_resena(self):
        with self.app.test_request_context(
            '/resenas/admin/00000000-0000-0000-0000-000000000001',
            method='PUT',
            json={'estado': []},
        ):
            respuesta, estado = actualizar_estado_resena.__wrapped__(
                UUID('00000000-0000-0000-0000-000000000001')
            )

        self.assertEqual(estado, 400)
        self.assertIn('estado', respuesta.get_json()['error'])

    def test_aprueba_resena_sin_select_despues_de_update(self):
        query = ResenaQuery([{'resena_id': '00000000-0000-0000-0000-000000000001'}])
        cliente_supabase = SimpleNamespace(table=lambda nombre: query)
        with patch('routes.resenas.supabase', cliente_supabase):
            with self.app.test_request_context(
                '/resenas/admin/00000000-0000-0000-0000-000000000001',
                method='PUT',
                json={'estado': 'aprobada'},
            ):
                respuesta, estado = actualizar_estado_resena.__wrapped__(
                    UUID('00000000-0000-0000-0000-000000000001')
                )

        self.assertEqual(estado, 200)
        self.assertEqual(query.updated, {'estado': 'aprobada'})

    def test_elimina_resena_sin_select_despues_de_delete(self):
        query = ResenaQuery([{'resena_id': '00000000-0000-0000-0000-000000000001'}])
        cliente_supabase = SimpleNamespace(table=lambda nombre: query)
        with patch('routes.resenas.supabase', cliente_supabase):
            with self.app.test_request_context(
                '/resenas/admin/00000000-0000-0000-0000-000000000001',
                method='DELETE',
            ):
                respuesta, estado = eliminar_resena.__wrapped__(
                    UUID('00000000-0000-0000-0000-000000000001')
                )

        self.assertEqual(estado, 200)
        self.assertTrue(query.deleted)


if __name__ == '__main__':
    unittest.main()
