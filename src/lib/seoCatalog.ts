import { supabase } from './supabaseCliente.js';

export type CatalogProduct = {
	producto_id: number;
	nombre: string;
	descripcion?: string | null;
	precio: number | string;
	stock: number;
	imagen_url?: string | null;
	activo?: boolean;
	marcas?: { nombre?: string | null } | null;
	categorias?: { categoria_id: number; nombre: string } | null;
	imagenes?: Array<{
		imagen_id: number;
		url: string;
		descripcion?: string | null;
		orden?: number | null;
		visible?: boolean | null;
	}>;
	sabores?: Array<{ sabor_id: number; nombre: string }>;
	marca?: string | null;
	precio_original?: number;
	precio_con_descuento?: number;
	descuento?: number;
};

type ActiveOffer = {
	producto_id: number;
	descuento: number;
};

const CATALOG_SELECT =
	'producto_id,nombre,descripcion,precio,stock,imagen_url,marcas(nombre),categorias(categoria_id,nombre)';

export function slugifyCategory(name: string): string {
	return name
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.trim()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

export async function getActiveCatalogProducts(): Promise<CatalogProduct[]> {
	const products: CatalogProduct[] = [];
	const pageSize = 500;

	for (let offset = 0; ; offset += pageSize) {
		const { data, error } = await supabase
			.from('productos')
			.select(CATALOG_SELECT)
			.eq('activo', true)
			.order('producto_id')
			.range(offset, offset + pageSize - 1);

		if (error) {
			throw error;
		}

		const batch = (data || []) as unknown as CatalogProduct[];
		products.push(...batch);
		if (batch.length < pageSize) {
			return products;
		}
	}
}

async function getActiveOffers(productIds: number[]): Promise<Map<number, number>> {
	if (productIds.length === 0) {
		return new Map();
	}

	const now = new Date().toISOString();
	const today = now.slice(0, 10);
	const { data, error } = await supabase
		.from('ofertas')
		.select('producto_id,descuento')
		.eq('activo', true)
		.in('producto_id', productIds)
		.or(`fecha_inicio.is.null,fecha_inicio.lte.${now}`)
		.or(`fecha_fin.is.null,fecha_fin.gte.${today}`);

	if (error) {
		throw error;
	}

	const discounts = new Map<number, number>();
	for (const offer of (data || []) as unknown as ActiveOffer[]) {
		if (!discounts.has(offer.producto_id)) {
			discounts.set(offer.producto_id, Number(offer.descuento));
		}
	}
	return discounts;
}

export async function getActiveProductById(id: number): Promise<CatalogProduct | null> {
	const { data, error } = await supabase
		.from('productos')
		.select(`
			*,
			categorias(categoria_id,nombre),
			marcas(nombre),
			imagenes:producto_imagenes(imagen_id,url,descripcion,orden,visible),
			sabores:producto_sabores(sabor_id,nombre)
		`)
		.eq('producto_id', id)
		.eq('activo', true)
		.maybeSingle();

	if (error) {
		throw error;
	}
	if (!data) {
		return null;
	}

	const product = data as unknown as CatalogProduct;
	const discounts = await getActiveOffers([id]);
	const discount = discounts.get(id);
	const images = (product.imagenes || [])
		.filter((image) => image.visible !== false)
		.sort((a, b) => (a.orden || 0) - (b.orden || 0) || a.imagen_id - b.imagen_id);
	const normalizedProduct: CatalogProduct = {
		...product,
		marca: product.marcas?.nombre || null,
		imagenes: images,
	};

	if (discount && discount > 0) {
		const price = Number(product.precio);
		normalizedProduct.precio_original = price;
		normalizedProduct.precio_con_descuento = price * (1 - discount / 100);
		normalizedProduct.descuento = discount;
	}

	return normalizedProduct;
}

export async function getCatalogPrices(
	products: CatalogProduct[],
): Promise<Map<number, number>> {
	const discounts = await getActiveOffers(products.map((product) => product.producto_id));
	const prices = new Map<number, number>();

	for (const product of products) {
		const basePrice = Number(product.precio);
		const discount = discounts.get(product.producto_id);
		prices.set(
			product.producto_id,
			discount && discount > 0 ? basePrice * (1 - discount / 100) : basePrice,
		);
	}

	return prices;
}
