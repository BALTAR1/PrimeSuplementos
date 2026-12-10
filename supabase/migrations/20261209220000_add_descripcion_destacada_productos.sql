ALTER TABLE public.productos
ADD COLUMN IF NOT EXISTS descripcion_destacada text;

NOTIFY pgrst, 'reload schema';
