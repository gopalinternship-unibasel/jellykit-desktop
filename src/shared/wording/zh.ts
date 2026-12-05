import type { LanguageWording } from './types';

/**
 * The desktop wording of the site's Chinese (Simplified) pages. The site says 你; so does the
 * app. Terms, the same everywhere: the app is 本应用 or Jellykit Desktop by name, the computer
 * is 这台电脑 (this computer) or 你的电脑 (your computer), and the saved copy is 离线库 (the
 * offline library). Where a sentence already names the computer, the files 始终留在本地
 * (always stay local) instead of naming it twice.
 */
export const zh: LanguageWording = {
  code: 'zh',
  triggers: [
    '无需注册，无需安装。',
    '浏览器',
    '设备',
    '标签页',
    '首次访问',
    'iPhone',
    '加载完成后',
    '不追踪使用情况',
    '拖到页面上',
    '在 Jellykit 打开',
    '无需注册、没有水印',
    '免费在线工具',
  ],
  phrases: [
    // ---- the home page and the interface strings -----------------------------------------
    // The line under the headline: the app itself is installed, the tools need nothing more.
    ['无需注册，无需安装。', '无需注册，也无需再安装其他软件。'],
    ['Jellykit · 在浏览器中运行', 'Jellykit · 在你的电脑上运行'],
    ['全部直接在浏览器中处理', '全部直接在你的电脑上处理'],
    // The piece after the one above, which already names the computer.
    ['，你的文件永远不会离开这台设备。', '，你的文件始终留在本地。'],
    ['文件不会离开本设备', '文件不会离开这台电脑'],
    ['任何内容都不会离开你的设备。', '任何内容都不会离开你的电脑。'],
    // Recent files and favourites.
    ['只在本浏览器中保存文件名和缩略图。', '只在这台电脑上保存文件名和缩略图。'],
    ['收藏保存在本浏览器中。', '收藏保存在这台电脑上。'],
    // The app counts page views for the site unless that is switched off in its settings.
    ['人工精选，我们不追踪使用情况。', '人工精选。'],
    ['仅由当前标签页读取，不会上传', '仅由本应用读取，不会上传'],
    ['文件由当前标签页读取，并用浏览器 API 处理。', '文件由本应用读取，并在你的电脑上处理。'],
    ['加载完成后，没有网络也能继续使用。', '离线库下载完成后，没有网络也能使用这些工具。'],
    // The page's title and its description for search engines (not shown in the app).
    ['款免费在线工具', '款免费工具'],
    ['全部在浏览器中运行。免费、无需注册，文件永远不会离开你的设备。', '全部在你的电脑上运行。免费、无需注册，文件始终留在本地。'],
    // The category pages' description for search engines.
    ['无需注册，一切都在浏览器中运行。', '无需注册，一切都在你的电脑上运行。'],

    // ---- the texts every tool page carries --------------------------------------------
    // The HTTP Client is the one tool whose own job is to send what is entered to a server:
    // its introduction, its answer to "Is my data sent to a server?" and its description for
    // search engines (not shown in the app). The zh pages do not carry the developer tools'
    // common answer that the English rules correct after it.
    ['HTTP 客户端免费且在浏览器中运行：你输入的内容不会发送到服务器。', 'HTTP 客户端免费且在本应用中运行：你输入的内容只会发送到你指定的地址。'],
    [
      '不会。HTTP 客户端完全在你设备上的浏览器中运行，内容从不上传。首次访问后甚至可以离线使用。',
      '只会发送到你输入的地址。HTTP 客户端会直接从这台电脑发出每个请求。',
    ],
    [
      '在浏览器中发送 GET、POST、PUT、PATCH 和 DELETE 请求。免费、无需注册，在浏览器中运行，数据不会发送到服务器。',
      '从你的电脑发送 GET、POST、PUT、PATCH 和 DELETE 请求。免费、无需注册，在本应用中运行，请求只会发送到你输入的地址。',
    ],
    ['免费且在浏览器中运行：', '免费且在本应用中运行：'],
    ['文件在你的设备上处理', '文件在你的电脑上处理'],
    ['文件永远不会离开你的设备', '文件永远不会离开你的电脑'],
    ['首次访问后可离线使用', '下载离线库后即可离线使用'],
    ['处理超大文件时设备的内存', '处理超大文件时电脑的内存'],
    ['能在 iPhone、安卓、Mac 和 Windows 上使用吗？', '还需要安装其他软件吗？'],
    [
      '可以。它适用于任何现代浏览器，例如 Chrome、Safari、Edge 或 Firefox，无需安装任何软件。',
      '不需要。它在这台电脑上的 Jellykit Desktop 中运行，无需再安装其他软件。',
    ],
    ['完全在你设备上的浏览器中运行', '完全在你的电脑上运行'],
    ['首次访问后甚至可以离线使用。', '下载离线库后，甚至无需联网也能使用。'],
    ['把文件拖到页面上', '把文件拖到窗口中'],
    // "Open X on Jellykit (https://jellykit.site/...). ...": the tool's name stands between the
    // two; what follows the address is one of three steps.
    ['在 Jellykit 打开', '在 Jellykit Desktop 中打开'],
    ['（{url}）。把文件拖到页面上', '。把文件拖到窗口中'],
    ['（{url}）。粘贴或输入内容。完全免费，无需注册、没有水印', '。粘贴或输入内容。完全免费，无需注册、没有水印'],
    ['（{url}）。输入数值或选择设置。完全免费，无需注册、没有水印', '。输入数值或选择设置。完全免费，无需注册、没有水印'],
    ['文件直接从你的设备打开', '文件直接从你的电脑打开'],
    // Descriptions for search engines (not shown in the app); the first would otherwise name
    // the computer twice.
    ['在浏览器中运行，文件不会离开你的设备。', '在你的电脑上运行，文件始终留在本地。'],
    ['在浏览器中运行，数据不会发送到服务器。', '在你的电脑上运行，数据不会发送到服务器。'],

    // ---- single tools ------------------------------------------------------------------------
    ['在浏览器中发送 GET、POST、PUT、PATCH 和 DELETE 请求', '从你的电脑发送 GET、POST、PUT、PATCH 和 DELETE 请求'],
    // The Browser Info tool reports on the engine the app is built on.
    ['当前浏览器的屏幕、功能和能力', '内置浏览器引擎的屏幕、功能和能力'],
    ['通过浏览器把净化后的 HTML 打印为 PDF', '通过打印对话框把净化后的 HTML 打印为 PDF'],
    // The engine of the app is fixed: it encodes WebM, MP4 and WebP.
    ['（浏览器支持时）', ''],
    ['重新编码为当前浏览器支持的 WebM 或 MP4', '重新编码为 WebM 或 MP4'],
    // The app records no tab, and the sound of the whole system on Windows only.
    [
      '录制屏幕、窗口或标签页，可带麦克风和系统声音',
      { win32: '录制屏幕或窗口，可带麦克风和系统声音', darwin: '录制屏幕或窗口，可带麦克风声音', linux: '录制屏幕或窗口，可带麦克风声音' },
    ],
  ],
  headline: { site: ['就在你的', '浏览器。'], desktop: ['就在你的', '桌面上。'] },
  titleExtras: [' - 免费在线工具，无需注册', ' - 免费在线工具，无需上传', ' - 免费在线使用，无需上传'],
};
