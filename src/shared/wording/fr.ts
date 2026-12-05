import type { LanguageWording } from './types';

/**
 * The desktop wording of the site's French pages. The app is « cette application » (Jellykit
 * Desktop by name where the English rule names it), the user's machine « votre ordinateur » or
 * « cet ordinateur », and what makes the tools work without a connection « la bibliothèque hors
 * ligne ». The site says « vous »; so does the app.
 */
export const fr: LanguageWording = {
  code: 'fr',
  triggers: ['Sans inscription ni installation.', 'navigateur', 'appareil', 'onglet', 'première visite', 'iPhone', 'sur la page', 'Jellykit (', 'Touchez', 'nous ne suivons pas', 'Une fois chargés', 'en ligne gratuits'],
  phrases: [
    // ---- the home page ---------------------------------------------------------------
    // The line under the headline: the app itself is installed, the tools need nothing more.
    ['Sans inscription ni installation.', 'Sans inscription, rien d’autre à installer.'],
    // After « Tout est traité directement sur votre ordinateur », so the computer is not named twice.
    ['vos fichiers ne quittent jamais cet appareil', 'vos fichiers ne le quittent jamais'],
    ['Les fichiers sont lus par cet onglet et traités avec les API du navigateur.', 'Les fichiers sont lus par cette application et traités sur votre ordinateur.'],
    ['Une fois chargés, les outils fonctionnent sans connexion.', 'Une fois la bibliothèque hors ligne téléchargée, les outils fonctionnent sans connexion.'],
    // The app counts page views for the site unless that is switched off in its settings.
    ['Choisis à la main : nous ne suivons pas l’utilisation.', 'Choisis à la main.'],
    ['Touchez l’étoile', 'Cliquez sur l’étoile'],
    // The home page's title and description (not shown in the app).
    ['outils en ligne gratuits', 'outils gratuits'],
    ['Gratuits et sans inscription : vos fichiers ne quittent jamais votre appareil.', 'Gratuits et sans inscription : vos fichiers ne le quittent jamais.'],

    // ---- the texts every tool page carries --------------------------------------------
    // The HTTP Client is the one tool whose own job is to send what is entered to a server.
    [
      'Client HTTP de Jellykit est gratuit et fonctionne dans votre navigateur : ce que vous saisissez n’est envoyé à aucun serveur.',
      'Client HTTP de Jellykit est gratuit et fonctionne dans cette application : ce que vous saisissez ne va qu’à l’adresse où vous l’envoyez.',
    ],
    [
      'Non. Client HTTP fonctionne entièrement dans le navigateur de votre appareil et votre contenu n’est jamais envoyé. Il fonctionne même hors ligne après la première visite.',
      'Uniquement à l’adresse que vous saisissez. Client HTTP envoie chaque requête directement depuis cet ordinateur.',
    ],
    // Its description for search engines (not shown in the app).
    [
      'Envoyez des requêtes GET, POST, PUT, PATCH et DELETE depuis votre navigateur. Gratuit, sans inscription, dans votre navigateur : vos données ne sont envoyées à aucun serveur.',
      'Envoyez des requêtes GET, POST, PUT, PATCH et DELETE depuis votre ordinateur. Gratuit, sans inscription, fonctionne dans cette application et n’envoie vos requêtes qu’à l’adresse que vous saisissez.',
    ],
    ['est gratuit et fonctionne dans votre navigateur', 'est gratuit et fonctionne dans cette application'],
    ['fonctionne entièrement dans le navigateur de votre appareil', 'fonctionne entièrement sur votre ordinateur'],
    ['Il fonctionne même hors ligne après la première visite.', 'Une fois la bibliothèque hors ligne téléchargée, il fonctionne même sans connexion.'],
    ['Fonctionne hors ligne après la première visite', 'Fonctionne hors ligne une fois la bibliothèque téléchargée'],
    ['Est-ce que ça marche sur iPhone, Android, Mac et Windows ?', 'Faut-il installer autre chose ?'],
    [
      'Oui. Cela fonctionne dans tout navigateur récent, comme Chrome, Safari, Edge ou Firefox, sans rien installer.',
      'Non. L’outil fonctionne dans Jellykit Desktop sur cet ordinateur, sans rien d’autre à installer.',
    ],
    ['sur Jellykit ({url})', 'dans Jellykit Desktop'],
    // « Glisser dans la fenêtre » is how French speaks of dropping files onto a program's window.
    ['vos fichiers sur la page ou cliquez', 'vos fichiers dans la fenêtre ou cliquez'],
    // Descriptions for search engines (not shown in the app); written so that they do not name the computer twice.
    ['dans votre navigateur : vos fichiers ne quittent pas votre appareil', 'sur votre ordinateur : vos fichiers ne le quittent pas'],

    // ---- single tools -----------------------------------------------------------------
    ['en PDF via votre navigateur', 'en PDF via la boîte de dialogue d’impression'],
    [' (si le navigateur le permet)', ''],
    [', selon ce que ce navigateur sait encoder', ''],
    // The Browser Info tool reports on the engine the app is built on.
    ['capacités de ce navigateur', 'capacités du moteur de navigateur intégré'],
    // The engine records the sound of the whole system on Windows only.
    [
      'Enregistrez votre écran, une fenêtre ou un onglet, avec micro et son système',
      {
        win32: 'Enregistrez votre écran ou une fenêtre, avec micro et son système',
        darwin: 'Enregistrez votre écran ou une fenêtre, avec le son du micro',
        linux: 'Enregistrez votre écran ou une fenêtre, avec le son du micro',
      },
    ],

    // ---- where things are kept and where they run -------------------------------------
    ['par cet onglet', 'par cette application'],
    ['dans votre navigateur', 'sur votre ordinateur'],
    ['dans ce navigateur', 'sur cet ordinateur'],
    ['depuis votre navigateur', 'depuis votre ordinateur'],

    // ---- this device ------------------------------------------------------------------
    // A camera (« l’appareil » of a photo) and a tool's subject (« le coût d’un appareil ») stay.
    ['votre appareil', 'votre ordinateur'],
    ['cet appareil', 'cet ordinateur'],
  ],
  headline: { site: ['Directement dans votre ', 'navigateur.'], desktop: ['Directement sur votre ', 'ordinateur.'] },
  titleExtras: [' - Outil en ligne gratuit, sans inscription', ' - Outil en ligne gratuit, sans envoi de fichiers', ' - gratuit, sans envoi'],
};
