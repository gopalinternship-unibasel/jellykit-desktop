import type { LanguageWording } from './types';

/**
 * The desktop wording of the site's Polish pages. The site says ty and writes Twój, Twoje and
 * Twojego with a capital letter; so does the app. Terms: the app is "ta aplikacja" or Jellykit
 * Desktop, the computer is "Twój komputer" or "ten komputer", and the saved copy is "biblioteka
 * offline". Where the site says "bez internetu" for offline use, so does the app.
 */
export const pl: LanguageWording = {
  code: 'pl',
  triggers: ['Bez rejestracji i instalacji.', 'przeglądar', 'urządzeni', 'tę kartę', 'ta karta', 'lub kartę', 'wizyc', 'iPhon', '⌘', 'Jellykit (', 'na stronę', 'śledzimy', 'Po wczytaniu', 'narzędzi online'],
  phrases: [
    // ---- the home page and the interface strings -----------------------------------------
    // The line under the headline: the app itself is installed, the tools need nothing more.
    ['Bez rejestracji i instalacji.', 'Bez rejestracji i bez instalowania niczego więcej.'],
    ['Jellykit · działa w przeglądarce', 'Jellykit · działa na Twoim komputerze'],
    ['Wszystko przetwarzane bezpośrednio w przeglądarce', 'Wszystko przetwarzane bezpośrednio na Twoim komputerze'],
    // The piece after the one above, which already names the computer.
    ['; Twoje pliki nigdy nie opuszczają tego urządzenia.', '; Twoje pliki nigdy go nie opuszczają.'],
    ['Nic nie opuszcza tego urządzenia', 'Nic nie opuszcza tego komputera'],
    // Recent files and favourites.
    ['Zapisywane są tylko nazwy i miniatury, w tej przeglądarce.', 'Zapisywane są tylko nazwy i miniatury, na tym komputerze.'],
    ['Ulubione są zapisywane w tej przeglądarce.', 'Ulubione są zapisywane na tym komputerze.'],
    // The app counts page views for the site unless that is switched off in its settings.
    ['Wybrane ręcznie, nie śledzimy użycia.', 'Wybrane ręcznie.'],
    ['Odczytywane tylko przez tę kartę', 'Odczytywane tylko przez tę aplikację'],
    ['Pliki odczytuje ta karta i przetwarza je za pomocą API przeglądarki.', 'Pliki odczytuje ta aplikacja i przetwarza je na Twoim komputerze.'],
    ['Po wczytaniu narzędzia działają bez internetu.', 'Po pobraniu biblioteki offline narzędzia działają bez internetu.'],
    // Keys: the Mac key first on the site; on Windows and Linux Ctrl alone.
    // "⌘V / Ctrl+V" is left to the English rules, which change it on Windows and Linux: every
    // language writes it alike, so a phrase for it here would land on all of them.
    ['skrótem ⌘K', { win32: 'skrótem Ctrl+K', darwin: null, linux: 'skrótem Ctrl+K' }],
    // The home page's title; the window shows no name for that page.
    ['darmowych narzędzi online', 'darmowych narzędzi'],

    // ---- what every tool page says ---------------------------------------------------------
    // "Nic nie opuszcza Twojego urządzenia.", "Pliki nie opuszczają Twojego urządzenia" and
    // "Pliki są otwierane bezpośrednio z Twojego urządzenia."
    ['Twojego urządzenia', 'Twojego komputera'],
    // "pliki są przetwarzane na Twoim urządzeniu"
    ['na Twoim urządzeniu', 'na Twoim komputerze'],
    ['Działa offline po pierwszej wizycie', 'Działa offline po pobraniu biblioteki'],
    ['pamięć urządzenia', 'pamięć komputera'],
    ['Czy działa na iPhonie, Androidzie, Macu i Windowsie?', 'Czy muszę coś jeszcze instalować?'],
    [
      'Tak. Działa w każdej nowoczesnej przeglądarce, np. Chrome, Safari, Edge czy Firefox, bez instalowania czegokolwiek.',
      'Nie. Działa w Jellykit Desktop na tym komputerze i nie trzeba instalować niczego więcej.',
    ],
    ['działa w całości w przeglądarce na Twoim urządzeniu', 'działa w całości na Twoim komputerze'],
    ['Po pierwszej wizycie działa nawet offline.', 'Po pobraniu biblioteki offline działa nawet bez internetu.'],
    ['jest darmowe i działa w przeglądarce:', 'jest darmowe i działa w tej aplikacji:'],
    // "przeciągnij plik na stronę albo kliknij" and "Przeciągnij pliki na stronę albo kliknij".
    ['na stronę albo kliknij', 'do okna albo kliknij'],
    ['w Jellykit ({url})', 'w Jellykit Desktop'],
    // Descriptions for search engines (not shown in the window), worded like the rest.
    ['Za darmo, bez rejestracji, działa w przeglądarce:', 'Za darmo, bez rejestracji, działa na Twoim komputerze:'],
    // Here the computer is named just before, so it is not named twice.
    [
      'Za darmo, bez rejestracji, działa w przeglądarce: Twoje pliki nie opuszczają urządzenia.',
      'Za darmo, bez rejestracji, działa na Twoim komputerze: Twoje pliki go nie opuszczają.',
    ],
    ['Bez rejestracji: wszystko działa w przeglądarce.', 'Bez rejestracji: wszystko działa na Twoim komputerze.'],
    [
      'które działają w przeglądarce. Za darmo, bez rejestracji, a pliki nigdy nie opuszczają urządzenia.',
      'które działają na Twoim komputerze. Za darmo, bez rejestracji, a pliki nigdy go nie opuszczają.',
    ],

    // ---- the HTTP Client, the one tool that sends what is entered to a server ---------------
    ['Wysyłaj żądania GET, POST, PUT, PATCH i DELETE z przeglądarki', 'Wysyłaj żądania GET, POST, PUT, PATCH i DELETE z Twojego komputera'],
    [
      'Klient HTTP w Jellykit jest darmowe i działa w przeglądarce: nic, co wpiszesz, nie trafia na serwer.',
      'Klient HTTP w Jellykit jest darmowe i działa w tej aplikacji: wpisane dane trafiają tylko pod adres, na który je wyślesz.',
    ],
    [
      'Nie. Klient HTTP działa w całości w przeglądarce na Twoim urządzeniu, więc dane nigdy nie są wysyłane. Po pierwszej wizycie działa nawet offline.',
      'Tylko pod adres, który wpiszesz. Klient HTTP wysyła każde żądanie bezpośrednio z tego komputera.',
    ],
    // Its description for search engines.
    [
      'Wysyłaj żądania GET, POST, PUT, PATCH i DELETE z przeglądarki. Za darmo, bez rejestracji, działa w przeglądarce: nic nie trafia na serwer.',
      'Wysyłaj żądania GET, POST, PUT, PATCH i DELETE z Twojego komputera. Za darmo, bez rejestracji, działa w tej aplikacji i wysyła żądania tylko pod adres, który wpiszesz.',
    ],

    // ---- single tools ------------------------------------------------------------------------
    ['Wydrukuj oczyszczony HTML jako PDF w przeglądarce', 'Wydrukuj oczyszczony HTML jako PDF przez okno drukowania'],
    // The engine of the app is fixed: it encodes WebM, MP4 and WebP.
    [' (jeśli przeglądarka to obsługuje)', ''],
    [', zależnie od przeglądarki', ''],
    // The Browser Info tool reports on the engine the app is built on.
    ['możliwości tej przeglądarki', 'możliwości wbudowanego silnika przeglądarki'],
    // The app records no tab, and the sound of the whole system on Windows only.
    [
      'Nagraj ekran, okno lub kartę z mikrofonem i dźwiękiem systemu',
      {
        win32: 'Nagraj ekran lub okno z mikrofonem i dźwiękiem systemu',
        darwin: 'Nagraj ekran lub okno z dźwiękiem mikrofonu',
        linux: 'Nagraj ekran lub okno z dźwiękiem mikrofonu',
      },
    ],
  ],
  headline: { site: ['Prosto w Twojej ', 'przeglądarce.'], desktop: ['Prosto na Twoim ', 'komputerze.'] },
  titleExtras: [' – za darmo online, bez wysyłania plików', ' – za darmo online, bez rejestracji', ' – za darmo online, bez wysyłania'],
};
