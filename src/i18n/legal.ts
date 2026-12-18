export const LEGAL_PAGE_IDS = ['about', 'contact', 'privacy', 'terms'] as const;
export type LegalPageId = (typeof LEGAL_PAGE_IDS)[number];

/** A section body: a string renders one paragraph; an array renders one list. */
export type LegalBlock = string | string[];

export interface LegalSection {
  id: string;
  title: string;
  blocks: LegalBlock[];
}

export interface LegalPageCopy {
  metaTitle: string;
  metaDescription: string;
  kicker: string;
  title: string;
  lead: string;
  updated: string;
  sections: LegalSection[];
}

/** Match a normalized (trailing-slash-stripped) English pathname to a legal page. */
const LEGAL_PATH_RE = new RegExp(`^/(${LEGAL_PAGE_IDS.join('|')})$`);

export function legalPageFromPath(pathname: string): LegalPageId | null {
  const id = pathname.match(LEGAL_PATH_RE)?.[1];
  return (id as LegalPageId | undefined) ?? null;
}

export const SUPPORT_EMAIL = 'support@svglo.com';
export const REPO_URL = 'https://github.com/xuziyang/svglo';

const englishPages: Record<LegalPageId, LegalPageCopy> = {
  about: {
    metaTitle: 'About SVGlo | Free browser-based image to SVG converter',
    metaDescription:
      'Learn who maintains SVGlo, how the browser-based image to SVG converter works, and why images never leave your device.',
    kicker: 'About',
    title: 'A small, local-first vector tool',
    lead:
      'SVGlo is a free image-to-SVG converter that runs entirely in your browser. It exists to make a routine design task fast, private, and free of account walls.',
    updated: 'Last updated: 19 October 2026',
    sections: [
      {
        id: 'what',
        title: 'What SVGlo does',
        blocks: [
          'SVGlo converts PNG, JPG, JPEG, WebP, GIF, and BMP images into clean SVG paths, and it converts SVG artwork back into JPG or PNG. All processing happens on your device through WebAssembly and Canvas; there is no upload endpoint, no image storage, and no account.',
          'The site is maintained by the SVGlo contributors. The project is open source under the MIT license, and the converter is built on the visioncortex VTracer tracing engine.',
        ],
      },
      {
        id: 'why',
        title: 'Why it is built this way',
        blocks: [
          'Most online converters upload your file to a server, process it there, and keep it for some retention period. That is a poor fit for unreleased logos, client artwork, or anything under NDA. Local processing removes that trade-off: the conversion is just as capable, and the file never leaves the machine.',
          'The tool is funded by unobtrusive advertising and by nothing else. There are no paid tiers, no watermarks, and no conversion caps. Ad placements, when present, are clearly labelled and never overlap the converter or its controls.',
        ],
      },
      {
        id: 'contact',
        title: 'Getting in touch',
        blocks: [
          `Questions, bug reports, and licensing enquiries are welcome at ${SUPPORT_EMAIL}. You can also read the source or open an issue on GitHub at ${REPO_URL}.`,
        ],
      },
    ],
  },
  contact: {
    metaTitle: 'Contact SVGlo | Support and feedback',
    metaDescription:
      'Contact the SVGlo team by email for support, bug reports, privacy requests, or licensing questions.',
    kicker: 'Contact',
    title: 'Talk to the SVGlo team',
    lead:
      'Send a message about a conversion problem, a privacy request, a bug report, or anything else related to the site.',
    updated: 'Last updated: 19 October 2026',
    sections: [
      {
        id: 'email',
        title: 'Email',
        blocks: [
          `Write to ${SUPPORT_EMAIL}. We aim to reply within a few business days.`,
        ],
      },
      {
        id: 'include',
        title: 'What to include',
        blocks: [
          [
            'The page address and browser you were using.',
            'The image format and approximate dimensions, if the problem is conversion-related.',
            'The preset and settings you selected, and what you expected to see instead.',
          ],
          'Please do not attach confidential artwork. SVGlo never receives your images, and email attachments are stored by the mail provider.',
        ],
      },
      {
        id: 'privacy-requests',
        title: 'Privacy requests',
        blocks: [
          `To ask a question about data handling, or to request deletion of analytics data associated with your visit, email ${SUPPORT_EMAIL} with the subject line "Privacy request". See the privacy policy for the full description of what is collected.`,
        ],
      },
    ],
  },
  privacy: {
    metaTitle: 'Privacy Policy | SVGlo',
    metaDescription:
      'How SVGlo handles images, analytics cookies, and advertising data. Images are processed locally and never uploaded.',
    kicker: 'Privacy',
    title: 'Privacy Policy',
    lead:
      'SVGlo is built around a simple rule: your images stay on your device. This page explains the small amount of data the site does handle, and the choices you have.',
    updated: 'Last updated: 21 October 2026',
    sections: [
      {
        id: 'images',
        title: 'Images and converted files',
        blocks: [
          'Images you select, paste, or drop are decoded and vectorized inside your browser. SVGlo has no upload endpoint, does not store your images or results, and does not keep conversion history. Closing the tab discards the working copy.',
          'Downloads are generated on your device from the SVG markup produced locally. Nothing about the image is sent to SVGlo or to a third party.',
        ],
      },
      {
        id: 'analytics',
        title: 'Analytics',
        blocks: [
          'With your consent, SVGlo uses Google Analytics 4 to understand aggregate site usage, such as which pages are visited and whether the converter completes successfully. Google Analytics may set cookies such as _ga and _ga_4ZEZRGHH7R and collect your IP address, approximate location, device and browser information, and interaction events.',
          'Analytics storage is off by default. When you first visit, a banner asks for one combined choice: "Accept all" allows Google Analytics cookies, while "Reject all" keeps Google Analytics from storing or reading analytics cookies. You can change your choice at any time with the "Cookie settings" link in the footer.',
          'Google processes this data as described at https://policies.google.com/technologies/partner-sites. You can opt out of Google Analytics across all sites with the Google Analytics opt-out browser add-on.',
        ],
      },
      {
        id: 'advertising',
        title: 'Advertising',
        blocks: [
          'SVGlo may display advertising through Google AdSense. When ads are shown, Google and its partners may use cookies, web beacons, IP addresses, and other identifiers to serve and measure ads, including personalized ads based on your prior visits to this and other websites.',
          'The cookie banner collects this choice before any advertising cookie is set, using Google Consent Mode. "Accept all" enables advertising cookies and personalized ads; "Reject all" keeps advertising cookies off, in which case Google may still serve cookie-free limited ads. You can change the choice anytime with the "Cookie settings" link in the footer, manage personalized advertising at https://adssettings.google.com, and opt out of participating vendors at https://www.aboutads.info.',
        ],
      },
      {
        id: 'third-parties',
        title: 'Service providers',
        blocks: [
          'The site is served by Cloudflare, which processes request metadata such as IP address and user agent to deliver content and protect against abuse. Cloudflare Web Analytics may collect aggregate performance data without cookies.',
          'Google Analytics and Google AdSense are provided by Google LLC. Their handling of data is governed by Google\'s privacy policy at https://policies.google.com/privacy.',
        ],
      },
      {
        id: 'cookies',
        title: 'Cookies and local storage',
        blocks: [
          'SVGlo stores your cookie choice (analytics and advertising) in your browser\'s local storage under the key svglo-analytics-consent. That value stays on your device and is not transmitted.',
          'Analytics and advertising cookies are only set after you consent, except where a cookie is strictly necessary to deliver the page or to record your consent.',
        ],
      },
      {
        id: 'rights',
        title: 'Your rights',
        blocks: [
          'Depending on where you live, you may have the right to access, correct, delete, or restrict processing of personal data, and to object to processing or withdraw consent. Because SVGlo does not hold images or accounts, most requests concern analytics data.',
          `To exercise a right, or to ask a question about this policy, email ${SUPPORT_EMAIL}. You can also use the "Cookie settings" link in the footer to withdraw analytics consent immediately.`,
        ],
      },
      {
        id: 'children',
        title: 'Children',
        blocks: [
          'SVGlo is a general-audience tool and is not directed at children under 13. The site does not knowingly collect personal information from children.',
        ],
      },
      {
        id: 'changes',
        title: 'Changes to this policy',
        blocks: [
          'This policy may be updated when the site changes, for example when advertising is enabled. Material changes will be reflected by the "Last updated" date at the top of this page.',
        ],
      },
    ],
  },
  terms: {
    metaTitle: 'Terms of Use | SVGlo',
    metaDescription:
      'The terms that apply when you use SVGlo, including acceptable use, intellectual property, and disclaimers.',
    kicker: 'Terms',
    title: 'Terms of Use',
    lead:
      'These terms apply to your use of SVGlo. By using the site, you agree to them.',
    updated: 'Last updated: 19 October 2026',
    sections: [
      {
        id: 'service',
        title: 'The service',
        blocks: [
          'SVGlo is a free, browser-based image and SVG conversion tool. It is provided as-is, without a service-level guarantee. Features may change, and the site may be unavailable during maintenance or outages.',
          'No account is required. Conversion runs locally, so availability depends on your browser supporting JavaScript, Canvas, and WebAssembly.',
        ],
      },
      {
        id: 'acceptable-use',
        title: 'Acceptable use',
        blocks: [
          'You may use SVGlo for personal and commercial projects. You are responsible for the files you convert and for having the rights to use them.',
          'Do not use the site to process unlawful material, to infringe copyright or trademarks, to distribute malware, or to attempt to disrupt or overload the service.',
        ],
      },
      {
        id: 'ip',
        title: 'Intellectual property',
        blocks: [
          'You keep all rights to your images and to the files you create. SVGlo claims no ownership over your content.',
          'The SVGlo site, its branding, and its source code are protected by copyright and released under the MIT license where applicable. The converter uses the visioncortex VTracer engine, which is distributed under the MIT or Apache-2.0 license.',
        ],
      },
      {
        id: 'disclaimer',
        title: 'Disclaimer',
        blocks: [
          'SVGlo is provided "as is" and "as available", without warranties of any kind, express or implied, including fitness for a particular purpose. Vectorization is lossy by nature; review output before using it in production.',
          'To the maximum extent permitted by law, the SVGlo contributors are not liable for indirect, incidental, or consequential damages arising from use of the site.',
        ],
      },
      {
        id: 'changes',
        title: 'Changes',
        blocks: [
          `These terms may be updated from time to time. The current version is always published on this page. Questions can be sent to ${SUPPORT_EMAIL}.`,
        ],
      },
    ],
  },
};

export const legalPages: Record<LegalPageId, LegalPageCopy> = englishPages;
