# 🚀 ML Publisher - Guía de Características

## ¿Qué es esto?

**ML Publisher** es una herramienta que automatiza la publicación de propiedades en Mercado Libre desde Plusval.com.do. Puedes publicar una propiedad o un lote completo de hasta 50 propiedades automáticamente.

---

## 🎯 Características Clave

### 1. Publicación Automática
```
URL Plusval → Scraping → Validación → Formulario Mercado Libre → ✓ Publicada
```

### 2. Manejo Inteligente de Errores
Cuando algo falla:
- ⏸ **Se pausa automáticamente**
- 📢 **Muestra notificación elegante** con el error y opciones
- 👤 **Tú arreglas el dato** en Chrome
- 🔄 **Sistema reintenta automáticamente**
- ✅ **Continúa con la siguiente** si es exitoso

### 3. Resumen Final
Al terminar, ves:
```
✅ 5 publicadas
❌ 2 con error

Propiedades NO publicadas:
• Propiedad 19410: La propiedad no existe
• Búsqueda de inmuebles: Ubicación no confirmada
```

---

## 📝 Cómo Usar

### Opción 1: Una Propiedad

1. Abre la app → Pestaña **"Una propiedad"**
2. Pega el link de la propiedad de Plusval
3. Click **"Ver ficha"** (verifica que los datos se scrapearon bien)
4. Click **"Publicar"**
5. ¡Listo! Espera a que termine

### Opción 2: Lote de Propiedades

1. Abre la app → Pestaña **"Varias propiedades"**
2. Pega una URL de **búsqueda** de Plusval:
   ```
   https://plusval.com.do/apartamentos/venta
   https://plusval.com.do/casas/venta/santo-domingo
   ```
3. Ajusta la cantidad (máx 50)
4. Click **"Publicar X propiedades"**
5. **Maneja los errores** cuando aparezcan (abajo)
6. Al terminar, revisa el **resumen de errores**

---

## ⚠️ Cuando Ocurre un Error

### La app se pausa y muestra:

```
⚠️ La aplicación se detuvo
─────────────────────────────
Propiedad 46779:
Mercado Libre no sugirió ninguna 
dirección para "null, null". 
Escríbela en Chrome.

Opciones de Mercado Libre:
• Santo Domingo Este
• Santo Domingo Oeste
• Santo Domingo

[Input field: Confirma: ya escribiste...]

✓ Continuar
```

### Qué debes hacer:

1. **Lee el error** - Te dice exactamente qué falta
2. **Ve a Chrome** - Abre la otra ventana donde está Mercado Libre
3. **Arregla el dato** - Escribe lo que falta (ubicación, categoría, etc.)
4. **Vuelve a la app** - Confirma en el input si quieres
5. **Click "✓ Continuar"** - El sistema reintentará **automáticamente**

---

## ✨ Después del Error

Después de que haces click "Continuar":

- El estado cambia a **"Reintentando…"**
- El sistema intenta **la misma propiedad de nuevo**
- Si funciona → **"✓ Publicada"** ✅
- Si falla de nuevo → **"❌ Error (reintento falló)"** ❌
- **Continúa con la siguiente** propiedad

---

## 📊 Estados de Progreso

Mientras se publica, ves:
- **En espera** → Todavía no llegó su turno
- **Leyendo ficha…** → Scrapeando datos
- **Abriendo formulario…** → Completando campos
- **Características…** → Llenando detalles
- **Reintentando…** → Después de un error
- **✓ Publicada** → ¡Éxito! (clickeable al link)
- **❌ Error** → Algo falló
- **❌ Error (reintento falló)** → El reintento también falló
- **⏹ No se publicó** → Se pausó el lote

---

## 🎯 Errores Comunes

### "Ubicación no confirmada"
- **Significa**: Mercado Libre no reconoce la ubicación
- **Solución**: Escribir una ubicación válida desde las opciones

### "Categoría incompleta"
- **Significa**: Falta seleccionar una categoría
- **Solución**: Seleccionar en el dropdown

### "Foto requerida"
- **Significa**: Falta al menos 1 foto
- **Solución**: Agregar fotos

### "Precio incorrecto"
- **Significa**: Precio negativo o 0
- **Solución**: Poner un precio válido

### "Propiedad no existe"
- **Significa**: No se encontró el link en Plusval
- **Solución**: Verificar que el link sea correcto

---

## ✅ Checklist Antes de Publicar

- [ ] Link correcto de Plusval
- [ ] Fotos cargadas
- [ ] Precio ingresado
- [ ] Descripción completa
- [ ] Ubicación válida
- [ ] Datos sin caracteres especiales raros
- [ ] Chrome abierto con Mercado Libre

---

## 💡 Tips

1. **Usa búsquedas** para publicar lotes - Es más rápido que links individuales
2. **Ten Chrome abierto** - Necesita la sesión de Mercado Libre
3. **No cierres esta pestaña** - Se pausará si la cierras
4. **Ten paciencia** - Cada propiedad tarda ~1-2 min
5. **Revisa el resumen** - Te muestra exactamente qué falló

---

## 🔒 Seguridad

- ✅ Tu contraseña se hashea con Scrypt
- ✅ Las sesiones tienen tokens seguros
- ✅ La app valida todo en el servidor
- ✅ Los datos se registran localmente

---

## ❓ Preguntas Frecuentes

**P: ¿Puedo publicar más de 50 propiedades?**
R: No, el máximo es 50. Haz varios lotes si necesitas más.

**P: ¿Qué pasa si cierro la pestaña?**
R: Se detiene el lote. Puedes empezar de nuevo.

**P: ¿Se puede cancelar mientras está en progreso?**
R: Sí, click en "Detener" y se pausará el lote actual.

**P: ¿Dónde están mis propiedades publicadas?**
R: En tu cuenta de Mercado Libre → Mis ventas

**P: ¿Puedo ver un historial?**
R: Aún no, pero puedes ver el resumen al final de cada lote.

---

**¿Preguntas?** Contacta al administrador.

---

**Última actualización**: 2026-10-06
