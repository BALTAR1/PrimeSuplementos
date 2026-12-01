# Astro Starter Kit: Basics

```sh
npm create astro@latest -- --template basics
```

> 🧑‍🚀 **Seasoned astronaut?** Delete this file. Have fun!

## 🚀 Project Structure

Inside of your Astro project, you'll see the following folders and files:

```text
/
├── public/
│   └── favicon.svg
├── src
│   ├── assets
│   │   └── astro.svg
# Prime Suplementos

Resumen rápido

Repositorio: https://github.com/BALTAR1/PrimeSuplementos

Descripción

Proyecto web basado en Astro. Estructura principal (resumen):
- `astro.config.mjs`
- `package.json`
- `src/` (componentes, páginas, layouts, estilos)
- `backend/` (rutas)
- `public/`

Flujo de ramas (convención usada aquí)

- `master` — rama principal/producción. Debe contener el código estable desplegable.
- `dev` — rama de desarrollo donde se trabaja activamente. Se hacen merges a `master` cuando las features están listas.

Comandos Git útiles (PowerShell)

- Ver la rama actual:
```powershell
git branch --show-current
```

- Ver estado y upstream:
```powershell
git status --branch
```

- Listar ramas locales y remotas:
```powershell
git branch
git branch -a
```

- Cambiar de rama:
```powershell
git switch dev
# ó (compatibilidad antigua)
# git checkout dev
```

- Crear y cambiar a una rama nueva:
```powershell
git switch -c feature/mi-feature
# ó
# git checkout -b feature/mi-feature
```

- Añadir, commitear y pushear cambios (en la rama actual):
```powershell
git add -A
git commit -m "Mensaje descriptivo"
git push
```

- Subir una rama local a remoto y crear upstream:
```powershell
git push -u origin dev
```

- Mergear `dev` en `master` (opción estándar con merge commit):
```powershell
git switch master
git pull origin master
git merge --no-ff dev -m "Merge branch 'dev' into master"
git push origin master
```

- Fast-forward (si `master` no avanzó):
```powershell
git switch master
git pull origin master
git merge --ff-only dev
git push origin master
```

- Squash merge (combinar commits de `dev` en uno solo):
```powershell
git switch master
git pull origin master
git merge --squash dev
git commit -m "Resumen de cambios desde dev"
git push origin master
```

- Rebase (mantener historial lineal, usar con precaución si otros comparten `dev`):
```powershell
git switch dev
git pull origin dev
git rebase master
# resolver conflictos si los hay
git switch master
git merge dev
git push origin master
```

- Crear PR en GitHub: usa la web o la URL que Git sugiere tras un push (ej: `https://github.com/BALTAR1/PrimeSuplementos/pull/new/dev`) o la CLI `gh` si la tienes.

Notas sobre CRLF (advertencias al añadir archivos en Windows)

- Para evitar las advertencias "LF will be replaced by CRLF":
```powershell
# en Windows (convierte LF a CRLF en working tree)
git config --global core.autocrlf true

# O si prefieres mantener LF y sólo convertir en commits:
# git config --global core.autocrlf input
```

- Recomendación: configura `core.autocrlf` según la política del equipo. Si no hay política, `true` es lo más cómodo en Windows.

.gitignore

- Si no tienes `.gitignore`, crea uno con entradas típicas para Node/Astro:
```
node_modules/
dist/
.env
.DS_Store
.vscode/
```

Buenas prácticas

- Trabaja en ramas feature con nombres claros (`feature/x`, `fix/y`, `chore/z`).
- Haz commits pequeños y descriptivos.
- Usa Pull Requests para revisar cambios y ejecutar CI antes de mergear a `master`.

Notas de la sesión

- Durante esta sesión se creó la rama `dev`, se subieron cambios y se mergeó `dev` en `master`.

---

Si quieres, puedo añadir más secciones (por ejemplo pasos para deploy, comandos npm/astro específicos, o un `.gitignore` predefinido). 

## Cobros con Mercado Pago

**Integración en pausa:** no se generan enlaces ni se procesan pagos con tarjeta. Estas notas se
conservan para retomarla más adelante.

Al retomarla, el checkout usaría Checkout Pro y requeriría confirmar el stock manualmente antes de cobrar:

1. El cliente arma el carrito y solicita el pedido por WhatsApp.
2. Revisás el stock real en el panel de pedidos.
3. Si confirmás disponibilidad, usás **Confirmar stock y generar link** y enviás el enlace por WhatsApp.
4. El webhook verificado de Mercado Pago cambia el pedido a **En preparación** cuando el pago se aprueba.

Configura estas variables **solo en el backend**:

- `MP_ACCESS_TOKEN`: token de prueba (`TEST-...`) para validar primero; luego se reemplaza por el token productivo.
- `MP_WEBHOOK_SECRET`: clave secreta de Webhooks de la aplicación de Mercado Pago.
- `FRONTEND_URL`: origen público del sitio, por ejemplo `https://www.primesuplementos.com.ar`.
- `PUBLIC_API_URL`: origen público del backend, sin `/` al final.

En **Tus integraciones > Webhooks**, configura el evento **Pagos** y la URL
`<PUBLIC_API_URL>/pagos/mercadopago/webhook`. El backend verifica la firma y consulta el pago
directamente a Mercado Pago antes de actualizar el pedido. La vuelta del navegador a la tienda no
se toma como confirmación de pago.

La integración no descuenta inventario automáticamente: la confirmación de stock sigue siendo manual.
Guía oficial: [Checkout Pro](https://www.mercadopago.com.ar/developers/es/docs/checkout-pro/overview)
y [Webhooks](https://www.mercadopago.com.ar/developers/es/docs/your-integrations/notifications/webhooks).

## Ejecutar la API localmente

Si `PUBLIC_API_URL` no está definida, el frontend local usa `http://localhost:5000`.
Inicia el backend en una terminal y el frontend con `npm run dev` en otra. En PowerShell,
desde la raíz del repositorio:

```powershell
Set-Location backend
$env:FLASK_HOST = "127.0.0.1"
..\.venv\Scripts\python.exe main.py
```

Si tu entorno virtual está en otra ubicación, usa allí su ejecutable de Python.

## Publicar el backend en Render

El panel publicado necesita una API pública; `localhost:5000` solo sirve en desarrollo local.
El frontend publicado apunta actualmente a `https://primesuplementos.onrender.com`, que responde.
`render.yaml` define un servicio nuevo llamado `primesuplementos-api`; no hace falta desplegarlo
para corregir un error local de conexión. Úsalo solo si vas a crear o reemplazar el backend y
actualiza `PUBLIC_API_URL` en Vercel con la URL del servicio que decidas usar.

1. En Render, crea un **Blueprint** y conecta este repositorio. Render leerá `render.yaml`.
2. Durante la configuración, ingresa `SUPABASE_URL` y `SUPABASE_KEY`. Render genera `FLASK_SECRET_KEY`.
3. Cuando Render publique el servicio, copia su URL HTTPS, por ejemplo `https://primesuplementos-api.onrender.com`.
4. En las variables del servicio de Render, configura `PUBLIC_API_URL` con esa URL y `FRONTEND_URL` con el origen público de la tienda.
5. En Vercel, configura también `PUBLIC_API_URL` con la URL del backend y vuelve a desplegar el frontend; Astro incorpora ese valor durante el build.
6. Al retomar la integración, configura también `MP_ACCESS_TOKEN` y `MP_WEBHOOK_SECRET` en Render.

El plan de Render declarado es gratuito para las primeras pruebas y puede tener arranques en frío.
