import type { LanguageWording } from './types';

/**
 * The desktop wording of the site's Portuguese pages (Brazilian Portuguese, lang="pt-BR").
 * The app is "este app", the computer "este computador" or "seu computador", the offline
 * library "a biblioteca offline". The site addresses the reader as "você" and keeps that here.
 */
export const pt: LanguageWording = {
  code: 'pt',
  triggers: ['Sem cadastro, sem instalar nada.', 'navegador', 'dispositivo', 'esta aba', 'uma aba', 'primeira visita', 'iPhone', 'Jellykit (', 'rastreamos', 'carregadas', 'para a página', 'ferramentas online'],
  phrases: [
    // ---- the home page ---------------------------------------------------------------
    // The line under the headline: the app itself is installed, the tools need nothing more.
    ['Sem cadastro, sem instalar nada.', 'Sem cadastro, sem instalar mais nada.'],
    ['Jellykit · roda no seu navegador', 'Jellykit · roda no seu computador'],
    ['Tudo processado diretamente no seu navegador', 'Tudo processado diretamente no seu computador'],
    // The sentence would otherwise name the computer twice.
    ['; seus arquivos nunca saem deste dispositivo.', '; seus arquivos nunca saem dele.'],
    ['Nada sai deste dispositivo', 'Nada sai deste computador'],
    ['ficam salvos, neste navegador.', 'ficam salvos, neste computador.'],
    [
      'Toque na estrela de qualquer ferramenta para mantê-la aqui. Os favoritos ficam salvos neste navegador.',
      'Clique na estrela de qualquer ferramenta para mantê-la aqui. Os favoritos ficam salvos neste computador.',
    ],
    // The app counts page views for the site unless that is switched off in its settings.
    ['Escolhidas a dedo; não rastreamos o uso.', 'Escolhidas a dedo.'],
    ['Os arquivos são lidos por esta aba e processados com APIs do navegador.', 'Os arquivos são lidos por este app e processados no seu computador.'],
    ['Depois de carregadas, as ferramentas continuam funcionando sem conexão.', 'Depois que a biblioteca offline for baixada, as ferramentas funcionam sem conexão.'],
    ['Nada sai do seu dispositivo', 'Nada sai do seu computador'],
    ['Lido só por esta aba, sem upload', 'Lido só por este app, sem upload'],
    ['ferramentas online grátis', 'ferramentas grátis'],
    // The descriptions of the home page and the category pages for search engines (not shown in
    // the app); the first would otherwise name the computer twice.
    [
      'que rodam no seu navegador. Grátis, sem cadastro, e seus arquivos nunca saem do seu dispositivo.',
      'que rodam no seu computador. Grátis, sem cadastro, e seus arquivos nunca saem dele.',
    ],
    ['Sem cadastro: tudo roda no seu navegador.', 'Sem cadastro: tudo roda no seu computador.'],

    // ---- the texts every tool page carries --------------------------------------------
    // The HTTP Client is the one tool whose own job is to send what is entered to a server.
    ['Envie requisições GET, POST, PUT, PATCH e DELETE pelo navegador', 'Envie requisições GET, POST, PUT, PATCH e DELETE do seu computador'],
    [
      'Cliente HTTP do Jellykit é grátis e roda no seu navegador: nada do que você digita é enviado a um servidor',
      'Cliente HTTP do Jellykit é grátis e roda neste app: o que você digita vai só para o endereço para onde você o envia',
    ],
    [
      'Não. Cliente HTTP roda inteiramente no navegador do seu dispositivo, então o conteúdo nunca é enviado. Depois da primeira visita, funciona até offline.',
      'Só para o endereço que você informar. O Cliente HTTP envia cada requisição direto deste computador.',
    ],
    // Its description for search engines (not shown in the app).
    [
      'Envie requisições GET, POST, PUT, PATCH e DELETE pelo navegador. Grátis, sem cadastro e roda no seu navegador: nada é enviado a um servidor.',
      'Envie requisições GET, POST, PUT, PATCH e DELETE do seu computador. Grátis, sem cadastro, roda neste app e envia suas requisições só para o endereço que você informar.',
    ],
    // The other tools' descriptions for search engines; the first would otherwise name the computer twice.
    [
      'Grátis, sem cadastro e roda no seu navegador: seus arquivos nunca saem do seu dispositivo.',
      'Grátis, sem cadastro e roda no seu computador: seus arquivos nunca saem dele.',
    ],
    ['Grátis, sem cadastro e roda no seu navegador: nada é enviado a um servidor.', 'Grátis, sem cadastro e roda no seu computador: nada é enviado a um servidor.'],
    ['é grátis e roda no seu navegador:', 'é grátis e roda neste app:'],
    ['processados no seu dispositivo', 'processados no seu computador'],
    ['para a página, ou clique para escolher', 'para a janela, ou clique para escolher'],
    ['no Jellykit ({url})', 'no Jellykit Desktop'],
    ['Seus arquivos nunca saem do seu dispositivo', 'Seus arquivos nunca saem do seu computador'],
    ['Funciona offline depois da primeira visita', 'Funciona offline depois que a biblioteca for baixada'],
    ['roda inteiramente no navegador do seu dispositivo', 'roda inteiramente no seu computador'],
    ['Depois da primeira visita, funciona até offline.', 'Depois que a biblioteca offline for baixada, funciona até sem conexão.'],
    ['a memória do seu dispositivo', 'a memória do seu computador'],
    ['Funciona no iPhone, Android, Mac e Windows?', 'Preciso instalar mais alguma coisa?'],
    [
      'Sim. Funciona em qualquer navegador moderno, como Chrome, Safari, Edge ou Firefox, sem instalar nada.',
      'Não. Roda dentro do Jellykit Desktop neste computador, sem instalar mais nada.',
    ],
    ['abertos direto do seu dispositivo', 'abertos direto do seu computador'],

    // ---- single tools -----------------------------------------------------------------
    ['Imprima HTML higienizado como PDF pelo navegador', 'Imprima HTML higienizado como PDF pela janela de impressão'],
    [' (quando o navegador suporta)', ''],
    [', conforme o navegador suportar', ''],
    // The Browser Info tool reports on the engine the app is built on.
    ['capacidades deste navegador', 'capacidades do motor de navegador integrado'],
    // The engine records the sound of the whole system on Windows only.
    [
      'Grave a tela, uma janela ou uma aba, com microfone e áudio do sistema',
      {
        win32: 'Grave a tela ou uma janela, com microfone e áudio do sistema',
        darwin: 'Grave a tela ou uma janela, com áudio do microfone',
        linux: 'Grave a tela ou uma janela, com áudio do microfone',
      },
    ],
  ],
  headline: { site: ['Direto no seu ', 'navegador.'], desktop: ['Direto no seu ', 'desktop.'] },
  titleExtras: [' - grátis online, sem cadastro', ' - grátis online, sem upload'],
};
