import type { APIRoute } from 'astro';
import {
	getActiveCatalogProducts,
	getCatalogPrices,
} from '../lib/seoCatalog';

const escapeXml = (value: string) =>
	value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');

const cleanText = (value: string, maxLength: number) =>
	value
		.replace(/<[^>]*>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, maxLength);

const absoluteUrl = (value: string, site: URL): string | null => {
	try {
		const url = new URL(value, site);
		return ['http:', 'https:'].includes(url.protocol) ? url.toString() : null;
	} catch {
		return null;
	}
};

export const GET: APIRoute = async ({ site }) => {
	const products = await getActiveCatalogProducts();
	const prices = await getCatalogPrices(products);
	const items: string[] = [];

	for (const product of products) {
		const price = prices.get(product.producto_id);
		const imageLink = product.imagen_url
			? absoluteUrl(product.imagen_url, site)
			: null;

		if (!Number.isFinite(price) || !imageLink) {
			console.warn(`Producto ${product.producto_id} omitido del feed: precio o imagen no válidos.`);
			continue;
		}

		const fields: Array<[string, string]> = [
			['g:id', String(product.producto_id)],
			['g:title', cleanText(product.nombre, 150)],
			['g:description', cleanText(product.descripcion || product.nombre, 5000)],
			['g:link', new URL(`/producto/${product.producto_id}`, site).toString()],
			['g:image_link', imageLink],
			['g:availability', Number(product.stock) > 0 ? 'in_stock' : 'out_of_stock'],
			['g:price', `${price.toFixed(2)} ARS`],
			['g:condition', 'new'],
		];

		if (product.marcas?.nombre) {
			fields.push(['g:brand', product.marcas.nombre]);
		}

		items.push(
			`<item>${fields
				.map(([name, value]) => `<${name}>${escapeXml(value)}</${name}>`)
				.join('')}</item>`,
		);
	}

	return new Response(
		`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>Prime Suplementos</title><link>${escapeXml(site.toString())}</link><description>Catálogo de productos de Prime Suplementos</description>${items.join('')}</channel></rss>`,
		{
			headers: {
				'Content-Type': 'application/xml; charset=utf-8',
				'Cache-Control': 'public, max-age=300, stale-while-revalidate=300',
			},
		},
	);
};
