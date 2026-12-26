// Journal des nouveautés, traduction espagnole (revue du 02/08 — ce fichier
// n'existait pas : la section se rendait en français aux quatre langues). Traduite depuis
// release-notes.fr.js, la source de vérité — voir le commentaire de tête de ce fichier pour
// le mécanisme (une entrée par version, marqueur `{app}` substitué à l'affichage).
//
// Registre : tuteo, sans double terminaison de genre (même précaution que privacy-policy.es.js
// et guide/es.md).
//
// ⚠️ Cette version espagnole n'a PAS été relue par une personne de langue maternelle
// espagnole, même réserve que les traductions d'interface des 29/07 et 31/07.
export const RELEASE_NOTES_ES = [
  {
    version: '1.6.1',
    // La fenêtre « Nouveautés » ajoute les points de cette version (jamais sortie sur F-Droid).
    with: '1.6.0',
    notes: [
      "Corrección técnica para F-Droid.",
    ],
  },
  {
    version: '1.6.0',
    notes: [
      "Nueva pestaña «Proveedores» en Gastos: tus tiendas con dirección, teléfono, sitio web, correo y notas. Los formularios de lana y de herramientas los proponen en una lista.",
      "Puedes marcar eventos en el calendario de Estadísticas (vacaciones, mudanza, enfermedad, feria), de un día o de un periodo. También aparecen en las estadísticas de los proyectos afectados.",
      "El stock de lana recuerda el orden elegido.",
      "Cables: puedes marcar el cable de un juego sin tomar un número de aguja, y anotar el diámetro de conexión (Mini, S, L) de un cable añadido suelto.",
      "La importación de PDF ha mejorado mucho: páginas a dos columnas, diagramas recuperados y mejor colocados, partes propias de algunas tallas e imágenes de portada que salían en blanco.",
    ],
  },
  {
    version: '1.5.3',
    notes: [
      'Los guantes y las manoplas se reconocen al importar: puño, mano, pulgar y dedos empiezan con dos copias, y el lector recorre toda la mano 1 y después toda la mano 2. También puedes elegir estos tipos de parte en el editor.',
      'Una parte pensada para tallas distintas de la tuya aparece en gris, sin casilla, y no cuenta en tu avance. Una flecha en su título permite plegarla.',
      'El total de repeticiones de un diagrama se conserva, y su barra se parece a la de las vueltas.',
      'La importación de PDF ha mejorado: algunos diagramas que faltaban aparecen y están mejor colocados, y los textos se leen en el orden correcto.',
      'En la ficha de una lana, un corazón la marca como favorita y 5 estrellas permiten valorarla. Las dos cosas se ven en su tarjeta del stock.',
      'En el stock de lana, «Ordenar» propone «Favoritas primero» y «Mejor valoradas primero». «Filtrar» permite quedarte solo con las favoritas o con las lanas a partir de una valoración.',
      'La exportación de lanas a hoja de cálculo tiene dos columnas más: «Favorita» y «Valoración».',
    ],
  },
  {
    version: '1.5.2',
    notes: [
      'Puedes elegir hasta 5 patrones PDF de una vez. Se analizan uno a uno, con un resumen archivo por archivo al final.',
      'Se ha mejorado el motor de importación de PDF.',
      'En el editor, un botón «Añadir un diagrama del PDF» recupera un diagrama que la importación no recogió.',
      'En horizontal, el lector da al diagrama todo el ancho de la pantalla.',
      'La pestaña Fotos añade hasta 20 fotos de una vez. Puedes recortar una foto después desde el visor, con posibilidad de deshacer.',
      'Puedes guardar la insignia y las fotos de un proyecto en el teléfono, en {app}/Partage. Aparecen en la galería.',
      'La técnica principal elegida en los Ajustes viene preseleccionada para un proyecto o patrón nuevo, en el memo de puntos y en la calculadora de agujas.',
      'Se han añadido pictogramas de disponibilidad de las herramientas en la vista «Mis herramientas».',
      'El dólar australiano se suma a la lista de monedas, y Australia lo propone por defecto. Los cuatro botones de exportación a hoja de cálculo quedan apilados.',
    ],
  },
  {
    version: '1.5.1',
    notes: [
      'Las fotos de tu carpeta de copia de seguridad ya no aparecen en la galería del teléfono ni en Google Fotos. Para las que ya se veían, puede ser necesario reiniciar el teléfono antes de que desaparezcan de la galería.',
      'Si elegiste como carpeta de copia de seguridad una carpeta que ya contenía fotos, también quedan ocultas.',
      'No cambia nada más: la copia y la restauración funcionan como antes.',
    ],
  },
  {
    version: '1.5.0',
    notes: [
      'Nueva pantalla «Mis herramientas»: tus agujas, ganchos y kits intercambiables, con talla, longitud, material, fotos y precio. Un kit puede tener cables de varias longitudes y diámetros de fijación.',
      'Vincula herramientas a un proyecto: su ficha avisa si falta una talla en tu stock. En un kit tomas una talla y un cable concretos, y el resto del kit queda libre para otro proyecto.',
      'Al poner un proyecto en pausa, la app propone liberar sus herramientas para otro proyecto; al retomarlo, propone recuperar las que siguen libres.',
      'Las herramientas compradas cuentan en Gastos, y el stock de herramientas se exporta a una hoja de cálculo.',
      'Proyecto terminado: botón Cancelar en la ventana de los ovillos, tope en lo disponible y corrección de los ovillos después desde la pantalla Modificar.',
      'Tras una actualización, una ventana te presenta las novedades una sola vez, y la pantalla Acerca de guarda el registro de todas las versiones.',
    ],
  },
  {
    version: '1.4.3',
    notes: [
      'Muestras de lana: anota la tensión obtenida con una lana en su ficha del stock (plano o en redondo, tamaño de aguja o de ganchillo, puntos y vueltas en 10 cm). Las muestras acompañan a la lana en las copias de seguridad y en la exportación del stock.',
      'Memo de puntos: nueva pestaña «US / UK» (solo en inglés) con los términos de ganchillo y de punto que cambian entre patrones estadounidenses y británicos, y las abreviaturas británicas (yfwd, yrn, yon, psso y más).',
      'Los patrones de ejemplo en inglés indican ahora que están escritos en términos estadounidenses.',
      'Escribir un patrón a mano: «Escribir las instrucciones» abre el editor enseguida, incluso sin foto.',
      'Elegir una lana del stock: cada fila muestra ahora la marca, el modelo y el color.',
    ],
  },
  {
    version: '1.4.2',
    notes: [
      'Secciones repetibles: una sección se puede hacer varias veces (calcetines, mangas, orejas o patas de un amigurumi), y cada ejemplar conserva su progreso. Por defecto, las mangas, orejas, extremidades y piernas se hacen por pares.',
      'Par de calcetines: uno tras otro, o los dos a la vez fila por fila.',
      'Ya se pueden importar PDF con varios patrones.',
      'Diseñador del patrón: se muestra en el patrón y en la insignia compartida.',
      'Nuevos tipos de sección para calcetines (puntera, pie, talón, caña, cuña, puño) y un tipo «Genérico repetible».',
    ],
  },
  {
    version: '1.4.1',
    notes: [
      'Notificación del seguimiento: una pulsación en un botón se conserva aunque Android haya cerrado o congelado la app.',
      'Notificación activada solo a petición, con una ventana emergente para el permiso en segundo plano.',
      'Al reabrir un proyecto se vuelve a la última fila trabajada: un patrón se puede trabajar en desorden.',
      'Ficha del proyecto: interruptor «Mantener la pantalla encendida», accesible mientras trabajas.',
    ],
  },
  {
    version: '1.4.0',
    notes: [
      'Memo de técnicas de puntos: los puntos y técnicas básicos y habituales, de punto y ganchillo (montajes, cierres, puntos), en las herramientas y en la guía rápida del lector; elige los puntos que quieres tener a mano para cada patrón.',
      'La fila en curso en una notificación mientras sigues un patrón: marcar la fila, contar las repeticiones (menos y más), recordatorio del diagrama, visible en la pantalla de bloqueo. Se activa en Ajustes, con el permiso de segundo plano que hace fiable el botón.',
      'La pantalla se mantiene encendida mientras sigues un patrón. Activada por defecto; ajustable en Ajustes y desde el panel de recordatorio del seguimiento.',
      'Lector: el paso en curso también se detiene en los contadores de repetición, y tocar el tercio izquierdo de una tarjeta de paso la marca.',
      'Insignia: color de cada lana, materiales de la labor encima del calendario, imagen más nítida.',
      'Stock de lanas: cada tarjeta muestra el metraje total del lote.',
      'Ficha del proyecto: unidades de la muestra traducidas, y grosor de aguja con el separador decimal del idioma.',
      'Guía actualizada.',
    ],
  },
  {
    version: '1.3.3',
    notes: [
      'Cantidades de lana decimales (p. ej. 2,5 ovillos): stock, compras, reservas, consumo por proyecto, exportación CSV y compartir.',
      'Importación de PDF: las imágenes del patrón se conservan mejor y los patrones se leen con más precisión, sobre todo los alemanes.',
      'Visor del patrón: imágenes de paso en grande, portada del PDF arriba, vista previa mejorada.',
      'Diversas mejoras de la interfaz y correcciones.',
    ],
  },
  {
    version: '1.3.2',
    notes: [
      'Importa tu stock de lanas desde una exportación de Ravelry (.xlsx): estado, color, compras, notas, lugar donde se guarda y «Comprado en» en cada compra.',
      'Correcciones de visualización.',
    ],
  },
  {
    version: '1.3.1',
    notes: [
      'Fotos HEIC/HEIF admitidas (Android 9 o posterior).',
      'Menú del stock de lanas mejorado.',
    ],
  },
  {
    version: '1.3.0',
    notes: [
      'Nueva pestaña de Estadísticas en cada proyecto: tiempo total, sesiones, ovillos usados, periodo, racha de días más larga y calendario de actividad.',
      'Compartir una insignia de tu labor (foto, cifras, colores, cuatro plantillas, texto libre, idioma a elegir).',
      'Compartir una foto del proyecto desde la galería.',
      'Stock de lanas: el precio admite coma.',
      'Permiso de acceso a fotos eliminado (selector del sistema).',
    ],
  },
  {
    version: '1.1 a 1.2.3',
    notes: ['Actualizaciones de conformidad con las tiendas (F-Droid, Google Play), sin cambios funcionales.'],
  },
  {
    version: '1.0',
    notes: ['Primera versión de {app}.'],
  },
]
