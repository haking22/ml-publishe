# ML Publisher

Pega un link de Plusval (público `plusval.com.do/propiedad/...` o del CRM `crmv3.plusval.com.do/propiedades/...`) y obtén los datos de la propiedad: título, precio, tipo, operación, características, descripción, fotos y coordenadas.

## Arrancar

```bash
npm install
npm run dev
```

Abre http://localhost:3000.

## Sesión de Mercado Libre

El botón **Abrir Chrome** abre tu Google Chrome con un perfil propio del proyecto (`ml-chrome-profile/`). Entra a Mercado Libre a mano; la sesión queda guardada en ese perfil para que los scripts trabajen en esa ventana. Chrome se abre sin extensiones para ahorrar memoria (siguen instaladas en el perfil, solo no se cargan); si necesitas alguna, arranca la app con `CHROME_ENABLE_EXTENSIONS=1`.
