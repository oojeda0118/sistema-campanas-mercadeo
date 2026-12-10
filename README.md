# Sistema de campañas Meta Ads · Mercadeo

Registro de campañas, ventas, CPU, BPU, tickets y eventos de los concesionarios, con dashboard configurable, calendario de campañas, fotos de las piezas publicitarias y reportes de evaluación de métricas en slides. Reemplaza al sheet “Historial de campañas” manteniendo su estructura (Campañas, Ventas, Eventos y Catálogos).

## Secciones

- **Filtros de fechas:** el dashboard, Campañas y Eventos se filtran con un selector de rango estilo Ads Manager (Este mes, El mes pasado, Este trimestre, Este año, Personalizado…). Se filtra por la fecha de lanzamiento de la campaña o de inicio del evento.
- **Dashboard:** indicadores, metas anuales de vehículos, calendario de campañas y gráficas. Los widgets se arrastran, cambian de ancho (2 o 3 columnas), se colapsan o se ocultan.
- **Campañas:** formulario con validaciones, ventas de la campaña, imagen principal y formatos del anuncio (con el mejor formato marcado automáticamente).
- **Eventos:** eventos con fotos, promoción y campañas vinculadas.
- **Evaluación:** reporte mensual, de varios meses o anual en slides (con un modo **Resumen anual** que muestra solo los totales, sin el desglose de cada campaña), con recomendaciones, sugerencias automáticas, pantalla completa e impresión a PDF.
- **Recursos:** tarjetas con título, subtítulo y enlace a los documentos de uso frecuente. Arriba van las que no cambian (“Siempre a mano”) y abajo las de cada año, con opción de copiar la estructura de un año a otro. Se agrupan libremente y se ordenan arrastrándolas.
- **Respaldo:** copia de seguridad en `.zip` (datos y fotos), exportación a Excel e importación.
- **ROAS:** ventas por Ads ÷ inversión. Aparece en el detalle de cada campaña, en la lista de campañas, en los indicadores del dashboard y en la Evaluación. El monto de los vehículos nuevos vendidos por Ads se completa con la lista de precios de Catálogos (por año y concesionario) y se puede cambiar a mano.
- **Catálogos** e **Info:** listas de opciones (incluidos los responsables de enviar la información, con detección y fusión de duplicados) y explicación de nomenclaturas.

## Cómo funciona

Es una página web estática: no tiene servidor ni base de datos en la nube. Todo se guarda en el navegador de la computadora donde se usa (IndexedDB), y el respaldo es un archivo `.zip` con los datos y las fotos que se guarda en la laptop.

Los datos quedan asociados a la dirección (URL) y al navegador donde se cargaron. Si se cambia de equipo, de navegador o de dirección, hay que importar el último respaldo.

## Opción 1: usarlo sin instalar nada

1. Descomprime `sistema-campanas.zip` en una carpeta fija de la laptop (por ejemplo `Documentos/Sistema campañas`).
2. Abre `index.html` con doble clic, en **Chrome** o **Edge**.
3. Guarda esa página en favoritos y ábrela siempre desde el mismo archivo y el mismo navegador.

No mover ni renombrar la carpeta después de empezar a cargar datos: para el navegador sería otra dirección y no vería los datos (se recuperan importando el último respaldo).

## Opción 2: publicarlo en GitHub Pages

1. Crea un repositorio y sube todos los archivos de esta carpeta, incluida la carpeta `vendor` con sus tres archivos.
2. En el repositorio, ve a **Settings → Pages**, elige **Deploy from a branch**, la rama `main` y la carpeta `/ (root)`, y guarda.
3. En uno o dos minutos la página queda disponible en `https://<usuario>.github.io/<repositorio>/`.

El código no contiene datos de campañas, así que el repositorio puede ser público. GitHub Pages con repositorios privados requiere un plan pagado de GitHub.

Para actualizar, reemplaza los archivos modificados en el repositorio, espera el check verde en **Actions** y recarga la página con **Ctrl + F5**.

## Respaldo

- **Guardar respaldo en la carpeta** (Chrome o Edge): eliges una carpeta de la laptop una vez y cada respaldo se guarda ahí con fecha y hora en el nombre.
- **Descargar .zip**: el respaldo va a Descargas.
- **Exportar a Excel**: solo datos (Campañas, Ventas, Formatos, Eventos, Metas y Catálogos). Sirve para reportes, no para restaurar.
- **Importar → Fusionar**: agrega lo que falte y actualiza registros solo si la versión importada es más reciente.
- **Importar → Reemplazar todo**: deja exactamente lo que trae el respaldo.

La barra lateral avisa cuántos cambios hay sin respaldar y cuándo fue el último respaldo.

Importante: borrar los datos de navegación del sitio borra la información. Antes de limpiar el navegador, guarda un respaldo.

## Estructura del respaldo

```
respaldo_campanas_2027-01-31_1830.zip
├── datos.json
├── LEEME.txt
└── fotos/
    ├── 2027/
    │   └── 01-Enero/
    │       └── Toyopuerto/
    │           ├── TP_2027-01_VEN_TP-ENE-VEN-PRADO-AGYA_120238849228270095_PRINCIPAL.jpg
    │           ├── TP_2027-01_VEN_TP-ENE-VEN-PRADO-AGYA_120238849228270095_CARRUSEL-02_01.jpg
    │           └── eventos/
    │               └── EV_TP_2027-01_EVENTO-INTERNO-CARNAVALES_01.jpg
    └── reportes/
        └── 2027-07_2027-08/
            └── Datoca/
                └── FEED_DA_2027-07_2027-08_01.jpg
```

La explicación completa de los nombres está en la sección **Info** del sistema.

## Archivos

| Archivo | Contenido |
| --- | --- |
| `index.html` | Estructura de la página |
| `styles.css` | Estilos (modo claro y oscuro, slides e impresión) |
| `app.js` | Toda la lógica: formularios, validaciones, dashboard, calendario, evaluación, respaldos |
| `vendor/jszip.min.js` | Librería para crear y leer los respaldos .zip (JSZip 3.10.1) |
| `vendor/xlsx.full.min.js` | Librería para exportar a Excel (SheetJS 0.18.5) |
| `vendor/chart.umd.min.js` | Librería de gráficas del dashboard (Chart.js 4.4.1) |

Las librerías están incluidas para que el sistema funcione sin internet. Solo la tipografía se descarga de Google Fonts; sin conexión se usa la letra del sistema.
