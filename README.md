# Linaje

Visor genealógico de lectura para web y Tauri 2. Abre un GEDCOM local, explora el ejemplo ficticio o sincroniza el árbol familiar desde GitHub.

## Ejecutar

Usa Node.js 22.12 o posterior y las herramientas de Rust. La compilación se verificó con Node.js 26.5 y Rust 1.100.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.126 --locked
npm ci
npm run dev
```

Vite sirve el visor en `http://127.0.0.1:1420`. Abre un archivo con **Abrir GEDCOM** o arrástralo a la ventana. La búsqueda acepta nombres sin tildes e identificadores GEDCOM. Al abrir un GEDCOM, la vista **Familiares** muestra los ascendientes, descendientes y parejas registradas de la persona inicial con **Todos** los niveles. El primer clic en una persona abre su ficha, que incluye una **línea temporal** cronológica con eventos personales, matrimonios, divorcios y nacimientos de hijos indicando la edad en cada hito. Si vuelves a pulsarla, el árbol se reorganiza y se centra en ella, igual que al usar **Centrar aquí**. El historial atrás/adelante (**Alt + ← / →**) recorre tanto la selección como la persona central, y la URL sincroniza un **enlace profundo** (`#person=...`) para recargar o compartir la vista actual con el botón de copiar enlace de la ficha. En **Análisis**, la pestaña **Índice** ofrece un listado completo, filtrable y ordenable de todos los apellidos y localidades del árbol. Los controles de rama y el selector de niveles permiten acotar la vista. Todas las vistas incluyen las parejas registradas de las personas visibles, incluso al contraer una rama de descendencia.

Para recorrer el árbol, arrastra el lienzo. Usa la **rueda** para acercar o alejar el árbol en torno al puntero y **Mayús + rueda** para desplazarte en horizontal. También puedes hacer zoom con **Ctrl + rueda**, **⌘ + rueda** o un pellizco en el trackpad. En pantalla táctil, arrastra con un dedo, haz **doble toque** en un hueco para acercar o encuadrar, mantén tras el doble toque y arrastra arriba/abajo para hacer zoom con un dedo, o usa dos dedos para pellizcar. Un toque detiene el desplazamiento por inercia.

Con el lienzo enfocado, las **flechas** desplazan la vista y **Mayús + flecha** avanza tres cuartos de pantalla. Usa **+** y **−** para cambiar el zoom, **0** para encuadrar todo el árbol y **C** para volver a la persona central.

```sh
npm run check
npm test
npm run build
npm run tauri -- build --bundles app   # paquete .app en macOS
npm run android:apk -- --note "cambio" # compila, versiona, firma y limpia APKs antiguas
npm run android:versions               # historial de versiones Android
```

Sirve `dist/` desde un servidor estático que entregue `.wasm` con el tipo `application/wasm`. El workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml) compila y publica automáticamente la versión web en GitHub Pages (`https://carlosvidalivars.github.io/gedcom-viewer/`) en cada `push` a `main`. Para Windows y Linux usa `npm run tauri -- build` en el sistema de destino. Para móvil, instala el SDK correspondiente, ejecuta `npm run tauri -- android init` o `npm run tauri -- ios init` una vez y usa después `android dev`, `android build`, `ios dev` o `ios build`. El entorno de este proyecto permitió compilar macOS ARM64. Windows, Linux, Android e iOS quedan pendientes de validación en sus propios entornos. [Requisitos por plataforma de Tauri](https://v2.tauri.app/start/prerequisites/)

## Mapa de antepasados

El selector de mapas incluye tres vistas sin clave de API. Al cambiar de vista se conservan el encuadre, los filtros y la selección.

- **Vintage** muestra la cartografía actual de [OpenFreeMap](https://openfreemap.org/) con un estilo propio de papel e impresión en tinta. Es la vista inicial.
- **Histórico** usa [Woodblock de OpenHistoricalMap](https://wiki.openstreetmap.org/wiki/OpenHistoricalMap/Reuse) y sigue el año de la línea temporal. Cuando está cerrada, toma el punto medio entre las fechas de los eventos filtrados o 1850 si no hay fechas. La cobertura depende del lugar y la época.
- **Archivo** superpone las primeras ediciones del [Mapa Topográfico Nacional de España](https://www.ign.es/web/ign/portal/ide-area-nodo-ide-ign) (MTN50, 1875–1968) a partir del nivel de zoom 9. La fecha depende de cada hoja. Vintage sigue visible fuera de la cobertura.

Los números indican personas distintas por grupo. Pulsa un grupo para acercarte o consultar sus lugares al llegar al zoom máximo. Si falla el fondo vectorial o el dispositivo carece de WebGL 2, se intenta cargar OpenTopoMap. Sin conexión se usa el mapa local de Natural Earth.

## Datos de GitHub

Linaje puede sincronizar un archivo GEDCOM y sus adjuntos directamente desde cualquier repositorio de GitHub (público o privado). Ejemplo de configuración en el diálogo **GitHub**:

| Ajuste | Ejemplo |
| --- | --- |
| Propietario | `usuario` |
| Repositorio | `mi-arbol` |
| Rama | `main` |
| Ruta del GEDCOM | `familia.ged` |
| Ruta base de adjuntos | Vacía. Se usa la carpeta del GEDCOM, por defecto la raíz. |
| Autenticación | PAT de GitHub (o acceso anónimo en repositorios públicos) |
| Sincronización | Manual. La copia local se activa por separado. |

El visor admite GEDCOM 5.5.1 en UTF-8 y UTF-16. Las fotografías y documentos (JPG, PNG, WebP, GIF, AVIF y PDF) se enlazan mediante `FILE` con rutas relativas. Si una fuente no tiene adjuntos resolubles, el visor también reconoce las rutas relativas indicadas en sus notas «Documento local» y «Documentos locales». Solo se muestran los adjuntos referenciados en el GEDCOM.

Abre **GitHub**, introduce un PAT de permisos granulares con acceso al repositorio y permiso **Contents: Read** y elige **Sincronizar**. Para repositorios públicos puedes usar acceso anónimo. El GEDCOM y los adjuntos se leen desde el mismo commit. Al sincronizar de nuevo se reutiliza la copia de ese commit si sigue disponible. En modo **Al abrir el visor**, el repositorio privado usa el token guardado si está disponible. Marca **Recordar el token al sincronizar** para guardarlo por repositorio. En la versión web se guarda en el almacenamiento local del navegador para ese sitio. En macOS se guarda en el Llavero. En la aplicación Android (Android 6 o posterior), el token se cifra con una clave de Android Keystore. **Olvidar token** borra la credencial guardada. Si no activas el guardado, el token se conserva en memoria durante la sesión. Si activas la copia local, IndexedDB conserva el GEDCOM y su revisión entre sesiones. Pulsa el título de una fuente de la ficha para abrir su PDF o imagen en el visor. Si la fuente tiene varios adjuntos, elige el documento. Solo se carga el archivo que abras. [API de contenidos de GitHub](https://docs.github.com/en/rest/repos/contents#get-repository-content)

### Documentos de las fuentes

El lector de PDF se carga al abrir el primer PDF. Usa PDF.js con recursos locales y muestra una página a la vez. Puedes cambiar de página, ampliar el documento y descargar el original. La vista previa se dibuja como una imagen. Para seleccionar texto o imprimir, abre el archivo descargado.

El visor conserva en memoria hasta 12 documentos de fuentes de GitHub (32 MiB en total) y descarta primero los menos recientes. La caché se renueva al sincronizar, cambiar de árbol o quitar las credenciales. Si falla la red o GitHub devuelve un error de servidor, se intenta la descarga una segunda vez. Si el problema continúa, pulsa **Reintentar** para solicitar de nuevo el archivo.

### Retratos en el árbol

Las tarjetas muestran una miniatura de la primera imagen JPG, PNG, WebP, GIF o AVIF enlazada directamente a la persona. Se da prioridad a un enlace marcado con `_PRIM Y`. Con GitHub, los retratos se descargan de la misma revisión que el árbol al entrar en el encuadre. Si abres un GEDCOM local, usa **Añadir carpeta de fotos y documentos** junto al nombre del archivo para dar acceso a los retratos y a los documentos vinculados a las fuentes. Las imágenes HTTPS externas requieren que su servidor permita el acceso CORS. La miniatura aparece al acercarse a la tarjeta.

## Arquitectura

- **Rust y WebAssembly.** El importador consume un registro de nivel cero cada vez y resuelve un grafo de personas y unidades familiares con índices enteros. La búsqueda normaliza los nombres una vez. Las consultas devuelven la ficha, el camino de parentesco más corto o la vista solicitada. El GEDCOM se transfiere al Web Worker, que libera su memoria al reemplazar el árbol.
- **Distribución.** El recorrido asigna generaciones desde la persona central, comparte los nodos al reencontrar una persona y corta recorridos cíclicos. Las tarjetas se colorean por generación. Las parejas contiguas comparten un conector del que salen sus descendientes. Los matrimonios registrados se distinguen con el signo `=`. Cuando hay varias uniones, se da prioridad a las más próximas a la persona central. Las pasadas de distribución acercan las ramas vinculadas respetando la separación entre tarjetas. Las conexiones de la persona seleccionada se resaltan y el zoom se conserva al cambiar los niveles. La vista de descendencia sigue el linaje de la persona central y muestra las parejas de sus descendientes. La vista de familiares muestra por defecto la ascendencia de la pareja central y la descendencia de la persona central. Las parejas de los descendientes aparecen junto a ellos. Activa **Hermanos** para incluir las ramas colaterales que parten de los ascendientes visibles.
- **Svelte, TypeScript, Tailwind y PixiJS.** PixiJS usa WebGL con respaldo Canvas 2D. El renderizador instancia solo las tarjetas dentro del encuadre, recorta los conectores y conserva los nombres al alejar el zoom. De cerca, las tarjetas muestran fechas y lugares de nacimiento y fallecimiento, y profesión si consta en el GEDCOM. Redibuja al cambiar la cámara o la escena. WebGPU queda fuera de la configuración hasta poder medir una ventaja en las plataformas objetivo.
- **Tauri 2 e IndexedDB.** El escritorio y el móvil reutilizan el cliente y el motor del navegador. IndexedDB basta para guardar la última copia y los ajustes. GitHub admite las solicitudes CORS del cliente, lo que permite compartir la sincronización sin incorporar un backend, SQLite o Reqwest. Los GEDCOM abiertos como archivos se procesan localmente. [GitHub REST y CORS](https://docs.github.com/en/rest/using-the-rest-api/using-cors-and-jsonp-to-make-cross-origin-requests)

Los archivos de bloqueo fijan Svelte 5.59.1, TypeScript 6.0.3, PixiJS 8.23.0, Tailwind 4.3.5, Vite 8.3.8, CLI Tauri 2.12.6 y crate Tauri 2.12.7. El CLI y la biblioteca de `wasm-bindgen` usan 0.2.126.

## Validación y alcance

```sh
cargo build --release --locked --manifest-path engine/Cargo.toml --example profile
engine/target/release/examples/profile 50000
engine/target/release/examples/profile ruta/a/familia.ged
```

Las pruebas cubren fechas originales, notas y fuentes enlazadas, importaciones UTF-16, referencias ausentes, uniones múltiples, ramas, ciclos y parentesco. El perfil de Rust informa del tiempo de importación, distribución y búsqueda. Las cifras dependen del árbol y del equipo y excluyen el navegador, la GPU y la red. En una ejecución de referencia en Apple M1 Pro, 50.000 personas sintéticas se importaron en 127 ms y la vista de 12.000 nodos se distribuyó en 14 ms. El proceso de prueba registró un pico de 95 MiB. La copia local del árbol, con 516 personas y 183 familias, se importó en 3,4 ms y la vista se distribuyó en 0,45 ms.

El visor admite UTF-8 y UTF-16 con BOM. El límite de importación local es 100 MiB y el de cada adjunto de GitHub, 25 MiB. Cada vista incluye como máximo 12.000 personas. La opción **Todos** recorre las generaciones disponibles hasta alcanzar ese límite. Los individuos de otros componentes siguen disponibles en la búsqueda. La ficha muestra las referencias de las fuentes y permite abrir sus documentos desde GitHub o desde la carpeta local seleccionada. El soporte GEDCOM se centra en personas, familias, eventos, notas, fuentes y objetos. Las extensiones sin soporte se omiten y el camino de parentesco describe los vínculos registrados, con independencia de que sean biológicos o adoptivos.

## Referencias

[Topola 005c388](https://github.com/PeWu/topola/tree/005c38874e00e37d07c2c4737e9edd9883a33ddd) sirvió de referencia para la separación de vistas, el tratamiento de familias y los conectores. Sus diagramas usan jerarquías D3 y `d3-flextree`, con medición de cajas antes de distribuirlas. [Topola Viewer 3e2fe29](https://github.com/PeWu/topola-viewer/tree/3e2fe29753b19c044519714fec116f4fb8f23be6) sirvió de referencia para la navegación, el enfoque, los expansores, las transiciones y la ficha de persona. Ambos usan Apache 2.0. Linaje implementa la distribución y el renderizado de forma independiente y no incorpora código ni recursos gráficos de los proyectos de referencia.

El catálogo local de municipios usa [Municipedia](https://municipedia.com/datos-abiertos/), con datos de INE, SEPE y ministerios, bajo licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Se han seleccionado los nombres de municipio y provincia y las coordenadas, redondeadas a cinco decimales y agrupadas por provincia. Son referencias municipales aproximadas.
