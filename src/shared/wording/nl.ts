import type { LanguageWording } from './types';

/**
 * The desktop wording of the site's Dutch pages. The site says je; so does the app. Terms: the
 * app is "deze app" or Jellykit Desktop, the computer is "je computer" or "deze computer", and
 * the saved copy is "de offlinebibliotheek".
 */
export const nl: LanguageWording = {
  code: 'nl',
  triggers: ['Zonder account, zonder installatie.', 'browser', 'apparaat', 'tabblad', 'iPhone', '⌘', 'Jellykit (', 'eerste bezoek', 'Eenmaal geladen', 'Tik op de ster', 'volgen geen', 'naar de pagina', 'online tools'],
  phrases: [
    // ---- the home page and the interface strings -----------------------------------------
    // The line under the headline: the app itself is installed, the tools need nothing more.
    ['Zonder account, zonder installatie.', 'Zonder account, verder niets te installeren.'],
    ['Jellykit · draait in je browser', 'Jellykit · draait op je computer'],
    ['Alles direct in je browser verwerkt', 'Alles direct op je computer verwerkt'],
    // The piece after the one above, which already names the computer.
    ['je bestanden verlaten dit apparaat nooit.', 'je bestanden verlaten hem nooit.'],
    ['Niets verlaat dit apparaat', 'Niets verlaat deze computer'],
    ['Niets verlaat je apparaat', 'Niets verlaat je computer'],
    // Recent files and favourites.
    ['worden bewaard, in deze browser.', 'worden bewaard, op deze computer.'],
    ['Tik op de ster bij een tool', 'Klik op de ster bij een tool'],
    ['worden in deze browser opgeslagen', 'worden op deze computer opgeslagen'],
    // The app counts page views for the site unless that is switched off in its settings.
    ['Handgekozen, we volgen geen gebruik.', 'Handgekozen.'],
    ['Alleen door dit tabblad gelezen', 'Alleen door deze app gelezen'],
    ['Bestanden worden door dit tabblad gelezen en met browser-API’s verwerkt.', 'Bestanden worden door deze app gelezen en op je computer verwerkt.'],
    ['Eenmaal geladen blijven de tools werken zonder verbinding.', 'Zodra de offlinebibliotheek is gedownload, werken de tools zonder verbinding.'],
    // Not shown in the app: the home page's title.
    ['gratis online tools', 'gratis tools'],
    // Keys: the Mac key first on the site; on Windows and Linux the usual name of Ctrl alone.
    // "⌘V / Ctrl+V" is left to the English rules, which change it on Windows and Linux: every
    // language writes it alike, so a phrase for it here would land on all of them.
    ['zoek overal met ⌘K', { win32: 'zoek overal met Ctrl+K', darwin: null, linux: 'zoek overal met Ctrl+K' }],

    // ---- what every tool page says ---------------------------------------------------------
    ['Bestanden verlaten je apparaat nooit', 'Bestanden verlaten je computer nooit'],
    ['Werkt offline na het eerste bezoek', 'Werkt zonder verbinding zodra de offlinebibliotheek is gedownload'],
    ['het geheugen van je apparaat', 'het geheugen van je computer'],
    ['Werkt het op iPhone, Android, Mac en Windows?', 'Moet ik nog iets anders installeren?'],
    [
      'Ja. Het werkt in elke moderne browser, zoals Chrome, Safari, Edge of Firefox, zonder iets te installeren.',
      'Nee. Het draait in Jellykit Desktop op deze computer; je hoeft verder niets te installeren.',
    ],
    ['draait volledig in de browser op je eigen apparaat', 'draait volledig op je eigen computer'],
    ['Na je eerste bezoek werkt het zelfs offline.', 'Zodra de offlinebibliotheek is gedownload, werkt het zelfs zonder verbinding.'],
    ['is gratis en werkt in je browser:', 'is gratis en werkt in deze app:'],
    ['je bestanden worden op je apparaat verwerkt', 'je bestanden worden op je computer verwerkt'],
    ['naar de pagina, of klik', 'naar het venster, of klik'],
    ['op Jellykit ({url})', 'in Jellykit Desktop'],
    ['direct vanaf je apparaat geopend', 'direct vanaf je computer geopend'],
    // Descriptions for search engines (not shown in the window), worded like the rest.
    ['zonder account en draait in je browser:', 'zonder account en draait op je computer:'],
    // Here the computer is named just before, so it is not named twice.
    [
      'zonder account en draait in je browser: je bestanden verlaten je apparaat nooit.',
      'zonder account en draait op je computer: je bestanden verlaten hem nooit.',
    ],
    ['Zonder account: alles draait in je browser.', 'Zonder account: alles draait op je computer.'],
    [
      'die in je browser werken. Gratis, zonder account, en je bestanden verlaten je apparaat nooit.',
      'die op je computer werken. Gratis, zonder account, en je bestanden verlaten hem nooit.',
    ],

    // ---- the HTTP Client, the one tool that sends what is entered to a server ---------------
    [
      'HTTP-client van Jellykit is gratis en werkt in je browser: niets wat je invoert gaat naar een server.',
      'HTTP-client van Jellykit is gratis en werkt in deze app: wat je invoert, gaat alleen naar het adres waarnaar je het stuurt.',
    ],
    [
      'Nee. HTTP-client draait volledig in de browser op je eigen apparaat, dus je gegevens worden nooit verstuurd. Na je eerste bezoek werkt het zelfs offline.',
      'Alleen naar het adres dat je invoert. HTTP-client stuurt elk verzoek rechtstreeks vanaf deze computer.',
    ],
    ['DELETE-verzoeken vanuit je browser', 'DELETE-verzoeken vanaf je computer'],
    // Its description for search engines.
    [
      'DELETE-verzoeken vanuit je browser. Gratis, zonder account en draait in je browser: er wordt niets naar een server gestuurd.',
      'DELETE-verzoeken vanaf je computer. Gratis, zonder account, draait in deze app en stuurt je verzoeken alleen naar het adres dat je invoert.',
    ],

    // ---- single tools ------------------------------------------------------------------------
    ['als pdf via je browser', 'als pdf via het afdrukvenster'],
    // The engine of the app is fixed: it encodes WebM, MP4 and WebP.
    [' (als de browser dat ondersteunt)', ''],
    [', afhankelijk van je browser', ''],
    // The Browser Info tool reports on the engine the app is built on.
    ['mogelijkheden van deze browser', 'mogelijkheden van de ingebouwde browserengine'],
    // The app records no tab, and the sound of the whole system on Windows only.
    [
      'Neem je scherm, een venster of tabblad op, met microfoon en systeemgeluid',
      {
        win32: 'Neem je scherm of een venster op, met microfoon en systeemgeluid',
        darwin: 'Neem je scherm of een venster op, met microfoongeluid',
        linux: 'Neem je scherm of een venster op, met microfoongeluid',
      },
    ],
  ],
  headline: { site: ['Gewoon in je ', 'browser.'], desktop: ['Gewoon op je ', 'desktop.'] },
  titleExtras: [' – gratis online, zonder account', ' – gratis online, zonder uploaden'],
};
