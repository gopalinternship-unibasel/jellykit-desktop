import type { LanguageWording } from './types';

/**
 * The desktop wording of the site's Spanish pages. The site writes Spanish of Spain and
 * addresses the reader as tú; the app is "esta aplicación", the user's computer "tu
 * ordenador", and the offline library "la biblioteca offline" (the app's menu calls it
 * Offline Library).
 */
export const es: LanguageWording = {
  code: 'es',
  triggers: ['Sin registro ni instalación.', 'navegador', 'dispositivo', 'pestaña', 'primera visita', 'iPhone', 'Jellykit (', 'a la página', 'rastreamos', 'Una vez cargadas', 'herramientas online'],
  phrases: [
    // ---- the home page ---------------------------------------------------------------
    // The line under the headline: the app itself is installed, the tools need nothing more.
    ['Sin registro ni instalación.', 'Sin registro y sin instalar nada más.'],
    ['Jellykit · funciona en tu navegador', 'Jellykit · funciona en tu ordenador'],
    ['Todo se procesa directamente en tu navegador', 'Todo se procesa directamente en tu ordenador'],
    // The piece after it would otherwise name the computer twice.
    [': tus archivos nunca salen de este dispositivo.', ': tus archivos nunca salen de él.'],
    ['Nada sale de este dispositivo', 'Nada sale de este ordenador'],
    ['Nada sale de tu dispositivo.', 'Nada sale de tu ordenador.'],
    ['Solo lo lee esta pestaña, no se sube', 'Solo lo lee esta aplicación, no se sube'],
    ['Esta pestaña lee los archivos y los procesa con las API del navegador.', 'Esta aplicación lee los archivos y los procesa en tu ordenador.'],
    ['Una vez cargadas, las herramientas siguen funcionando sin conexión.', 'Una vez descargada la biblioteca offline, las herramientas funcionan sin conexión.'],
    // The app counts page views for the site unless that is switched off in its settings.
    ['Elegidas a mano: no rastreamos el uso.', 'Elegidas a mano.'],
    ['Solo se guardan los nombres y las miniaturas, en este navegador.', 'Solo se guardan los nombres y las miniaturas, en este ordenador.'],
    [
      'Toca la estrella de cualquier herramienta para tenerla aquí. Las favoritas se guardan en este navegador.',
      'Haz clic en la estrella de cualquier herramienta para tenerla aquí. Las favoritas se guardan en este ordenador.',
    ],
    // Not shown in the app: the home page's title and description.
    ['herramientas online gratis', 'herramientas gratis'],
    [
      'que funcionan en tu navegador. Gratis y sin registro: tus archivos nunca salen de tu dispositivo.',
      'que funcionan en tu ordenador. Gratis y sin registro: tus archivos nunca salen de él.',
    ],
    // Not shown in the app: the category pages' descriptions.
    ['Sin registro: todo funciona en tu navegador.', 'Sin registro: todo funciona en tu ordenador.'],

    // ---- the texts every tool page carries --------------------------------------------
    // The HTTP Client is the one tool whose own job is to send what is entered to a server.
    [
      'Cliente HTTP de Jellykit es gratis y funciona en tu navegador: lo que escribes no se envía a ningún servidor.',
      'Cliente HTTP de Jellykit es gratis y funciona en esta aplicación: lo que escribes solo se envía a la dirección que indiques.',
    ],
    [
      'No. Cliente HTTP funciona íntegramente en el navegador de tu dispositivo y tu contenido nunca se envía. Incluso funciona sin conexión después de la primera visita.',
      'Solo a la dirección que indiques. Cliente HTTP envía cada petición directamente desde este ordenador.',
    ],
    // Its description for search engines (not shown in the app).
    [
      'Envía peticiones GET, POST, PUT, PATCH y DELETE desde tu navegador. Gratis, sin registro y en tu navegador: tus datos no se envían a ningún servidor.',
      'Envía peticiones GET, POST, PUT, PATCH y DELETE desde tu ordenador. Gratis, sin registro y en esta aplicación: tus peticiones solo van a la dirección que indiques.',
    ],
    ['es gratis y funciona en tu navegador:', 'es gratis y funciona en esta aplicación:'],
    ['se procesan en tu dispositivo', 'se procesan en tu ordenador'],
    ['funciona íntegramente en el navegador de tu dispositivo', 'funciona íntegramente en tu ordenador'],
    ['Incluso funciona sin conexión después de la primera visita.', 'Una vez descargada la biblioteca offline, incluso funciona sin conexión.'],
    ['Funciona sin conexión tras la primera visita', 'Funciona sin conexión una vez descargada la biblioteca'],
    ['archivos nunca salen de tu dispositivo', 'archivos nunca salen de tu ordenador'],
    ['la memoria de tu dispositivo', 'la memoria de tu ordenador'],
    ['se abren directamente desde tu dispositivo', 'se abren directamente desde tu ordenador'],
    ['en Jellykit ({url})', 'en Jellykit Desktop'],
    ['arrastra tus archivos a la página', 'arrastra tus archivos a la ventana'],
    ['Arrastra tus archivos a la página', 'Arrastra tus archivos a la ventana'],
    ['¿Funciona en iPhone, Android, Mac y Windows?', '¿Necesito instalar algo más?'],
    [
      'Sí. Funciona en cualquier navegador moderno, como Chrome, Safari, Edge o Firefox, sin instalar nada.',
      'No. Funciona dentro de Jellykit Desktop en este ordenador, sin instalar nada más.',
    ],
    // Descriptions for search engines (not shown in the app); the second would otherwise
    // name the computer twice.
    ['y en tu navegador: tus datos no se envían a ningún servidor.', 'y en tu ordenador: tus datos no se envían a ningún servidor.'],
    ['y en tu navegador: tus archivos no salen de tu dispositivo.', 'y en tu ordenador: tus archivos no salen de él.'],

    // ---- single tools -----------------------------------------------------------------
    ['peticiones GET, POST, PUT, PATCH y DELETE desde tu navegador', 'peticiones GET, POST, PUT, PATCH y DELETE desde tu ordenador'],
    ['como PDF desde tu navegador', 'como PDF con el cuadro de diálogo de impresión'],
    // The engine of the app is fixed: it encodes WebM, MP4 and WebP.
    [' (si el navegador lo admite)', ''],
    [', según lo que pueda codificar este navegador', ''],
    // The Browser Info tool reports on the engine the app is built on.
    ['capacidades de este navegador', 'capacidades del motor de navegador integrado'],
    // The engine records the sound of the whole system on Windows only.
    [
      'Graba tu pantalla, una ventana o una pestaña, con micrófono y audio del sistema',
      {
        win32: 'Graba tu pantalla o una ventana, con micrófono y audio del sistema',
        darwin: 'Graba tu pantalla o una ventana, con el audio del micrófono',
        linux: 'Graba tu pantalla o una ventana, con el audio del micrófono',
      },
    ],
  ],
  headline: { site: ['Directo en tu ', 'navegador.'], desktop: ['Directo en tu ', 'escritorio.'] },
  titleExtras: [' - Herramienta online gratis, sin registro', ' - Herramienta online gratis, sin subir archivos', ' - gratis, sin subir archivos'],
};
