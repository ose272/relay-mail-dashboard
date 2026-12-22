# Sendar — React + TypeScript frontend

A responsive frontend reconstruction of the Sendar email workspace based on the connected Figma design file.

This is an isolated source package for the Sendar UI. The repository's existing API-backed app and production build path remain unchanged; this package is intentionally not wired to that deployment until backend integration is complete.

## Requirements
- Node.js 20+
- npm 10+

## Install, run and build
```bash
npm install
npm run dev
npm run build
npm run preview
```

The app starts at `/`. The marketing site links to authentication. The application is available under `/app/*`.
The isolated mobile loading-hero preview is available at `/m/loading-hero`; it is not connected to the app startup or authentication flow.

## Main routes
| Area | Route |
|---|---|
| Marketing homepage | `/` |
| Sign in / create account | `/auth/sign-in`, `/auth/create-account` |
| Overview | `/app/overview` |
| Inbox | `/app/inbox` |
| Contacts | `/app/contacts` |
| Drafts | `/app/drafts` |
| Connected accounts | `/app/accounts` |
| Campaigns | `/app/sending` |
| Analytics | `/app/analytics` |
| Notifications | `/app/notifications` |
| Settings | `/app/settings/profile` |
| Compose | `/app/compose` |
| Mobile loading-hero preview | `/m/loading-hero` |

Additional frame routes and catalog templates are declared in `src/data/screens.ts`. The app uses a shared sidebar/topbar shell for desktop and a responsive single-column layout on mobile. Use the route list in `src/data/screens.ts` as the in-app coverage catalogue.

## Coverage and implementation status
The Figma connector successfully enumerated 9 pages and 437 top-level frames. `src/data/screens.ts` records 115 exact frame IDs with routes, but those records are an inventory, not proof of a dedicated or pixel-faithful implementation for every frame. Many routes share components and inferred behavior. The UI kit page is consolidated into shared tokens and primitives.

Pages 08 and 09 now have all 311 original frame IDs, names, device modes and status labels in `src/data/figma-catalog-frames.json`. `src/data/screens.ts` generates stable routes from those source records. Populated and dark-mode frames reuse their matching feature views; other status and prototype frames use shared, device-aware renderers. Exact frame-by-frame visual parity and the Figma prototype transition graph still need review.

| Figma page | Frames | Local mapping | Status |
|---|---:|---|---|
| 01 Public website | 20 | marketing, auth, legal, onboarding | Frame IDs/routes recorded; shared implementation, not frame-by-frame verified |
| 02 Desktop application | 25 | overview, inbox, contacts, drafts, accounts, compose and dialogs | Frame IDs/routes recorded; shared implementation, not frame-by-frame verified |
| 03 Mobile application | 29 | responsive mobile product/auth routes | Frame IDs/routes recorded; several routes share responsive desktop components |
| 04 Campaign and sending design-only module | 18 | campaign builder and lifecycle states | Frame IDs/routes recorded; shared implementation, not frame-by-frame verified |
| 05 Analytics | 5 | analytics dashboard and filters | Frame IDs/routes recorded; shared implementation, not frame-by-frame verified |
| 06 Settings and notifications | 18 | settings subsections, notifications and confirmation states | Frame IDs/routes recorded; shared implementation, not frame-by-frame verified |
| 07 UI kit and design tokens | 11 | CSS variables and shared UI primitives | Consolidated; no separate routes |
| 08 Prototype flows | 70 | source-backed prototype routes | Exact frame IDs/names mapped; identifiable flows reuse product surfaces; transition graph outstanding |
| 09 Empty/loading/error state library | 241 | source-backed state routes | Exact frame IDs/names mapped; populated/dark states reuse product surfaces; remaining states use responsive status panels; per-frame visual review outstanding |

## Shared components and design system
- `Shell`: desktop sidebar and topbar, plus a phone status bar, workspace header and bottom navigation for mobile Figma routes.
- `MarketingHome`: responsive public homepage intended to follow Figma frame `4:1485`; includes a sticky section-navigation header, connected-mailbox hero, unified-inbox preview, benefits, steps, trust, pricing, FAQ and footer. The inbox preview is illustrative, and this implementation has not been pixel-compared to Figma; account CTAs route to the existing auth screens.
- `MobileLoadingHero`: standalone mobile loading animation preview using the supplied Sendar logo. Integrate it into the native/app startup lifecycle separately; it currently has no backend or auth behavior.
- `AppPages`: dashboard, inbox, contacts, drafts, mailboxes, sending, analytics, notifications, settings and compose.
- `StateScreen`: shared responsive renderer for the 311 exact prototype and status frames in `src/data/figma-catalog-frames.json`; populated and dark-mode frames render their mapped feature surface.
- `PublicPages`: authentication, legal and onboarding.
- `src/styles.css`: consolidated colors, spacing, typography, borders, shadows and responsive breakpoints.
- Figma foundation tokens confirmed from the design: primary `#2855f9`, text `#17233d`, muted `#65728a`, background `#f6f8fc`, surface `#ffffff`, border `#e5eaf2`, success `#147a56`, warning `#986212`, danger `#be3f46`, purple `#7656c6`.

## Fixtures and API integration boundary
`src/data/fixtures.ts` contains local sample contacts, conversations, campaigns and mailboxes. Replace these imports with API hooks/services. Suggested boundaries:
- `mailboxes`: OAuth connection, provider health, send quotas and sync status.
- `messages`: paginated inbox, thread details, reply/send status and draft persistence.
- `contacts`: search, import/export, create/update and deduplication.
- `campaigns`: campaign CRUD, audience selection, sender rotation, schedule, tracking and delivery lifecycle.
- `analytics`: aggregated send/open/click/reply metrics.

No real email is sent and no provider OAuth is performed by this frontend. Buttons and forms demonstrate local UI behavior only; connect them to authenticated backend endpoints before production use.

The sign-up form and Google buttons emit a bubbling, cancelable `maildash:auth-request` event. Sign-up details are `{ action: "sign-up", email, password, setStatus }`; Google details are `{ action: "google", intent: "sign-in" | "sign-up", setStatus }`. If no integration listener cancels the event, the UI shows an explicit not-connected status.

## Interactions implemented / assumptions
- Sidebar navigation, mobile sidebar drawer, theme toggle, inbox search/selection, contacts search, add-contact modal, mailbox provider selection, campaign stepper, local save feedback and compose forms.
- Fixtures are illustrative and should be replaced by live API responses.
- Campaign send, mailbox OAuth, email reply delivery, account deletion, tracking and notification delivery are intentionally not connected to external services.
- Where the original prototype edge graph was not available in the local manifest, navigation is inferred from screen labels and conventional workspace behavior.

## Visual verification limitations
Figma reference screenshots were rendered through the connector for overview desktop (`4:463`), inbox desktop (`4:556`), sending desktop (`4:4513`), analytics desktop (`4:3402`), overview mobile (`4:13038`), homepage (`4:1485`) and overview loading (`4:16481`). The temporary Figma PNG URLs could not be downloaded and are not persisted. Browser smoke checks have been performed, but no rendered screenshots are stored in the repository and no pixel-difference comparison has been completed.

## Build verification
`npm run build` and `npm run test:routes` pass after importing the exact prototype/state records. The route check verifies 115 core frame records and 311 exact prototype/state records. Browser smoke checks cover the source-backed state route; pixel-difference review against every Figma frame remains outstanding.

The temporary Figma screenshot URLs could not be downloaded, so no pixel-difference comparison against the original designs was performed.

### Nested Figma hierarchy inspection
The connector metadata included nested frame/instance hierarchy for each page. XML node totals (including each page's top-level frames) were: Public website 154 frames / 66 instances; Desktop application 476 / 252; Mobile application 317 / 296; Campaign and sending 450 / 304; Analytics 288 / 97; Settings and notifications 570 / 294; UI kit 39 / 12; Prototype flows 1,116 / 730; Empty/loading/error library 4,193 / 2,845. The frame totals here count nested frame nodes, not unique top-level screens.

## Hosted integration

Run `npm run frontend:build` from the repository root to build the authenticated workspace and the Sendar sign-in entry into `.pages-release`. The hosted workspace uses the existing API-backed dashboard for overview, inbox and replies, leads, mailboxes, sending, notifications and settings. Direct desktop and mobile Sendar links for those areas go through the existing session middleware. Run the package development command to open the standalone prototype.

For OAuth environment configuration and the Google Cloud redirect URI, see [Google sign-in](docs/GOOGLE_SIGN_IN.md).
