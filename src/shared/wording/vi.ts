import type { LanguageWording } from './types';

/**
 * The desktop wording of the site's Vietnamese pages. The site says bạn; so does the app.
 * Terms: the app is "ứng dụng này" or Jellykit Desktop, the computer is "máy tính của bạn" or
 * "máy tính này", and the saved copy is "thư viện ngoại tuyến" (the offline library). Where the
 * site says "khi không có mạng" for offline use, so does the app. Where a sentence already names
 * the computer, the files "không bao giờ rời khỏi máy" (never leave the machine) instead of
 * naming it twice.
 */
export const vi: LanguageWording = {
  code: 'vi',
  triggers: [
    'Không cần đăng ký, không cần cài đặt.',
    'trình duyệt',
    'thiết bị',
    'tab này',
    'hoặc tab',
    'truy cập đầu',
    'iPhone',
    '⌘',
    'Jellykit (',
    'vào trang',
    'không theo dõi việc',
    'Sau khi tải xong',
    'trực tuyến miễn phí',
  ],
  phrases: [
    // ---- the home page and the interface strings -----------------------------------------
    // The line under the headline: the app itself is installed, the tools need nothing more.
    ['Không cần đăng ký, không cần cài đặt.', 'Không cần đăng ký, không cần cài đặt thêm gì.'],
    ['Jellykit · chạy trong trình duyệt', 'Jellykit · chạy trên máy tính của bạn'],
    ['Tất cả được xử lý ngay trong trình duyệt', 'Tất cả được xử lý ngay trên máy tính của bạn'],
    // The piece after the one above, which already names the computer.
    [', tệp của bạn không bao giờ rời khỏi thiết bị này.', ', tệp của bạn không bao giờ rời khỏi máy.'],
    ['rời khỏi thiết bị này', 'rời khỏi máy tính này'],
    ['rời khỏi thiết bị của bạn', 'rời khỏi máy tính của bạn'],
    // Recent files and favourites.
    ['được lưu, trong trình duyệt này.', 'được lưu, trên máy tính này.'],
    [
      'Chạm vào ngôi sao ở công cụ bất kỳ để giữ nó ở đây. Mục yêu thích được lưu trong trình duyệt này.',
      'Bấm vào ngôi sao ở công cụ bất kỳ để giữ nó ở đây. Mục yêu thích được lưu trên máy tính này.',
    ],
    // The app counts page views for the site unless that is switched off in its settings.
    ['Chọn thủ công, chúng tôi không theo dõi việc sử dụng.', 'Chọn thủ công.'],
    ['Chỉ tab này đọc', 'Chỉ ứng dụng này đọc'],
    ['Tệp được tab này đọc và xử lý bằng API của trình duyệt.', 'Tệp được ứng dụng này đọc và xử lý ngay trên máy tính của bạn.'],
    ['Sau khi tải xong, công cụ vẫn chạy khi không có mạng.', 'Sau khi tải thư viện ngoại tuyến về, công cụ vẫn chạy khi không có mạng.'],
    // Keys: the Mac key first on the site; on Windows and Linux Ctrl alone.
    // "⌘V / Ctrl+V" is left to the English rules, which change it on Windows and Linux: every
    // language writes it alike, so a phrase for it here would land on all of them.
    ['tìm mọi thứ bằng ⌘K', { win32: 'tìm mọi thứ bằng Ctrl+K', darwin: null, linux: 'tìm mọi thứ bằng Ctrl+K' }],
    // The title and the descriptions for search engines of the home and category pages (not
    // shown in the window); the home page's would otherwise name the computer twice.
    ['công cụ trực tuyến miễn phí', 'công cụ miễn phí'],
    [
      'chạy ngay trong trình duyệt. Miễn phí, không cần đăng ký, tệp không bao giờ rời khỏi thiết bị.',
      'chạy ngay trên máy tính của bạn. Miễn phí, không cần đăng ký, tệp không bao giờ rời khỏi máy.',
    ],
    ['Không cần đăng ký: mọi thứ chạy trong trình duyệt.', 'Không cần đăng ký: mọi thứ chạy trên máy tính của bạn.'],
    // The images category's, where the machine is named just before.
    ['ngay trên máy. Không cần đăng ký: mọi thứ chạy trong trình duyệt.', 'ngay trên máy. Không cần đăng ký: mọi thứ chạy trong ứng dụng này.'],

    // ---- what every tool page says ---------------------------------------------------------
    ['Tệp không bao giờ rời khỏi thiết bị', 'Tệp không bao giờ rời khỏi máy tính của bạn'],
    ['Dùng được ngoại tuyến sau lần truy cập đầu', 'Dùng được khi không có mạng, sau khi tải thư viện ngoại tuyến về'],
    ['miễn phí và chạy trong trình duyệt:', 'miễn phí và chạy trong ứng dụng này:'],
    ['tệp được xử lý trên thiết bị của bạn', 'tệp được xử lý trên máy tính của bạn'],
    ['tệp vào trang, hoặc bấm để chọn', 'tệp vào cửa sổ, hoặc bấm để chọn'],
    ['trên Jellykit ({url})', 'trong Jellykit Desktop'],
    ['chạy hoàn toàn trong trình duyệt trên thiết bị của bạn', 'chạy hoàn toàn trên máy tính của bạn'],
    [
      'Sau lần truy cập đầu tiên, công cụ còn dùng được khi ngoại tuyến.',
      'Sau khi tải thư viện ngoại tuyến về, công cụ còn dùng được cả khi không có mạng.',
    ],
    ['bộ nhớ của thiết bị', 'bộ nhớ của máy tính'],
    ['Có dùng được trên iPhone, Android, Mac và Windows không?', 'Tôi có cần cài đặt thêm gì không?'],
    [
      'Có. Công cụ chạy trên mọi trình duyệt hiện đại như Chrome, Safari, Edge hay Firefox, không cần cài đặt gì.',
      'Không. Công cụ chạy trong Jellykit Desktop trên máy tính này, không cần cài đặt thêm gì.',
    ],
    ['Tệp được mở trực tiếp từ thiết bị của bạn.', 'Tệp được mở trực tiếp từ máy tính của bạn.'],
    // Descriptions for search engines (not shown in the window), worded like the rest.
    ['chạy ngay trong trình duyệt:', 'chạy ngay trên máy tính của bạn:'],
    // Here the computer is named just before, so it is not named twice.
    [
      'chạy ngay trong trình duyệt: tệp của bạn không bao giờ rời khỏi thiết bị.',
      'chạy ngay trên máy tính của bạn: tệp của bạn không bao giờ rời khỏi máy.',
    ],

    // ---- the HTTP Client, the one tool that sends what is entered to a server ---------------
    ['Gửi yêu cầu GET, POST, PUT, PATCH và DELETE từ trình duyệt', 'Gửi yêu cầu GET, POST, PUT, PATCH và DELETE từ máy tính của bạn'],
    [
      'HTTP client của Jellykit miễn phí và chạy trong trình duyệt: không có nội dung nào bạn nhập được gửi lên máy chủ.',
      'HTTP client của Jellykit miễn phí và chạy trong ứng dụng này: nội dung bạn nhập chỉ được gửi đến địa chỉ bạn gửi yêu cầu tới.',
    ],
    [
      'Không. HTTP client chạy hoàn toàn trong trình duyệt trên thiết bị của bạn, nên dữ liệu không bao giờ bị gửi đi. Sau lần truy cập đầu tiên, công cụ còn dùng được khi ngoại tuyến.',
      'Chỉ được gửi đến địa chỉ bạn nhập. HTTP client gửi từng yêu cầu trực tiếp từ máy tính này.',
    ],
    // Its description for search engines.
    [
      'Gửi yêu cầu GET, POST, PUT, PATCH và DELETE từ trình duyệt. Miễn phí, không cần đăng ký, chạy ngay trong trình duyệt: không có gì được gửi lên máy chủ.',
      'Gửi yêu cầu GET, POST, PUT, PATCH và DELETE từ máy tính của bạn. Miễn phí, không cần đăng ký, chạy trong ứng dụng này và chỉ gửi yêu cầu đến địa chỉ bạn nhập.',
    ],

    // ---- single tools ------------------------------------------------------------------------
    ['thành PDF qua trình duyệt', 'thành PDF qua hộp thoại in'],
    // The engine of the app is fixed: it encodes WebM, MP4 and WebP.
    [' (nếu trình duyệt hỗ trợ)', ''],
    [' tùy trình duyệt hỗ trợ', ''],
    // The Browser Info tool reports on the engine the app is built on.
    ['khả năng của trình duyệt này', 'khả năng của engine trình duyệt tích hợp'],
    // The app records no tab, and the sound of the whole system on Windows only.
    [
      'Quay màn hình, cửa sổ hoặc tab kèm micro và âm thanh hệ thống',
      {
        win32: 'Quay màn hình hoặc cửa sổ kèm micro và âm thanh hệ thống',
        darwin: 'Quay màn hình hoặc cửa sổ kèm âm thanh micro',
        linux: 'Quay màn hình hoặc cửa sổ kèm âm thanh micro',
      },
    ],
  ],
  headline: { site: ['Ngay trong ', 'trình duyệt.'], desktop: ['Ngay trên ', 'máy tính của bạn.'] },
  titleExtras: [' – miễn phí trực tuyến, không cần đăng ký', ' – miễn phí trực tuyến, không cần tải lên'],
};
