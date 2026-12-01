import unittest
from datetime import datetime
from io import BytesIO

from openpyxl import Workbook

from ventas_utils import (
    calcular_variaciones,
    parsear_excel,
    parsear_importe,
    resumir_anio,
    resumir_ventas,
)


class VentasUtilsTests(unittest.TestCase):
    def crear_excel_ejemplo(self):
        libro = Workbook()
        hoja = libro.active
        hoja.append(['AGUS y BALTI DICIEMBRE'])
        hoja.append([
            'SUPLEMENTOS',
            'COSTO',
            '$ VENTA',
            'GANANCIA :)',
            'DEBEN $',
            'ESTADO',
            'FECHA DE PAGO',
        ])
        hoja.append([
            'Creatina Gold 300gr doypack',
            19130,
            27000,
            7870,
            None,
            None,
            datetime(2026, 12, 1),
        ])
        hoja.append([
            'Pure Proteico 150 g - GRANGER',
            4490,
            0,
            -4490,
            None,
            'Regalo',
            datetime(2026, 12, 1),
        ])
        hoja.append([None, None, None, 0, None, None, None])
        hoja.append([None, 23620, 27000, 3380, None, None, None])
        buffer = BytesIO()
        libro.save(buffer)
        return buffer.getvalue()

    def test_parsea_el_formato_del_ejemplo_y_omite_totales(self):
        resultado = parsear_excel(self.crear_excel_ejemplo())
        registros = resultado['registros']

        self.assertEqual(len(registros), 2)
        self.assertEqual(resultado['filas_omitidas'], 0)
        self.assertEqual(registros[0]['fecha_pago'].isoformat(), '2026-12-01')
        self.assertEqual(registros[0]['precio_costo'], 19130)
        self.assertEqual(registros[0]['precio_venta'], 27000)
        self.assertEqual(registros[1]['estado'], 'Regalo')

        resumen = resumir_ventas(registros)
        self.assertEqual(resumen['unidades'], 2)
        self.assertEqual(resumen['ventas_totales'], 27000)
        self.assertEqual(resumen['costo_total'], 23620)
        self.assertEqual(resumen['ganancia_bruta'], 3380)
        self.assertEqual(resumen['saldo_pendiente'], 0)

    def test_asigna_mes_respaldo_y_conserva_ventas_con_notas_en_deuda(self):
        libro = Workbook()
        hoja = libro.active
        hoja.append(['ozz'])
        hoja.append(['SUPLEMENTOS', 'COSTO', '$ VENTA', 'DEBEN $', 'ESTADO'])
        hoja.append(['Producto válido', '$18,219.00', '$27,000.00', None, None])
        hoja.append(['Fila sin costo', None, '$27,000.00', None, None])
        hoja.append(['Producto sorteado', 8000, 0, 'La Sorteamos', None])
        buffer = BytesIO()
        libro.save(buffer)

        resultado = parsear_excel(buffer.getvalue(), '2026-03')

        self.assertEqual(len(resultado['registros']), 2)
        self.assertEqual(resultado['filas_omitidas'], 1)
        self.assertEqual(resultado['deudas_como_nota'], 1)
        self.assertEqual(
            resultado['registros'][0]['fecha_pago'].isoformat(),
            '2026-03-01',
        )
        self.assertEqual(resultado['registros'][1]['estado'], 'La Sorteamos')
        self.assertEqual(
            resumir_ventas(resultado['registros'])['ganancia_bruta'],
            781,
        )

    def test_detecta_fechas_fuera_del_mes_seleccionado(self):
        libro = Workbook()
        hoja = libro.active
        hoja.append(['Ventas'])
        hoja.append(['SUPLEMENTOS', 'COSTO', '$ VENTA', 'FECHA DE PAGO'])
        hoja.append(['Fecha incorrecta', 100, 150, datetime(2026, 1, 10)])
        hoja.append(['Fecha correcta', 100, 150, datetime(2026, 10, 2)])
        buffer = BytesIO()
        libro.save(buffer)

        resultado = parsear_excel(buffer.getvalue(), '2026-10')

        self.assertEqual(len(resultado['registros']), 2)
        self.assertEqual(resultado['cantidad_filas_fuera_mes'], 1)
        self.assertEqual(
            resultado['filas_fuera_mes'],
            [{
                'hoja': 'Sheet',
                'fila': 3,
                'producto': 'Fecha incorrecta',
                'fecha_pago': '2026-01-10',
            }],
        )

    def test_exige_mes_respaldo_si_no_hay_columna_fecha(self):
        libro = Workbook()
        hoja = libro.active
        hoja.append(['SUPLEMENTOS', 'COSTO', '$ VENTA'])
        hoja.append(['Producto', 100, 150])
        buffer = BytesIO()
        libro.save(buffer)

        with self.assertRaisesRegex(ValueError, 'Selecciona un mes/año'):
            parsear_excel(buffer.getvalue())

    def test_parsea_importes_con_separadores_locales(self):
        self.assertEqual(parsear_importe('$19.130,00', 'prueba'), 19130)
        self.assertEqual(parsear_importe('$27,000.00', 'prueba'), 27000)

    def test_rechaza_importes_negativos_y_fecha_vacia(self):
        self.assertEqual(parsear_importe('-$4,490.00', 'prueba'), -4490)
        libro = Workbook()
        hoja = libro.active
        hoja.append(['SUPLEMENTOS', 'COSTO', '$ VENTA', 'FECHA DE PAGO'])
        hoja.append(['Producto', 100, 150, None])
        buffer = BytesIO()
        libro.save(buffer)

        with self.assertRaisesRegex(ValueError, 'filas incompletas o inválidas'):
            parsear_excel(buffer.getvalue())

    def test_calcula_variacion_porcentual_sin_dividir_por_cero(self):
        actual = resumir_ventas([{
            'producto': 'Producto',
            'precio_costo': 50,
            'precio_venta': 100,
            'deben': 0,
        }])
        anterior = resumir_ventas([])

        variaciones = calcular_variaciones(actual, anterior)

        self.assertIsNone(variaciones['ventas_totales']['variacion_pct'])
        self.assertEqual(variaciones['ganancia_bruta']['diferencia'], 50)

    def test_resumen_anual_destaca_el_mes_con_mayor_ganancia(self):
        registros = [
            {
                'producto': 'Producto A',
                'precio_costo': 40,
                'precio_venta': 100,
                'deben': 0,
                'fecha_pago': '2026-01-15',
            },
            {
                'producto': 'Producto B',
                'precio_costo': 100,
                'precio_venta': 200,
                'deben': 0,
                'fecha_pago': '2026-02-15',
            },
        ]

        resumen = resumir_anio(2026, registros)

        self.assertEqual(len(resumen['meses']), 12)
        self.assertEqual(resumen['mejor_mes']['mes'], '2026-02')
        self.assertEqual(resumen['mejor_mes']['ganancia_bruta'], 100)
        self.assertEqual(resumen['meses'][2]['unidades'], 0)

    def test_resumen_anual_acumula_productos_de_todos_los_meses_sin_limitar(self):
        registros = [
            {
                'producto': 'Creatina',
                'precio_costo': 50,
                'precio_venta': 100,
                'deben': 0,
                'fecha_pago': fecha,
            }
            for fecha in ('2026-01-15', '2026-02-15', '2026-03-15')
        ]
        registros.extend({
            'producto': f'Producto {numero}',
            'precio_costo': 50,
            'precio_venta': 100,
            'deben': 0,
            'fecha_pago': '2026-04-15',
        } for numero in range(10))
        registros.append({
            'producto': 'Fuera del año',
            'precio_costo': 50,
            'precio_venta': 100,
            'deben': 0,
            'fecha_pago': '2025-12-15',
        })

        resumen = resumir_anio(2026, registros)

        self.assertEqual(len(resumen['productos_mas_vendidos']), 11)
        self.assertEqual(resumen['productos_mas_vendidos'][0]['producto'], 'Creatina')
        self.assertEqual(resumen['productos_mas_vendidos'][0]['unidades'], 3)
        self.assertEqual(resumen['productos_mas_vendidos'][0]['ventas'], 300)
        self.assertNotIn(
            'Fuera del año',
            [producto['producto'] for producto in resumen['productos_mas_vendidos']],
        )


if __name__ == '__main__':
    unittest.main()
