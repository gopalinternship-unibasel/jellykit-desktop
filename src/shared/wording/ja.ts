import type { LanguageWording } from './types';

/**
 * The desktop wording of the site's Japanese pages. The terms are the same everywhere:
 * this app = このアプリ (Jellykit Desktop by name), this computer = このコンピューター,
 * your computer = お使いのコンピューター, the offline library = オフラインライブラリ.
 * The site's polite です/ます form is kept.
 */
export const ja: LanguageWording = {
  code: 'ja',
  triggers: [
    '登録もインストールも不要です。',
    'ブラウザ',
    'デバイス',
    '端末',
    'タブ',
    '初回アクセス',
    'iPhone',
    'ページにドラッグ',
    'タップ',
    '追跡していません',
    '一度読み込めば',
    'Jellykitで',
    'を開きます（',
    'オンラインツール',
  ],
  phrases: [
    // ---- the home page ---------------------------------------------------------------
    // The line under the headline: the app itself is installed, the tools need nothing more.
    ['登録もインストールも不要です。', '登録は不要で、ほかにインストールするものもありません。'],
    ['Jellykit · ブラウザで動作', 'Jellykit · お使いのコンピューターで動作'],
    ['すべてブラウザ内で直接処理', 'すべてお使いのコンピューター上で直接処理'],
    // The piece before already names the computer ("…and your files never leave it").
    ['ファイルがこのデバイスの外に出ることはありません', 'ファイルが外部に出ることはありません'],
    ['このデバイスの外には出ません', 'このコンピューターの外には出ません'],
    ['デバイスの外には何も出ません。', 'コンピューターの外には何も出ません。'],
    ['このブラウザ内に保持されます', 'このコンピューター内に保持されます'],
    ['ツールの星をタップするとここに固定されます。お気に入りはこのブラウザに保存されます。', 'ツールの星をクリックするとここに固定されます。お気に入りはこのコンピューターに保存されます。'],
    // The app counts page views for the site unless that is switched off in its settings.
    ['手作業で選んでおり、利用状況は追跡していません。', '手作業で選んでいます。'],
    ['ファイルはこのタブで読み込まれ、ブラウザのAPIで処理されます。', 'ファイルはこのアプリで読み込まれ、お使いのコンピューター上で処理されます。'],
    ['一度読み込めば、ネットに接続していなくても使い続けられます。', 'オフラインライブラリをダウンロードしておけば、ネットに接続していなくてもツールを使えます。'],
    ['このタブでのみ読み込み、アップロードしません', 'このアプリでのみ読み込み、アップロードしません'],
    // The page's title and its description for search engines (not shown in the app).
    ['以上の無料オンラインツール', '以上の無料ツール'],
    ['ツールがすべてブラウザ上で動作', 'ツールがすべてお使いのコンピューター上で動作'],
    ['無料・登録不要で、ファイルがデバイスの外に出ることはありません', '無料・登録不要で、ファイルが外部に出ることはありません'],
    // The category pages' description for search engines.
    ['登録不要で、すべてブラウザ上で動作します。', '登録不要で、すべてお使いのコンピューター上で動作します。'],

    // ---- the texts every tool page carries --------------------------------------------
    // The HTTP Client is the one tool whose own job is to send what is entered to a server:
    // its introduction, its answer to "Is my data sent to a server?" and its description for
    // search engines (not shown in the app), each with the tool's name or description in it.
    [
      'HTTPクライアントは無料で、ブラウザ上で動作します。入力した内容がサーバーに送信されることはありません。',
      'HTTPクライアントは無料で、このアプリで動作します。入力した内容は、送信先に指定したアドレスにだけ送られます。',
    ],
    [
      'いいえ。HTTPクライアントはお使いのデバイスのブラウザ内だけで動作し、内容がアップロードされることはありません。初回アクセス後はオフラインでも使えます。',
      '入力したアドレスにだけ送信されます。HTTPクライアントは、各リクエストをこのコンピューターから直接送信します。',
    ],
    [
      'ブラウザからGET・POST・PUT・PATCH・DELETEリクエストを送信。無料・登録不要で、ブラウザ上で動作します。データがサーバーに送信されることはありません。',
      'お使いのコンピューターからGET・POST・PUT・PATCH・DELETEリクエストを送信。無料・登録不要で、このアプリで動作し、リクエストは入力したアドレスにだけ送信されます。',
    ],
    ['は無料で、ブラウザ上で動作します。', 'は無料で、このアプリで動作します。'],
    ['ファイルはデバイス上で処理され', 'ファイルはお使いのコンピューター上で処理され'],
    // Descriptions for search engines (not shown in the app); the second would otherwise name
    // the computer twice.
    ['無料・登録不要で、ブラウザ上で動作します。', '無料・登録不要で、お使いのコンピューター上で動作します。'],
    [
      '無料・登録不要で、ブラウザ上で動作します。ファイルがデバイスの外に出ることはありません。',
      '無料・登録不要で、お使いのコンピューター上で動作するため、ファイルが外部に出ることはありません。',
    ],
    ['ファイルをページにドラッグするか、クリックして', 'ファイルをウィンドウにドラッグするか、クリックして'],
    ['ファイルは端末の外に出ません', 'ファイルはコンピューターの外に出ません'],
    // The same term as everywhere else; 接続なしで avoids saying オフライン twice.
    ['初回アクセス後はオフラインで利用可', 'オフラインライブラリのダウンロード後は接続なしで利用可'],
    // "Open X on Jellykit (https://jellykit.site/...)": the tool's name stands between the two.
    ['Jellykitで', 'Jellykit Desktopで'],
    ['を開きます（{url}）', 'を開きます'],
    ['はお使いのデバイスのブラウザ内だけで動作し', 'はお使いのコンピューター上だけで動作し'],
    ['初回アクセス後はオフラインでも使えます。', 'オフラインライブラリをダウンロードしておけば、ネットに接続していなくても使えます。'],
    ['処理するときのデバイスのメモリです', '処理するときのコンピューターのメモリです'],
    ['iPhone、Android、Mac、Windowsで使えますか？', 'ほかに何かインストールする必要はありますか？'],
    [
      'はい。Chrome、Safari、Edge、Firefoxなど、最新のブラウザであれば使えます。ソフトウェアのインストールは不要です。',
      'いいえ。このコンピューター上のJellykit Desktopで動作するため、ほかにインストールするものはありません。',
    ],
    ['ファイルはお使いのデバイスから直接開かれます', 'ファイルはお使いのコンピューターから直接開かれます'],

    // ---- single tools -----------------------------------------------------------------
    ['ブラウザからGET・POST・PUT・PATCH・DELETEリクエストを送信', 'お使いのコンピューターからGET・POST・PUT・PATCH・DELETEリクエストを送信'],
    // The Browser Info tool reports on the engine the app is built on.
    ['このブラウザの画面・機能・対応状況', '内蔵ブラウザエンジンの画面・機能・対応状況'],
    ['ブラウザ経由でPDFとして出力', '印刷ダイアログからPDFとして出力'],
    // The engine of the app is fixed: it encodes WebM, MP4 and WebP.
    ['WebP画像として書き出し（ブラウザが対応している場合）', 'WebP画像として書き出し'],
    ['このブラウザでエンコードできる範囲で動画を', '動画を'],
    // The engine records the sound of the whole system on Windows only.
    [
      '画面・ウィンドウ・タブをマイクとシステム音声付きで録画',
      { win32: '画面・ウィンドウをマイクとシステム音声付きで録画', darwin: '画面・ウィンドウをマイク音声付きで録画', linux: '画面・ウィンドウをマイク音声付きで録画' },
    ],
  ],
  headline: { site: ['あなたの', 'ブラウザで。'], desktop: ['あなたの', 'デスクトップで。'] },
  titleExtras: [' - 無料オンラインツール（登録不要）', ' - 無料オンラインツール（アップロード不要）', ' - 無料オンラインツール、アップロード不要'],
};
