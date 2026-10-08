# ⚡ INICIO RÁPIDO - 5 MINUTOS

**Estás en el lugar correcto si quieres empezar ahora mismo.**

---

## 1️⃣ VERIFICA NODE.JS

```bash
node --version    # Debe ser 22.13 o superior
npm --version
```

Si no tienes Node.js: https://nodejs.org/

---

## 2️⃣ EJECUTA LA INSTALACIÓN

```bash
bash scripts/install.sh
```

El script hará automáticamente:
- Instalar dependencias
- Crear archivo `.env` 
- Generar variables de seguridad
- Verificar que funciona

---

## 3️⃣ CREA UN USUARIO

```bash
node scripts/set-password.js tu_nombre
```

Ej:
```bash
node scripts/set-password.js luis22
# Pide contraseña
# Listo ✓
```

---

## 4️⃣ INICIA EL SERVIDOR

```bash
npm run dev
```

Verás:
```
Server running on port 3000
```

---

## 5️⃣ ABRE EN NAVEGADOR

```
http://localhost:3000
```

✅ **¡Estás dentro!**

- Usuario: el que creaste
- Contraseña: la que configuraste
- Ya puedes pegar links de Plusval

---

## 🔗 CONECTAR MERCADO LIBRE (opcional)

Para **publicar realmente** en Mercado Libre:

1. Ve a https://developers.mercadolibre.com.do/
2. Crea app, copia `Client ID` y `Client Secret`
3. Abre `.env` y pega:
   ```
   ML_CLIENT_ID=tu_id
   ML_CLIENT_SECRET=tu_secret
   ```
4. Reinicia: `npm run dev`
5. Haz clic en "🔗 Conectar Mercado Libre"

Ver detalles: `OAUTH_SETUP.md`

---

## ❓ PROBLEMAS?

| Problema | Solución |
|----------|----------|
| "Puerto 3000 en uso" | `PORT=3001 npm run dev` |
| "No puedo iniciar sesión" | `node scripts/set-password.js usuario` |
| "Rojo Node.js 22.13" | Actualiza Node.js: https://nodejs.org/ |
| Otros | Lee `INSTALACION.md` |

---

## 📚 DOCUMENTACIÓN COMPLETA

- **INSTALACION.md** - Guía detallada
- **README.md** - Qué es la app
- **OAUTH_SETUP.md** - Mercado Libre en detalle
- **VALIDACION_TRANSFERENCIA.md** - Mover a otra Mac

---

**¿Necesitas más ayuda?** Abre `INSTALACION.md` para la guía completa.
