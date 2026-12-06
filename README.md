# Glove Lab · Gift Cards (sobres)

- **Panel de trabajo** (`/`): login, galería, subir sobres (frente + reverso), abrir un sobre, copiar link, compartir (texto + enlace) y WhatsApp.
- **Enlace del cliente** (`/c/<token>`): solo ve su sobre, lo abre y descarga sus dos imágenes. Sin login, sin subir nada.
- **Backend**: Node + Express. **Datos e imágenes**: Supabase (Postgres + Storage privado). **Hosting**: Render.

## Estructura
```
server.js              API + páginas (la llave de Supabase vive solo aquí)
public/index.html      panel de trabajo
public/cliente.html    página que recibe el cliente
public/js/sobre.js     visor del sobre y la carta (compartido por ambas páginas)
public/css/sobre.css   estilos del visor
public/img/sobre.webp  diseño del sobre
supabase/schema.sql    tabla + bucket privado
render.yaml            configuración opcional para Render (Blueprint)
```

## 1) Supabase
1. Crea un proyecto en https://supabase.com.
2. **SQL Editor** → pega `supabase/schema.sql` → *Run*. Crea la tabla `designs` y el bucket privado `cards`.
3. **Project Settings → API**: copia la *Project URL* y la llave **service_role** (en el panel nuevo: *secret key*).
   Esa llave da acceso total: va solo en variables de entorno del servidor, nunca en el código ni en Git.

## 2) Local (opcional)
```
npm install
cp .env.example .env     # llena los 4 valores
npm run dev              # http://localhost:3000
```

## 3) Git
```
git init && git add . && git commit -m "Gift cards"
git branch -M main
git remote add origin <URL-de-tu-repo> && git push -u origin main
```

## 4) Render
*New → Web Service* → conecta el repo.
- Build Command: `npm install` · Start Command: `npm start` · Runtime: Node
- Environment: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_PASSWORD`, `SESSION_SECRET` (cadena larga aleatoria: `openssl rand -hex 32`)
- (Alternativa: *New → Blueprint* usa `render.yaml`; Render te pedirá los valores marcados como secretos.)
- Health check: `/healthz`

Tu panel queda en `https://TU-APP.onrender.com/` y los enlaces de clientes en `https://TU-APP.onrender.com/c/<token>`.

## Seguridad
- El enlace del cliente es un token aleatorio de 192 bits: quien tenga el link puede ver ese sobre y nadie más.
- Las imágenes están en un bucket privado y se sirven a través del servidor; la tabla tiene RLS activado sin políticas.
- El panel usa contraseña (`ADMIN_PASSWORD`) y cookie firmada de 7 días, con límite de intentos.
- Eliminar un sobre borra la fila y sus imágenes, y el enlace deja de funcionar.
