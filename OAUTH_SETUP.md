# 🔐 Configuración de OAuth con Mercado Libre

Guía para conectar ML Publisher directamente con la API de Mercado Libre usando OAuth 2.0.

## 🚀 Paso 1: Registrarse como Desarrollador

1. Ve a: https://developers.mercadolibre.com.do/
2. Haz clic en **"Registrarse"** o inicia sesión con tu cuenta de Mercado Libre
3. Completa el formulario de desarrollador

## 📱 Paso 2: Crear una Aplicación

1. En el dashboard, ve a **My Applications**
2. Click en **Create Application**
3. Rellena los campos:
   - **Name**: `ML Publisher`
   - **Description**: `Publica propiedades automáticamente desde Plusval`
   - **Website** (opcional): Tu sitio web
   - **Redirect URI**: `http://localhost:3000/api/auth/callback`
4. Click en **Create Application**

## 🔑 Paso 3: Obtener Credenciales

Después de crear la aplicación, verás:

```
Client ID: XXXXXXXXXXXXXXXXXXX
Client Secret: XXXXXXXXXXXXXXXXXXXXXXXXXXXXX
```

## ⚙️ Paso 4: Configurar Variables de Entorno

Edita tu archivo `.env` (o `.env.local`):

```bash
# Mercado Libre OAuth
ML_CLIENT_ID=tu_client_id_aqui
ML_CLIENT_SECRET=tu_client_secret_aqui
ML_REDIRECT_URI=http://localhost:3000/api/auth/callback

# Session Secret (para seguridad de tokens)
# Genera uno con: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
SESSION_SECRET=tu_secret_muy_largo_de_minimo_32_caracteres
```

## 🧪 Paso 5: Usar en Desarrollo

Para desarrollo local, las credenciales deben apuntar a `http://localhost:3000/api/auth/callback`

Para producción, actualiza:
```bash
ML_REDIRECT_URI=https://tu-dominio.com/api/auth/callback
```

## 🎯 Flujo de Autenticación

1. Usuario hace click en "🔗 Conectar Mercado Libre"
2. Se abre ventana popup con OAuth de Mercado Libre
3. Usuario autoriza la aplicación
4. Redirecciona a `/api/auth/callback?code=...`
5. Backend intercambia code por access_token
6. Token se guarda en el servidor (en `data/users.json`)
7. Frontend muestra "✅ Conectado a Mercado Libre"

## 📤 Publicar con API

Una vez autenticado, puedes publicar directamente usando:

```javascript
// POST /api/ml/publish
{
  "title": "Casa 3 hab, 2 baños",
  "price": 250000,
  "description": "Descripción de la propiedad...",
  "bedrooms": 3,
  "bathrooms": 2,
  "parking": 1,
  "coveredArea": 180,
  "images": [
    "https://example.com/foto1.jpg",
    "https://example.com/foto2.jpg"
  ],
  "location": {
    "address": "Calle Principal 123",
    "city": "Santo Domingo",
    "province": "Santo Domingo"
  }
}
```

## 🐛 Troubleshooting

### "ML_CLIENT_ID no configurado"

```bash
# Verifica que tu .env tenga:
echo $ML_CLIENT_ID
```

### "Redirect URI mismatch"

El `ML_REDIRECT_URI` en tu `.env` debe coincidir exactamente con el configurado en tu aplicación de Mercado Libre.

### "Token inválido"

- Verifica que el token no haya expirado (tokens de ML tienen validez)
- Desconecta y vuelve a conectar si el error persiste

---

## 📚 Referencias

- **API Docs**: https://developers.mercadolibre.com.do/es_ar/api-docs-es
- **OAuth 2.0**: https://developers.mercadolibre.com.do/es_ar/oauth
- **Items API**: https://developers.mercadolibre.com.do/es_ar/reference/item-api

---

## 🔒 Seguridad

- **SESSION_SECRET**: Usa una cadena aleatoria de +32 caracteres
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```
- **CLIENT_SECRET**: Nunca compartás tu client secret
- **Tokens**: Se guardan localmente en `data/users.json` - protege este archivo
- **HTTPS**: En producción, SIEMPRE usa HTTPS

---

**Versión**: 1.0.0  
**Última actualización**: Octubre 2024
