# Sistema de campañas Meta Ads · Mercadeo

Registro de campañas, ventas de vehículos, CPU, tickets y eventos de los concesionarios, con dashboard, calendario de campañas y fotos de las piezas publicitarias. Reemplaza al sheet “Historial de campañas” manteniendo su misma estructura (Campañas, Vehículos, Eventos y Catálogos).

## Cómo funciona

Es una página web estática: no tiene servidor ni base de datos en la nube. Todo se guarda en el navegador de la computadora donde se usa (IndexedDB), y el respaldo es un archivo `.zip` con los datos y las fotos que se guarda en la laptop.

Los datos quedan asociados a la dirección (URL) y al navegador donde se cargaron. Si se cambia de equipo, de navegador o de dirección, hay que importar el último respaldo.

## Publicarlo en GitHub Pages

1. Crea un repositorio y sube todos los archivos de esta carpeta (incluida la carpeta `vendor`).
2. En el repositorio, ve a **Settings → Pages**, elige la rama `main` y la carpeta `/ (root)`, y guarda.
3. En un par de minutos la página queda disponible en `https://<usuario>.github.io/<repositorio>/`.

El código no contiene datos de campañas, así que el repositorio puede ser público. GitHub Pages con repositorios privados requiere un plan pagado de GitHub.

También se puede usar sin publicar: abre `index.html` directamente en Chrome o Edge.

## Respaldo

- **Guardar respaldo en la carpeta** (Chrome o Edge): eliges una carpeta de la laptop una vez y cada respaldo se guarda ahí con fecha y hora en el nombre.
- **Descargar .zip**: el respaldo va a Descargas.
- **Exportar a Excel**: solo datos, con las mismas hojas del sheet original. Sirve para reportes, no para restaurar.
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
    └── 2027/
        └── 01-Enero/
            └── Toyopuerto/
                ├── TP_2027-01_VEN_TP-ENE-VEN-PRADO-AGYA_120238849228270095_CARRUSEL-01_01.jpg
                └── eventos/
                    └── EV_TP_2027-01_EVENTO-INTERNO-CARNAVALES_01.jpg
```

La explicación completa de los nombres está en la sección **Info** del sistema.

## Archivos

| Archivo | Contenido |
| --- | --- |
| `index.html` | Estructura de la página |
| `styles.css` | Estilos (modo claro y oscuro) |
| `app.js` | Toda la lógica: formularios, validaciones, dashboard, calendario, respaldos |
| `vendor/jszip.min.js` | Librería para crear y leer los respaldos .zip (JSZip 3.10.1) |
| `vendor/xlsx.full.min.js` | Librería para exportar a Excel (SheetJS 0.18.5) |
| `vendor/chart.umd.min.js` | Librería de gráficas del dashboard (Chart.js 4.4.1) |

Las librerías están incluidas en el repositorio para que el sistema funcione sin internet.
