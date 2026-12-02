import type { APIRoute } from 'astro';
import { getActiveCatalogProducts, slugifyCategory } from '../lib/seoCatalog';

const escapeXml = (value: string) =>
	value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');

export const GET: APIRoute = async ({ site }) => {
	const products = await getActiveCatalogProducts();
	const urls = new Map<string, string | undefined>();
	const categories = new Map<number, string>();

	for (const product of products) {
		urls.set(`/producto/${product.producto_id}`, undefined);
		if (product.categorias?.categoria_id && product.categorias.nombre) {
			categories.set(product.categorias.categoria_id, product.categorias.nombre);
		}
	}

	for (const name of categories.values()) {
		urls.set(`/categoria/${slugifyCategory(name)}`, undefined);
	}

	const entries = Array.from(urls, ([pathname, lastmod]) => {
		const lastmodTag = lastmod
			? `<lastmod>${escapeXml(new Date(lastmod).toISOString())}</lastmod>`
			: '';
		return `<url><loc>${escapeXml(new URL(pathname, site).toString())}</loc>${lastmodTag}</url>`;
	}).join('');

	return new Response(
		`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries}</urlset>`,
		{
			headers: {
				'Content-Type': 'application/xml; charset=utf-8',
				'Cache-Control': 'public, max-age=3600, stale-while-revalidate=3600',
			},
		},
	);
};
