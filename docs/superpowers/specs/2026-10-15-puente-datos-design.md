# Puente de datos Plusval → Mercado Libre

Fecha: 2026-10-15 · Estado: borrador para revisión

## Objetivo

Hoy la traducción de los datos de Plusval al formulario de Mercado Libre está repartida en listas fijas dentro de `src/browser/publisher.js` (`deriveOptionalSpecs`, `AMENITY_SWITCHES`, `DESCRIPTION_SWITCHES`, los campos de `fillSpecs`). Cada equivalencia nueva exige tocar código y no hay forma de saber qué dato de Plusval quedó sin homologar.

El puente reúne todas las equivalencias en tablas JSON versionadas en el repo, las aplica con una función pura y entrega un reporte de lo que no se pudo homologar.

## Decisiones acordadas

| Tema | Decisión |
|---|---|
| Alcance | Todo el formulario: datos base, características, ubicación, campos numéricos y reglas entre campos |
| Dónde vive | Archivos JSON en el repo (`src/bridge/maps/`), sin base de datos ni pantalla de administración |
| Dato sin equivalente o contradictorio | Se deja vacío, se publica igual y se avisa en el reporte |
| Ficha vs descripción | Manda la ficha para los números (baños, áreas, habitaciones, precio). La descripción solo aporta sí/no (vestidor, comedor, lavadero…) |
| Proyecto con varios tipos (A/B/C) | Un solo anuncio con los datos de la ficha; se avisa en el reporte |

## Estructura

```
src/bridge/
  index.js            homologate(property) → { specs, switches, location, report }
  transforms.js       transformaciones con nombre: floor, fallback, halfBath, units
  maps/
    base.json         tipo de propiedad, operación, moneda
    subtypes.json     Loft, Dúplex, Tríplex, Monoambiente, Penthouse
    fields.json       campo de la ficha → campo de Mercado Libre + transformación
    switches.json     amenidad o frase → interruptor, grupo y fuente
    location.json     sector de Plusval → barrio de Mercado Libre
  snapshots/
    ml-form.json      captura de ids y etiquetas del formulario de Mercado Libre
```

`homologate` es una función pura: recibe lo que devuelve `scrapeProperty` y no abre Chrome ni lee archivos fuera de `maps/`.

### Formato de una regla

```json
{ "match": "balcon", "source": "amenities", "target": "HAS_BALCONY", "group": "Ambientes" }
```

- `match` se compara contra el texto normalizado (sin tildes, en minúsculas, solo `a-z0-9` y espacios), igual que `normalizeText` hoy. Se escribe como expresión regular en texto.
- `source` es `amenities` (lista de la ficha) o `description` (texto libre).
- `target` es el id del campo en el formulario de Mercado Libre y debe existir en `snapshots/ml-form.json`.
- Una regla puede llevar `unless` (expresión que la anula, por ejemplo "pre-instalación" para aire acondicionado).

### Reglas numéricas (`fields.json`)

```json
{ "from": "bathrooms", "to": "FULL_BATHROOMS", "transform": "floor" }
{ "from": "bathrooms", "to": "HAS_HALF_BATH", "transform": "halfBath" }
{ "from": "totalArea", "to": "TOTAL_AREA", "transform": "fallback", "fallbackFrom": "coveredArea" }
```

Las transformaciones viven en `transforms.js` y se prueban una por una. El JSON solo las nombra.

## Reporte

```js
report: {
  unmapped:  [{ field: 'amenities', value: 'Madera Preciosa', note: 'queda solo en la descripción' }],
  conflicts: [{ field: 'bathrooms', used: 2.5, found: 'la descripción menciona más baños', rule: 'manda la ficha' }],
  multiType: { detected: true, types: ['A 150.20 m²', 'B 142.4 m²', 'C 136.4 m²'], used: 'datos de la ficha' }
}
```

- `unmapped`: cada amenidad de la ficha que ninguna regla reconoció.
- `conflicts`: el número de la ficha frente a otro número que aparece en la descripción, cuando difieren.
- `multiType`: la descripción lista dos o más tipos con áreas distintas.

El reporte es informativo y nunca bloquea la publicación.

## Integración

- `scrapeProperty` no cambia.
- `POST /api/preview` devuelve `{ property, homologation: report }`.
- `public/index.html` muestra un bloque "Homologación" bajo la ficha, con tres listas: sin equivalente, diferencias y proyecto con varios tipos. Si las tres están vacías no se muestra.
- `publishProperty` llama a `homologate` una vez y llena el formulario con lo que devuelve. El resultado de la publicación y de la corrida en seco incluye el reporte.
- `deriveOptionalSpecs` y `deriveAmenitySwitches` se conservan con el mismo nombre y la misma salida, pero leen del puente. Las pruebas actuales de `tests/specs.test.js` siguen siendo válidas sin cambios.

## Migración

1. Crear `src/bridge/` y pasar a JSON las reglas actuales: unas 30 amenidades, las 4 de la descripción, el .5 de los baños, subtipo de apartamento, piso, antigüedad y seguridad 24 horas.
2. Dejar `deriveOptionalSpecs` y `deriveAmenitySwitches` como envoltorios del puente.
3. Agregar las reglas nuevas: ubicación, campos numéricos y reporte.
4. Corrida en seco con la propiedad de prueba (`…don-honorio-46295`) y comparar contra el estado actual: los 7 interruptores marcados y los mismos valores en Superficie, Dormitorios, Baños, Parqueo, Precio y contacto.

## Pruebas

- Una prueba por regla de `switches.json` y por transformación.
- Prueba de esquema: cada `target` de las tablas existe en `snapshots/ml-form.json`. Si Mercado Libre cambia el formulario, se vuelve a capturar el snapshot y la prueba señala qué regla apunta a un campo que ya no existe.
- Prueba del reporte con la propiedad 46295 (HTML guardado como fixture): `unmapped` contiene "Madera Preciosa", `multiType` detecta A/B/C y `conflicts` marca los baños.
- Las 14 pruebas actuales de `tests/specs.test.js` deben seguir pasando.

## Reglas de homologación acordadas

Respuestas del dueño del proyecto a las equivalencias dudosas. Cada fila pasa a ser una regla de `maps/*.json` con su prueba.

| Campo de Mercado Libre | Regla |
|---|---|
| Apto crédito | Siempre vacío. No se deduce del texto |
| Antigüedad | 0 años si es proyecto, "en construcción", "entrega" o "a estrenar". Si no dice nada, vacío |
| Con lavadero | "área de lavado", "lavadero", "cuarto de lavado" (de la unidad) |
| Lavandería (espacio común) | "lavandería" a secas |
| Seguridad | Solo Tipo de seguridad = "24 horas" cuando el texto lo dice. No se marca "En barrio cerrado" ni "Seguridad" genérica |
| Dormitorio en suite | Si dice habitación o master con baño propio, o "habitaciones con baño" |
| Heladera | "nevera", "refrigerador", "heladera" |
| Grupo electrógeno | "planta eléctrica", "generador", "inversor", "grupo electrógeno" |
| Con energía solar | "paneles solares", "energía solar" |
| Caldera | "calentador", "boiler", "agua caliente" |
| Terraza | "terraza", "rooftop", "azotea", "terraza en el techo". No se usa Roof garden |
| Patio / Jardín | "patio" / "jardín" |
| Elementos del proyecto (lobby, canchas, piscina, gimnasio, ascensor, salón de fiestas) | Se marcan igual que los de la unidad, tomados de la lista de amenidades o de la descripción |
| Disposición (Frente, Contrafrente, Interno, Lateral) | Solo si el texto dice esas palabras. Si no, vacío |
| Orientación (Norte, Sur, Este, Oeste) | Solo si dice "orientación" o "mira al" + punto cardinal. Una dirección que menciona "sur" no cuenta |
| Tipo de departamento | Penthouse → Penthhouse, Loft, Monoambiente, Dúplex, Tríplex (como hoy), más "semi piso/semipiso" → Semi piso, "PH" → Ph y "piso" como tipo → Piso. Lo demás es Departamento |
| Estudio | "estudio" en el título → tipo Monoambiente. En la lista de ambientes de la unidad ("estudio", "oficina", "despacho") → interruptor Estudio |
| Gastos comunes | Solo si el texto da un monto de mantenimiento ("mantenimiento US$80"), en la moneda del precio. Sin cifra, vacío |
| Bauleras | Solo si trae número ("2 depósitos" → 2). "Depósito" sin número queda vacío |
| Niveles | Dúplex = 2, Tríplex = 3, o "N niveles/plantas" en el texto |
| Aparcamiento para visitas | "parqueo de visitas", "parqueos para visitantes" |
| Rampa para silla de ruedas | "rampa", "acceso para discapacitados" |
| Acceso a internet / Línea telefónica | "internet", "fibra" / "línea telefónica" |
| Agua potable / Con conexión para lavarropas | "agua potable" / "conexión para lavadora". Cisterna ya estaba |

Opciones de las listas desplegables del formulario (para el snapshot): Disposición = Contrafrente, Frente, Interno, Lateral; Orientación = Sur, Oeste, Norte, Este; Tipo de departamento = Semi piso, Tríplex, Loft, Penthhouse, Departamento, Dúplex, Monoambiente, Ph, Piso; Tipo de seguridad = 24 horas, Diurno, Nocturno, Virtual.

## Fuera de alcance

- Administración desde la app o base de datos.
- Un anuncio por tipo de apartamento.
- Bloquear la publicación por conflictos.
- Corregir los datos en Plusval.

## Puntos abiertos

- `location.json`: hoy la ubicación se escribe como texto de dirección ("Don Honorio, Santo Domingo") y Mercado Libre la resuelve. Falta confirmar con un caso real si hace falta una tabla sector → barrio o si el texto basta. Se decide al implementar, con la primera propiedad que falle.
- El snapshot del formulario se genera a mano con el script de lectura; automatizarlo queda para después.
