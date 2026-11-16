# Landings M-Elevadores

Tres landings para campañas de Google Ads. La interfaz usa HTML y CSS; Google Tag Manager es el único script del lado del navegador.

## Abrir o publicar los archivos

Abre `index.html` directamente en el navegador para elegir una landing, o abre el `index.html` de cualquiera de estas carpetas:

- `accesibilidad-residencial-elevadores/`
- `instalacion-ascensores-montacargas/`
- `mantencion-reparacion-ascensores/`

También se puede subir el `index.html` raíz, las tres carpetas de landings y la carpeta `assets/` a un alojamiento de archivos estáticos, manteniendo esa estructura. Las rutas relativas funcionan tanto en la raíz de un sitio como dentro de un subdirectorio. Las fuentes, algunas imágenes, el video y Google Tag Manager se cargan desde servicios externos y requieren conexión a Internet.

## Publicación estática en Vercel

El repositorio incluye `vercel.json` para seleccionar el preset **Other**, ejecutar `node scripts/build-static.js` y publicar únicamente `dist/`. El build no necesita dependencias; requiere Node.js 20 o superior.

```sh
node scripts/build-static.js
```

La carpeta generada contiene el índice, las tres landings y sus recursos públicos. Se puede subir también a otro alojamiento estático. El build reemplaza `dist/` en cada ejecución; no debe usarse para guardar archivos de trabajo. No publica el servidor, las pruebas, archivos de entorno ni metadatos de Git.

En el proyecto de Vercel, la **Root Directory** debe apuntar a la raíz de este repositorio. La configuración versionada fija el comando de build y el directorio de salida; los ajustes de raíz, conexión Git, dominio y estado del deployment se administran en Vercel y no pueden verificarse únicamente con los archivos del repo. Una publicación desde Git necesita que el commit correspondiente esté en la rama conectada a Vercel.

### Formularios y medición

**Abrir los archivos directamente o publicarlos en un alojamiento exclusivamente estático permite revisar la apariencia y la navegación, pero no habilita por sí solo los formularios.** Estos envían los datos a `/api/cotizacion`, que necesita un servicio HTTP que reciba el formulario y lo conecte con la API de cotizaciones. La confirmación del envío y la conversión de Google Tag Manager también dependen de ese servicio. Antes de usar las páginas para captar contactos, configura un adaptador compatible en esa ruta o una integración equivalente.

## Servidor opcional para desarrollo

El servidor incluido sirve los archivos y actúa como adaptador de formularios. Requiere Node.js 20 o superior; no hay dependencias para instalar.

```sh
node server.js
node --test
```

Abrir `http://localhost:3000`. Las rutas de las landings son:

- `/accesibilidad-residencial-elevadores`
- `/instalacion-ascensores-montacargas`
- `/mantencion-reparacion-ascensores`

El servidor usa por defecto `https://www.melevadores.cl/api/cotizacion`. **Un envío local con datos válidos llega al servicio real**; las pruebas automatizadas usan un servicio simulado.

## Adaptador de formularios para producción

La conexión de formularios está pendiente por acuerdo con el usuario. La configuración estática de Vercel no ejecuta este adaptador. Si se utiliza el adaptador incluido, se necesita un entorno que ejecute Node.js y reciba las solicitudes de `/api/cotizacion` y `/gracias`; un alojamiento exclusivamente estático no puede ejecutar `server.js`. Configurar `PORT`, `PUBLIC_BASE_URL` con el origen público real y `FORM_CONFIRMATION_SECRET`, un secreto aleatorio compartido entre instancias. En desarrollo, cuando no se define el secreto, se genera uno temporal al iniciar el proceso. Ver `.env.example`; las variables deben configurarse en el entorno del proceso, no se cargan automáticamente desde ese archivo.

El subdominio también necesita la configuración DNS y TLS del proveedor elegido. La cuenta de Google Tag Manager debe permitir el nuevo dominio y conservar sus activadores de conversiones. Confirmar con el servicio receptor la clasificación del campo `origen` antes de modificar los valores usados por el sitio actual.
