import type { LanguageWording } from './types';

/**
 * The desktop wording of the site's German pages. The site says du; so does the app. Terms:
 * the app is "diese App" or Jellykit Desktop, the computer is "dein Computer" or "dieser
 * Computer", and the saved copy is "die Offline-Bibliothek".
 */
export const de: LanguageWording = {
  code: 'de',
  triggers: ['Ohne Anmeldung, ohne Installation.', 'Browser', 'Gerät', 'diesem Tab', 'oder Tab', 'iPhone', '⌘', 'Jellykit (', 'ersten Besuch', 'Einmal geladen', 'Tippe bei', 'tracken', 'auf die Seite'],
  phrases: [
    // ---- the home page and the interface strings -----------------------------------------
    // The line under the headline: the app itself is installed, the tools need nothing more.
    ['Ohne Anmeldung, ohne Installation.', 'Ohne Anmeldung, ohne weitere Installation.'],
    ['Jellykit · läuft in deinem Browser', 'Jellykit · läuft auf deinem Computer'],
    ['Alles direkt in deinem Browser verarbeitet', 'Alles direkt auf deinem Computer verarbeitet'],
    // The piece after the one above, which already names the computer.
    ['deine Dateien verlassen nie dieses Gerät.', 'deine Dateien verlassen ihn nie.'],
    ['Nichts verlässt dieses Gerät', 'Nichts verlässt diesen Computer'],
    ['Nichts verlässt dein Gerät', 'Nichts verlässt deinen Computer'],
    // Recent files and favourites.
    ['werden in diesem Browser gespeichert', 'werden auf diesem Computer gespeichert'],
    ['Tippe bei einem Tool auf den Stern', 'Klicke bei einem Tool auf den Stern'],
    // The app counts page views for the site unless that is switched off in its settings.
    ['Handverlesen, wir tracken keine Nutzung.', 'Handverlesen.'],
    ['Nur von diesem Tab gelesen', 'Nur von dieser App gelesen'],
    ['Dateien werden von diesem Tab gelesen und mit Browser-APIs verarbeitet.', 'Dateien werden von dieser App gelesen und auf deinem Computer verarbeitet.'],
    ['Einmal geladen, funktionieren die Tools auch ohne Verbindung.', 'Sobald die Offline-Bibliothek heruntergeladen ist, funktionieren die Tools ohne Verbindung.'],
    // Keys: the Mac key first on the site; on Windows and Linux the German name of Ctrl alone.
    ['⌘V / Strg+V', { win32: 'Strg+V', darwin: null, linux: 'Strg+V' }],
    ['durchsuche alles mit ⌘K', { win32: 'durchsuche alles mit Strg+K', darwin: null, linux: 'durchsuche alles mit Strg+K' }],

    // ---- what every tool page says ---------------------------------------------------------
    ['Deine Dateien verlassen nie dein Gerät', 'Deine Dateien verlassen nie deinen Computer'],
    ['Funktioniert nach dem ersten Besuch offline', 'Funktioniert ohne Verbindung, sobald die Offline-Bibliothek heruntergeladen ist'],
    ['Arbeitsspeicher deines Geräts', 'Arbeitsspeicher deines Computers'],
    ['Funktioniert es auf iPhone, Android, Mac und Windows?', 'Muss ich noch etwas anderes installieren?'],
    ['Ja. Es läuft in jedem modernen Browser wie Chrome, Safari, Edge oder Firefox, ohne Installation.', 'Nein. Es läuft in Jellykit Desktop auf diesem Computer, ohne weitere Installation.'],
    ['läuft vollständig im Browser auf deinem Gerät', 'läuft vollständig auf deinem Computer'],
    ['Nach dem ersten Besuch funktioniert es sogar offline.', 'Sobald die Offline-Bibliothek heruntergeladen ist, funktioniert es sogar ohne Verbindung.'],
    ['ist kostenlos und läuft in deinem Browser:', 'ist kostenlos und läuft in dieser App:'],
    ['auf deinem Gerät verarbeitet', 'auf deinem Computer verarbeitet'],
    ['auf die Seite oder klick', 'ins Fenster oder klick'],
    ['auf Jellykit ({url})', 'in Jellykit Desktop'],
    ['direkt von deinem Gerät geöffnet', 'direkt von deinem Computer geöffnet'],
    // Descriptions for search engines (not shown in the window), worded like the rest.
    ['ohne Anmeldung, direkt im Browser:', 'ohne Anmeldung, direkt auf deinem Computer:'],
    // Here the computer is named just before, so it is not named twice.
    ['ohne Anmeldung, direkt im Browser: Deine Dateien verlassen nie dein Gerät', 'ohne Anmeldung, direkt auf deinem Computer: Deine Dateien verlassen ihn nie'],
    ['Alles läuft in deinem Browser.', 'Alles läuft auf deinem Computer.'],
    [
      'die alle in deinem Browser laufen. Kostenlos, ohne Anmeldung: Deine Dateien verlassen nie dein Gerät.',
      'die alle auf deinem Computer laufen. Kostenlos, ohne Anmeldung: Deine Dateien verlassen ihn nie.',
    ],

    // ---- the HTTP Client, the one tool that sends what is entered to a server ---------------
    [
      'HTTP-Client von Jellykit ist kostenlos und läuft in deinem Browser: Was du eingibst, geht an keinen Server.',
      'HTTP-Client von Jellykit ist kostenlos und läuft in dieser App: Was du eingibst, geht nur an die Adresse, an die du es sendest.',
    ],
    [
      'Nein. HTTP-Client läuft vollständig im Browser auf deinem Gerät, deine Inhalte werden nie gesendet. Nach dem ersten Besuch funktioniert es sogar offline.',
      'Nur an die Adresse, die du eingibst. HTTP-Client sendet jede Anfrage direkt von diesem Computer.',
    ],
    ['DELETE-Anfragen aus dem Browser senden', 'DELETE-Anfragen von deinem Computer senden'],
    // Its description for search engines.
    [
      'DELETE-Anfragen aus dem Browser senden. Kostenlos, ohne Anmeldung, direkt im Browser: Deine Daten gehen an keinen Server.',
      'DELETE-Anfragen von deinem Computer senden. Kostenlos, ohne Anmeldung, läuft in dieser App und sendet deine Anfragen nur an die Adresse, die du eingibst.',
    ],

    // ---- single tools ------------------------------------------------------------------------
    ['über deinen Browser als PDF drucken', 'über den Druckdialog als PDF drucken'],
    // The engine of the app is fixed: it encodes WebM, MP4 and WebP.
    [' (wo der Browser es unterstützt)', ''],
    [', je nachdem, was dieser Browser kann', ''],
    // The Browser Info tool reports on the engine the app is built on.
    ['Fähigkeiten dieses Browsers', 'Fähigkeiten der eingebauten Browser-Engine'],
    // The app records no tab, and the sound of the whole system on Windows only.
    [
      'Bildschirm, Fenster oder Tab aufnehmen, mit Mikrofon und Systemton',
      {
        win32: 'Bildschirm oder Fenster aufnehmen, mit Mikrofon und Systemton',
        darwin: 'Bildschirm oder Fenster aufnehmen, mit Mikrofonton',
        linux: 'Bildschirm oder Fenster aufnehmen, mit Mikrofonton',
      },
    ],
  ],
  headline: { site: ['Direkt in deinem ', 'Browser.'], desktop: ['Direkt auf deinem ', 'Desktop.'] },
  titleExtras: [' - Kostenloses Online-Tool, ohne Anmeldung', ' - Kostenloses Online-Tool, ohne Upload', ' - kostenlos, ohne Upload'],
};
