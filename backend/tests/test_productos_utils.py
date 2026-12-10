import unittest

from productos_utils import normalizar_descripcion_destacada


class DescripcionDestacadaTests(unittest.TestCase):
    def test_normaliza_espacios_y_texto_vacio(self):
        self.assertEqual(
            normalizar_descripcion_destacada('  Proteína \n de suero  '),
            'Proteína de suero',
        )
        self.assertIsNone(normalizar_descripcion_destacada(' \n '))

    def test_rechaza_valores_no_textuales_y_descripciones_largas(self):
        with self.assertRaises(ValueError):
            normalizar_descripcion_destacada(123)
        with self.assertRaises(ValueError):
            normalizar_descripcion_destacada('x' * 161)


if __name__ == '__main__':
    unittest.main()
