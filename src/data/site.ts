// Shared navigation + verified-status facts. Nothing here is a live-service claim.
// Primary navigation (the header capsule and the mobile menu). "Join the waitlist" follows these as the button.
export const NAV = [
  { href: '/#scene-06', label: 'How it works' },
  { href: '/explore-plans', label: 'Explore Plans' },
  { href: '/women', label: 'For Her' },
  { href: '/men', label: 'For Him' },
  { href: '/app-preview', label: 'HUMAN App' },
];
// Footer "Explore" list. About and FAQ live here (and on their own pages), no longer in the primary navigation.
export const FOOTER_NAV = [
  { href: '/#scene-06', label: 'How it works' },
  { href: '/explore-plans', label: 'Explore Plans' },
  { href: '/women', label: 'For Her' },
  { href: '/men', label: 'For Him' },
  { href: '/about', label: 'About' },
  { href: '/faq', label: 'FAQ' },
];

// The interactive HUMAN app prototype (V3 — Sunlit), hosted separately and shown on /app-preview inside a sandboxed
// frame. It runs entirely in the visitor's browser on invented example data: it makes no requests of its own beyond
// loading its files, and nothing typed or chosen in it is sent anywhere (audited 2026-12-01). That audit is of the
// build deployed on that date: the frame shows whatever the address serves, so the test APP-LIVE (tests/e2e.mjs,
// run with E2E_LIVE_PROTO=1) compares the live files with the audited ones by checksum. If the address or the
// prototype changes, repeat the audit and update those checksums before publishing.
export const APP_PROTOTYPE_URL = 'https://autonomous-blue-llmsbapm.edgeone.dev/';
// One of the prototype's own pictures. /app-preview fetches it to tell whether the prototype's host is reachable
// and its files are in place (a page cannot look inside a frame from another site).
export const APP_PROTOTYPE_PROBE = 'assets/today-ananya-lt.webp';

export const LEGAL = [
  { href: '/privacy', label: 'Privacy' },
  { href: '/terms', label: 'Terms' },
  { href: '/medical-disclaimer', label: 'Medical disclaimer' },
];

// Official contact addresses (founder-confirmed 2026-11-20). No legal entity, postal address, phone number or
// grievance officer is published: none has been confirmed.
export const CONTACT_EMAIL = 'hello@humanforlife.in'; // general enquiries
export const PRIVACY_EMAIL = 'privacy@humanforlife.in'; // privacy and data-related enquiries

// Waitlist. The investor-facing build runs in DEMONSTRATION mode: the five chapters play in full, nothing typed
// into them leaves the browser, and no request is made. Sending is possible only in a private development build
// that sets BOTH variables below (see docs/HUMAN-HOSTING.md). A hosted investor build must set neither.
//   PUBLIC_WAITLIST_MODE=live        an explicit switch, so an endpoint left in an environment cannot go live by itself
//   PUBLIC_WAITLIST_ENDPOINT=https…  the development endpoint that implements docs/HUMAN-PORTAL.md
const endpoint: string = import.meta.env.PUBLIC_WAITLIST_ENDPOINT ?? '';
export const WAITLIST_LIVE: boolean = import.meta.env.PUBLIC_WAITLIST_MODE === 'live' && endpoint !== '';
export const WAITLIST_ENDPOINT: string = WAITLIST_LIVE ? endpoint : '';

export const STAGES = [
  {
    key: 'test',
    name: 'Test',
    line: 'Relevant testing, considered in context.',
    detail:
      'Planned: testing chosen with professional context rather than a one-size-fits-all panel. What is included is still being developed and will be clinically reviewed.',
  },
  {
    key: 'understand',
    name: 'Understand',
    line: 'Clear explanations of what results mean.',
    detail:
      'Planned: help making results easier to interpret, with appropriate professional context — so a report reads as information, not a wall of numbers.',
  },
  {
    key: 'act',
    name: 'Act',
    line: 'Sensible next steps, with qualified guidance.',
    detail:
      'Planned: a way to agree on appropriate priorities, subject to suitably qualified guidance. Not automated advice.',
  },
  {
    key: 'track',
    name: 'Track',
    line: 'Staying connected to follow-through.',
    detail: 'Planned: a way to stay close to what you decided to do, over weeks and months rather than a single visit.',
  },
  {
    key: 'retest',
    name: 'Retest',
    line: 'Revisiting selected markers when appropriate.',
    detail:
      'Planned: looking again at the indicators that matter for you, when it makes sense for you — not a blanket schedule.',
  },
  {
    key: 'improve',
    name: 'Improve',
    line: 'Learning from what changes over time.',
    detail:
      'Planned: learning from trends and adjusting decisions over time. HUMAN does not promise any particular result.',
  },
];

export const STATES_AND_UTS = [
  // 28 states
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana',
  'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  // 8 union territories
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi (NCT)',
  'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
];
