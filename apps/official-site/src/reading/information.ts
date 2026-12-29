type Link = [text: string, href: string]
export type Information = {
  title: string
  lead: string
  sections: {
    heading: string
    text: string
    id?: string
    links?: Link[]
  }[]
}
export type InfoId = 'about' | 'contact' | 'privacy' | 'terms'

const repository = 'https://github.com/flyfish-dev/file-viewer'
const contact: Link = ['admin@flyfish.dev', 'mailto:admin@flyfish.dev']
const adCenter = 'https://myadcenter.google.com/'
const partnerSites = 'https://policies.google.com/technologies/partner-sites'
const vendors = 'https://developers.google.com/third-party-ads/googleads-vendors'
const optOut = 'https://youradchoices.com/control'

export const information: Record<'zh' | 'en', Record<InfoId, Information>> = {
  zh: {
    about: {
      title: '关于 File Viewer',
      lead: '我们做 File Viewer，是想让人点开审批单上的附件，直接在原来的页面里读合同、查报价、看图纸。文件不用先传到另一台服务器转码，也不用为每种格式装一个插件。',
      sections: [
        { heading: '谁在维护', text: 'File Viewer 由 Flyfish 团队和开源社区共同维护。我们在 GitHub 记录问题、发布版本，也把用户反馈里常见的排版、缺字和加载问题整理成预览指南。',
          links: [['项目仓库', repository], ['版本记录', repository + '/releases'], ['联系我们', '/contact/']] },
        { heading: '为什么在浏览器里做预览', text: '打开合同和图纸用的是同一个组件。它会根据文件类型加载需要的解析器。如果项目只能访问内网，可以把脚本、字体和 WebAssembly 模块都部署到自己的站点。',
          links: [['看本地预览原理', '/guides/local-preview/'], ['接入文档', 'https://doc.file-viewer.app/zh/guide/quickstart-web?no_lang_redirect=1']] },
        { heading: '我们怎么写指南', text: '指南里的截图来自在线演示。你可以打开同一份样例，跟着做一遍，再试自己的文件。遇到需要另行核对的细节，我们也会说明，比如怎样验证电子签名、图纸是否引用了外部文件。',
          links: [['预览指南', '/guides/'], ['常见问题', '/faq/']] }
      ]
    },
    contact: {
      title: '联系我们',
      lead: '想知道某种格式能不能打开，直接写信给我们。如果预览和原件不一样，请告诉我们文件类型、用的设备和哪一步出了问题。',
      sections: [
        { heading: '直接写信', text: '使用、隐私和授权方面的问题都可以发到下面的邮箱。咨询接入方式时，请注明框架和组件版本。发送前请删掉密钥、访问令牌和带签名的下载链接。', links: [contact] },
        { heading: '报告预览问题', text: '请写明浏览器版本、操作步骤，以及哪里和预期不同。例如，“第 3 页的表格原本是完整的，从 100% 放大到 125% 后，最后一列不见了。”如果用公开样例就能复现，写出样例名即可，无需上传文件。',
          links: [['在 GitHub 反馈', repository + '/issues'], ['打开演示', 'https://demo.file-viewer.app/?lang=zh-CN']] },
        { heading: '涉及保密文件时', text: '在 GitHub 上提交的问题和附件可能公开。请用虚构数据替换敏感内容，清除批注、修订和元数据。文件无法脱敏时，只在邮件里描述问题，别发原件。企业接入、离线部署或技术支持也可以通过服务页联系我们。',
          links: [['技术支持', 'https://dev.flyfish.group/shop'], ['隐私政策', '/privacy/']] }
      ]
    },
    privacy: {
      title: '隐私政策',
      lead: '这份说明适用于 File Viewer 官网、文档站和在线演示。将组件接入其他系统后，文件如何存储和使用取决于该系统的运营方。',
      sections: [
        { heading: '选择文件和打开链接', text: '在演示页选择本机文件时，预览组件在浏览器中读取文件，无需把原件上传给我们转码。载入页面、示例、字体和解析模块仍会产生网络请求。打开远程链接时，浏览器需要向文件所在的服务器请求内容。请勿将含有凭据的链接粘贴到公开页面。', links: [['查看本地预览的网络请求', '/guides/local-preview/']] },
        { heading: '访问记录与浏览器存储', text: '提供网页和防护服务的主机与网络服务商可能处理 IP 地址、访问时间、请求地址及浏览器信息，用于交付内容、排查故障和防范滥用。本站用浏览器本地存储记住主题和广告选择。您可以在演示页管理最近打开的文件记录，也可以在浏览器中清除该站点的数据。' },
        { heading: '页面里的外部资源', text: '为了显示项目收藏数和产品徽章，首页可能向 GitHub、KittyLaunch 和 SaaSHub 请求数据或图片。对方会收到网络请求中的 IP 地址、浏览器信息等。广告设置不会影响这类请求。预览时，无需把文件发给上述服务商。' },
        { id: 'cookies', heading: 'Google AdSense 与第三方 Cookie', text: '官网和文档站的部分页面使用 Google AdSense。选择允许后，Google 和其他第三方广告商可使用 Cookie、设备标识符、IP 地址和浏览器信息展示广告、衡量效果和防范欺诈。在当地要求允许且已取得必要同意的情况下，Google 及其合作伙伴可以根据您此前访问本站或其他网站的记录，向您展示个性化广告。',
          links: [['Google 如何使用合作伙伴网站的数据', partnerSites + '?hl=zh-CN'], ['Google 认证的第三方广告商目录', vendors + '?hl=zh-Hans']] },
        { heading: '如何更改广告设置', text: '拒绝广告后，您仍可正常阅读。要停止加载广告，请在之前允许广告的站点打开“Cookie 设置”，点“拒绝”。如果 Google 曾单独征求您的同意，您还可以在原页面的“Cookie 设置”里点“打开 Google 隐私设置”，重新选择。官网和文档站分别保存您的选择。您也可以在浏览器里限制或删除 Cookie，在 Google 广告中心关闭个性化广告，或通过下方链接退出其他参与公司的个性化广告服务。',
          links: [['Google 广告中心', adCenter], ['其他广告商的退出选项', optOut], ['文档站', 'https://doc.file-viewer.app/zh/guide/usage?no_lang_redirect=1']] },
        { heading: '联系与数据请求', text: '发送邮件时，我们会收到您的联系方式和主动提供的内容，用于答复和排查问题。请尽量使用脱敏样例。若需查询、更正或删除与您相关的联系记录，请写信注明涉及的站点和大致时间。外部链接和公开问题由相应平台按其政策处理。', links: [contact] }
      ]
    },
    terms: {
      title: '使用条款',
      lead: '本条款适用于 File Viewer 官网、文档和演示服务。安装软件包或交付产品前，请查看所用版本的许可证。',
      sections: [
        { heading: '文件和访问权限', text: '请只打开您有权处理的文件和链接。您保留对文件的权利，并负责遵守适用的保密、版权和数据保护要求。请勿借助本站绕过访问限制、传播恶意文件或干扰他人使用。' },
        { heading: '以原件为准', text: '预览用于阅读和检查。字体、外部资源和浏览器的差异可能影响分页、公式结果、动画和颜色。签署、打印、施工或归档前，请在相应软件中核对原件。仅凭印章图像无法判断数字签名是否有效。', links: [['常见问题', '/faq/']] },
        { heading: '软件授权与服务变化', text: '软件包、第三方组件、样例和商业模块各有适用的许可证或协议。如需重新分发在线样例，请先确认已获得相应授权。本站内容和功能会随版本调整，项目接入请锁定版本并验证关键文件。', links: [['项目仓库', repository], ['商业版', '/commercial/'], ['联系我们', '/contact/']] }
      ]
    }
  },
  en: {
    about: {
      title: 'About File Viewer',
      lead: 'When you review an attachment, you often need just one paragraph or a figure. We built File Viewer so you can open the document on the page you are already using.',
      sections: [
        { heading: 'Who maintains it', text: 'The Flyfish team and open source contributors maintain File Viewer. We track issues and publish release notes on GitHub. We write guides based on questions about page layout, missing characters and files that fail to open.',
          links: [['Source on GitHub', repository], ['Release notes', repository + '/releases'], ['Contact us', '/en/contact/']] },
        { heading: 'Why run the viewer in a browser?', text: 'A single project folder might contain a contract, a price list and a floor plan. The component loads a reader for the file you open. Teams on a private network can host the scripts, fonts and WebAssembly modules with their application.',
          links: [['Local preview explained', '/en/guides/local-preview/'], ['Integration guide', 'https://doc.file-viewer.app/guide/quickstart-web?no_lang_redirect=1']] },
        { heading: 'How we write the guides', text: 'Each format walkthrough uses a public demo file. You can repeat the steps, compare the screenshot and then try your own file. We flag details you should check separately, such as the validity of a signature or an external reference in a drawing.',
          links: [['Preview guides', '/en/guides/'], ['Frequently asked questions', '/en/faq/']] }
      ]
    },
    contact: {
      title: 'Contact us',
      lead: 'If a file looks different in the viewer, tell us what you opened, which device you used and when the difference first appeared.',
      sections: [
        { heading: 'Email the team', text: 'For product, privacy and licensing questions, use the address below. For integration help, include your framework and package versions. Remove secrets, tokens and signed download links before sending.', links: [contact] },
        { heading: 'Report a preview issue', text: 'Include your browser version, steps to reproduce, expected result and what you saw. For example, “On page 3 the last column disappears when I zoom from 100% to 125%.” If you can reproduce the problem with a public sample, just tell us its name. You don’t need to attach your file.',
          links: [['GitHub issues', repository + '/issues'], ['Open the demo', 'https://demo.file-viewer.app/?lang=en-US']] },
        { heading: 'Keep private documents private', text: 'Issues and attachments on GitHub may be public. Try dummy data and remove comments, tracked changes and metadata. If you cannot safely share a sample, describe the problem by email first. For enterprise integration or offline deployment, see our support page.',
          links: [['Technical support', 'https://dev.flyfish.group/shop'], ['Privacy policy', '/en/privacy/']] }
      ]
    },
    privacy: {
      title: 'Privacy policy',
      lead: 'This policy covers the File Viewer website, documentation and online demo. If another service embeds the component, its operator decides how that service handles your files.',
      sections: [
        { heading: 'Local files and remote links', text: 'When you select a local file in the demo, the preview component reads it in the browser. It does not need to send the original to us for conversion. Loading the page, samples, fonts and rendering modules still makes network requests. Opening a remote link requests the file from its host. Keep private access links out of public pages.', links: [['Inspect the network traffic', '/en/guides/local-preview/']] },
        { heading: 'Access logs and browser storage', text: 'Our hosting and network providers may process IP addresses, request times, URLs and browser information to deliver pages, troubleshoot problems and prevent abuse. We use local storage to remember your theme and advertising choice. You can manage recent items in the demo or clear site data in your browser.' },
        { heading: 'Third-party resources on the page', text: 'The homepage may request the repository star count from GitHub and badges from KittyLaunch and SaaSHub. These services receive request details such as your IP address and browser information. These requests are separate from advertising preferences and do not require your documents.' },
        { id: 'cookies', heading: 'Google AdSense and third-party cookies', text: 'Some pages on the website and documentation site use Google AdSense. If you allow ads, Google and other third-party vendors may use cookies, device identifiers, IP addresses and browser information to serve and measure ads and prevent fraud. Where permitted and with the required consent, Google and its partners may personalise ads based on your previous visits to this or other websites.',
          links: [['How Google uses data from partner sites', partnerSites + '?hl=en'], ['Third-party vendors certified by Google', vendors + '?hl=en']] },
        { heading: 'How to change your ad preferences', text: 'You can decline ads and keep reading. To stop loading ads, open Cookie settings on the site where you allowed them and choose Decline. If Google asked for your consent separately, you can also choose Open Google privacy settings on that page to change your answer. The main site and the documentation site remember your choices separately. Your browser can restrict or delete cookies. You can disable personalised Google ads in My Ad Center or opt out with other participating companies below.',
          links: [['My Ad Center', adCenter], ['Other ad providers’ opt-out choices', optOut], ['Documentation site', 'https://doc.file-viewer.app/guide/usage?no_lang_redirect=1']] },
        { heading: 'Contact and data requests', text: 'We use your email address and the information you send to answer questions and investigate problems. Please share only sanitised examples. To ask about access, corrections or deletion of correspondence, contact us with the relevant site and approximate date. External sites and public issue trackers have their own policies.', links: [contact] }
      ]
    },
    terms: {
      title: 'Terms of use',
      lead: 'These terms cover the File Viewer website, documentation and demo. Check the licence of each package and version before using it in a product.',
      sections: [
        { heading: 'Files and access', text: 'Open only files and links you are authorised to use. You retain your rights to your documents and remain responsible for confidentiality, copyright and data protection. Do not circumvent access controls, distribute malicious files or disrupt the service.' },
        { heading: 'Verify the original', text: 'Fonts, linked files and browser support can affect page breaks, formula results, animations and colours. Check the original in its own application before signing, printing, starting construction or archiving a document. A visible stamp alone cannot prove that a signature is valid.', links: [['Frequently asked questions', '/en/faq/']] },
        { heading: 'Software licences and updates', text: 'Packages, third-party dependencies, sample files and commercial modules have their own licences or agreements. Viewing a sample does not grant redistribution rights. Features and content may change with each version. Pin dependencies and check critical files before upgrading.', links: [['Project repository', repository], ['Commercial edition', '/en/commercial/'], ['Contact us', '/en/contact/']] }
      ]
    }
  }
}
