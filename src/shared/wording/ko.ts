import type { LanguageWording } from './types';

/**
 * The desktop wording of the site's Korean pages. The site writes the polite 합니다/하세요
 * form and leaves out the pronoun; so does the app. Terms: the app is "이 앱" or Jellykit
 * Desktop, the computer is "내 컴퓨터" (as the site's own 내 작업 공간 and 내 도구) or
 * "이 컴퓨터", and plain "컴퓨터" where the site says plain 기기. The saved copy is "오프라인
 * 라이브러리". Where the site says "인터넷 없이도" for offline use, so does the app.
 */
export const ko: LanguageWording = {
  code: 'ko',
  triggers: [
    '가입도 설치도',
    '브라우저',
    '기기',
    '탭에서',
    '탭 녹화',
    '방문',
    '불러오면',
    '누르면',
    '추적하지 않습니다',
    'iPhone',
    '⌘',
    '페이지로 끌어다',
    'Jellykit에서',
    '여세요 (',
  ],
  phrases: [
    // ---- the home page and the interface strings -----------------------------------------
    // The line under the headline: the app itself is installed, the tools need nothing more.
    ['가입도 설치도 필요 없습니다.', '가입도 필요 없고 따로 설치할 것도 없습니다.'],
    ['Jellykit · 브라우저에서 실행', 'Jellykit · 내 컴퓨터에서 실행'],
    ['모두 브라우저 안에서 바로 처리되며', '모두 내 컴퓨터에서 바로 처리되며'],
    // The piece after the one above, which already names the computer.
    [', 파일은 이 기기 밖으로 나가지 않습니다.', ', 파일은 외부로 나가지 않습니다.'],
    // Nothing leaves (this) device, files never leave the device. A device that is a tool's
    // subject (기기 파악 in the user agent tool, 기기의 전기 요금 in the electricity tool) stays.
    ['기기 밖으로', '컴퓨터 밖으로'],
    // Processed, opened or edited on the device.
    ['기기에서', '컴퓨터에서'],
    // Recent files and favourites.
    ['이 브라우저에 이름과 썸네일만 저장됩니다.', '이 컴퓨터에 이름과 썸네일만 저장됩니다.'],
    [
      '도구의 별을 누르면 여기에 고정됩니다. 즐겨찾기는 이 브라우저에 저장됩니다.',
      '도구의 별을 클릭하면 여기에 고정됩니다. 즐겨찾기는 이 컴퓨터에 저장됩니다.',
    ],
    // The app counts page views for the site unless that is switched off in its settings.
    ['직접 골랐으며, 사용 기록은 추적하지 않습니다.', '직접 골랐습니다.'],
    ['이 탭에서만 읽고 업로드하지 않음', '이 앱에서만 읽고 업로드하지 않음'],
    ['파일은 이 탭에서 읽고 브라우저 API로 처리합니다.', '파일은 이 앱에서 읽고 내 컴퓨터에서 처리합니다.'],
    ['한 번 불러오면 인터넷 없이도 도구가 작동합니다.', '오프라인 라이브러리를 다운로드하면 인터넷 없이도 도구가 작동합니다.'],
    // Keys: the Mac key first on the site; on Windows and Linux Ctrl alone.
    ['⌘V / Ctrl+V를', { win32: 'Ctrl+V를', darwin: null, linux: 'Ctrl+V를' }],
    ['⌘K로 전체 검색하세요.', { win32: 'Ctrl+K로 전체 검색하세요.', darwin: null, linux: 'Ctrl+K로 전체 검색하세요.' }],
    // Descriptions for search engines of the home and category pages (not shown in the
    // window); the home page's would otherwise name the computer twice.
    [
      '도구가 브라우저에서 바로 실행됩니다. 무료, 가입 불필요, 파일은 기기 밖으로 나가지 않습니다.',
      '도구가 내 컴퓨터에서 바로 실행됩니다. 무료, 가입 불필요, 파일은 외부로 나가지 않습니다.',
    ],
    ['가입 없이 모두 브라우저에서 실행됩니다.', '가입 없이 모두 내 컴퓨터에서 실행됩니다.'],
    // The image category's blurb already names the computer, so it is not named twice.
    [
      '이미지를 기기에서 바로 편집, 변환, 최적화하고 다듬으세요. 가입 없이 모두 브라우저에서 실행됩니다.',
      '이미지를 컴퓨터에서 바로 편집, 변환, 최적화하고 다듬으세요. 가입 없이 모두 이 앱에서 실행됩니다.',
    ],

    // ---- what every tool page says ---------------------------------------------------------
    ['첫 방문 후 오프라인에서도 작동', '오프라인 라이브러리 다운로드 후 인터넷 없이도 작동'],
    ['무료이며 브라우저에서 실행됩니다.', '무료이며 이 앱에서 실행됩니다.'],
    ['페이지로 끌어다 놓거나', '창으로 끌어다 놓거나'],
    // "Jellykit에서 {tool}을(를) 여세요 ({url}).": the tool's name stands between the two.
    ['Jellykit에서', 'Jellykit Desktop에서'],
    ['여세요 ({url}).', '여세요.'],
    ['기기의 브라우저 안에서만 실행되므로', '내 컴퓨터에서만 실행되므로'],
    ['처음 방문한 뒤에는 오프라인에서도 작동합니다.', '오프라인 라이브러리를 다운로드하면 인터넷 없이도 작동합니다.'],
    ['기기 메모리가', '컴퓨터 메모리가'],
    ['iPhone, Android, Mac, Windows에서 쓸 수 있나요?', '따로 설치해야 하는 것이 있나요?'],
    [
      '네. Chrome, Safari, Edge, Firefox 같은 최신 브라우저라면 어디서나 작동하며 설치할 것이 없습니다.',
      '아니요. 이 컴퓨터의 Jellykit Desktop에서 실행되므로 따로 설치할 것이 없습니다.',
    ],
    // Descriptions for search engines (not shown in the window), worded like the rest.
    ['가입이 필요 없으며 브라우저에서 실행됩니다.', '가입이 필요 없으며 내 컴퓨터에서 실행됩니다.'],
    // Here the computer is named just before, so it is not named twice.
    [
      '가입이 필요 없으며 브라우저에서 실행됩니다. 파일은 기기 밖으로 나가지 않습니다.',
      '가입이 필요 없으며 내 컴퓨터에서 실행됩니다. 파일은 외부로 나가지 않습니다.',
    ],
    // The PDF Compressor's own description already names the computer.
    [
      '기기에서 PDF 용량 줄이기. 무료이고 가입이 필요 없으며 브라우저에서 실행됩니다. 파일은 기기 밖으로 나가지 않습니다.',
      '컴퓨터에서 PDF 용량 줄이기. 무료이고 가입이 필요 없으며 이 앱에서 실행됩니다. 파일은 외부로 나가지 않습니다.',
    ],

    // ---- the HTTP Client, the one tool that sends what is entered to a server ---------------
    ['브라우저에서 GET, POST, PUT, PATCH, DELETE 요청 보내기', '내 컴퓨터에서 GET, POST, PUT, PATCH, DELETE 요청 보내기'],
    [
      'HTTP 클라이언트은(는) 무료이며 브라우저에서 실행됩니다. 입력한 내용은 서버로 전송되지 않습니다.',
      'HTTP 클라이언트는 무료이며 이 앱에서 실행됩니다. 입력한 내용은 요청을 보내는 주소로만 전송됩니다.',
    ],
    [
      '아니요. HTTP 클라이언트은(는) 기기의 브라우저 안에서만 실행되므로 데이터는 전송되지 않습니다. 처음 방문한 뒤에는 오프라인에서도 작동합니다.',
      '입력한 주소로만 전송됩니다. HTTP 클라이언트는 각 요청을 이 컴퓨터에서 직접 보냅니다.',
    ],
    // Its description for search engines.
    [
      '브라우저에서 GET, POST, PUT, PATCH, DELETE 요청 보내기. 무료이고 가입이 필요 없으며 브라우저에서 실행됩니다. 서버로 전송되는 것은 없습니다.',
      '내 컴퓨터에서 GET, POST, PUT, PATCH, DELETE 요청 보내기. 무료이고 가입이 필요 없으며 이 앱에서 실행되고, 요청은 입력한 주소로만 전송됩니다.',
    ],

    // ---- single tools ------------------------------------------------------------------------
    ['HTML을 브라우저로 PDF 인쇄', 'HTML을 인쇄 대화 상자에서 PDF로 인쇄'],
    // The engine of the app is fixed: it encodes WebM, MP4 and WebP.
    [' (브라우저 지원 시)', ''],
    ['브라우저가 지원하는 대로 영상을', '영상을'],
    // The Browser Info tool reports on the engine the app is built on.
    ['이 브라우저의 화면, 기능, 성능', '내장 브라우저 엔진의 화면, 기능, 성능'],
    // The app records no tab, and the sound of the whole system on Windows only.
    [
      '마이크와 시스템 소리와 함께 화면, 창, 탭 녹화',
      {
        win32: '마이크와 시스템 소리와 함께 화면이나 창 녹화',
        darwin: '마이크 소리와 함께 화면이나 창 녹화',
        linux: '마이크 소리와 함께 화면이나 창 녹화',
      },
    ],
  ],
  headline: { site: ['바로 당신의 ', '브라우저에서.'], desktop: ['바로 당신의 ', '컴퓨터에서.'] },
  titleExtras: [' - 무료 온라인 도구, 가입 없이', ' - 무료 온라인 도구, 업로드 없이', ' - 무료 온라인, 업로드 없이'],
};
