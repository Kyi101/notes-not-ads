# Changelog

## 1.0.7 — 2026-12-07

- Fix a replaced slot shrinking to a small grey stub that held only the close
  button. Undoing the extension's own hiding also removed the page's
  `display:block` from the standard AdSense `<ins>` element, so the slot
  measured 0x0. The page's inline display is now put back, and a slot that is
  still inline keeps the size it was measured at.
- Leave Proton Mail and Fastmail alone entirely, as Gmail already is: no cards
  and no request blocking on `mail.proton.me`, `mail.protonmail.com`,
  `app.fastmail.com` and `app.beta.fastmail.com`.
- Stop placing cards in Certum's certificate manager, where a notice banner was
  replaced (#37), and inside ad and seller consoles, where the ads on screen
  are the user's own campaigns and listings: Instagram ad tools, Facebook Ads
  Manager, Ad Library and Ad Center, TikTok Studio, Pinterest's business hub,
  Quora Ads, Etsy's shop manager, eBay Seller Hub, WordPress.com advertising,
  `/wp-admin` on any site, and further console hosts and ad-tech vendor sites.
  Network blocking remains active.
- Refresh the network rules from EasyList. About 11,000 of the 28,800 generated
  rules had gone stale since September and are replaced with current ones; the
  packaged total stays at 29,000. Two scripts the old snapshot still allowed,
  JW Player's Google ad plugin and Yahoo's native-ads loader, are blocked
  again, following upstream.

## 1.0.6 — 2026-10-05

- Protect ElevenLabs controls (#33), GDBrowser profiles and icon tools (#32),
  and the Krea, Runway, Suno and Descript app families from generic replacement.
  Network blocking remains active.
- Stop treating encoded image bytes, preview blobs, URL paths, queries and
  credentials as ad-network evidence. Preserve native/ARIA controls, editable
  regions, and wrappers whose custom controls appear after 200 descendants.
- Avoid repeating a neighbouring note when a card arrives in a later scan,
  while keeping existing cards stable.
- Recognise issue-form titles with no added summary, and report blank/error
  pages as failed diagnoses instead of clean false-positive captures.

## 1.0.5 — 2026-09

- Search engines are left alone. On Google Search the card covered the
  "Sponsored results" heading and none of the ads under it, which removed the
  one sign that those results were ads. An ad on a search engine answers
  something you searched for, so it now stays visible and labelled. Google on
  every country domain, Bing, DuckDuckGo, Yahoo Search, Yandex, Ecosia, Brave
  Search, Startpage and Qwant get no cards; network blocking stays on.
- The first report came from Google's AI Mode, where a card covered the opening
  of an answer (#26, reported by @ilyafefelov).
- Google's own products on country domains, such as Maps on google.co.uk, are
  now left alone the way they already were on google.com.
- Checkout, payment and sign-in pages reached through an address with a
  username in it, such as `https://user@shop.example/checkout`, are now
  recognised by the packaged rules before the page starts loading, like any
  other checkout address. The rules used to miss that form, so blocking could
  stay on for the start of a page where the extension promises to do nothing
  (#20, fixed by @ilyafefelov in #25).

## 1.0.4 — 2026-09

Closes the remaining findings from a private security review by @ilyafefelov,
who also contributed the hardening that replaced the first attempt at two of
them.

- The pages where the extension promises to do nothing — banks, checkouts,
  sign-in routes — are now recognised from the address itself, by rules packaged
  with the extension. Previously that decision was made after the page had begun
  loading, so a checkout page could lose a stylesheet or script before the
  extension got out of the way. The packaged rules apply before the first
  request is made.
- The exemption a sensitive page receives no longer follows the tab elsewhere.
  Visiting a bank and then an ordinary site in the same tab used to leave that
  tab unblocked until the new page finished loading.
- Removes 27 packaged rules whose only effect was to permit advertising on named
  publishers. These came from filter-list exceptions that exist to keep sites
  working, but some of them keep a site working by letting its ads through.
  Exceptions covering the scripts that lay out ad slots are kept, because
  blocking those breaks a page's layout without blocking an ad; they are now a
  reviewed, frozen list rather than a pattern match.
- A player that refuses to resume after an ad fails to load may now stop on some
  video sites. That is a deliberate tradeoff rather than an oversight: no case
  was found where serving the ad was necessary, and permitting one in case a
  player copes badly is not something an ad blocker should ship.
- Adds a small script that runs at the start of every page load to make the
  first point possible. It reads the address and does nothing else.

No new permissions. Details will be published with the security advisory.

## 1.0.3 — 2026-09

Stops the extension replacing the content of classifieds listings.

- A bare `ad` or `ads` token in an element's id, class or `data-testid` is no
  longer enough on its own to replace a container. It now needs a second signal:
  a creative from an ad host, a slot caption, a standard creative size, a
  script-written iframe, an explicit `data-ad`, an unambiguous wrapper above it,
  or an empty container — the shape a slot takes once the creative is blocked.
  `advert`, `adsbygoogle`, `dfp`, `doubleclick` and the rest are unchanged.
- On a classifieds site the user's own listing is an ad and the markup says so.
  An OLX item page had its photo gallery, spec table, description, footer bar,
  price-and-contact-seller box and every similar-listing tile replaced. The
  homepage and search grids were unaffected, so this only appeared when someone
  opened an item directly.
- OLX is additionally on the list of domains where nothing in the page is
  replaced. Request blocking there is unchanged.
- Measured against the 21-site regression track: one slot lost, on Bleacher
  Report, and it may be run-to-run ad variance.

Adds a one-click way to report a wrongly replaced page.

- New **Report a wrongly replaced page** button in the popup. It counts every
  card on the page, groups identical ones into a single line, copies the result,
  and opens the GitHub issue form for you to paste into. There was
  a one-click report for missed ads but none for false positives, which are the
  worse of the two.
- Turning the extension off for a site now asks whether something was replaced
  that should not have been. That is the moment someone is looking at the
  evidence, and previously it was where they left silently.
- Nothing is transmitted by the extension, and the link it opens carries no
  page data. The report travels on the clipboard only, and the page URL in it is
  cut back to origin plus path with the title left out.

Makes the missed-ad report say what to do next.

- The report overlay offered "Copy report" beside a click that had already
  copied, which read as a step you had missed, and nothing said what the copy
  was for. It now shows no action until you pick something, then offers **Open
  the issue form** as the obvious next step, with **Copy** behind it.
- Missed-ad reports get the same one-press route to the issue form as false
  positives. Previously only one of the two did.
- **Copy this site's reports** is now reachable from the report overlay. It used
  to show a count of saved reports while offering no way to retrieve them —
  those lived behind Advanced, in the diagnostic inspector.
- That export covers the current site only. Saved reports are one list across
  every site, and each carries its own page address, so an unscoped copy would
  have put a slice of your browsing history on the clipboard on its way to a
  public issue. The diagnostic inspector still exports everything.

Safety fixes from a private security review by @ilyafefelov.

- An element can conceal its contents from the checks that keep this extension
  away from sign-in and payment controls. Those elements, and containers holding
  one, are no longer replaced. Elements that identify themselves as ad slots are
  unaffected, and a 21-site regression run found no ad slot lost.
- The exception that switches the extension off for a request on a sensitive
  page named eight resource types while the packaged rules can block ten, so a
  stylesheet could still be blocked on a page the extension promises not to
  touch. The two lists are now compared by a test that fails if they diverge.

Full details will be published with the security advisory.

Contributed fixes, from external proposals.

- `npm run check` works on a Windows checkout. With `core.autocrlf=true` every
  line carries a trailing carriage return, which the cosmetic-seed lint rejected
  outright — so the command CONTRIBUTING requires before a pull request failed
  on line 3 of a clean clone. The content builder had the same bug and would
  have written a bundle with trailing whitespace on every line. Thanks to
  @ilyafefelov for the report.
- Note fields and their Remove buttons have proper accessible names. Placeholder
  text is a hint, not a name: with several notes saved, a screen reader could not
  tell one field from another, and every Remove button announced the same thing.
  Also @ilyafefelov.
- New `npm run release:verify`, which refuses to package from an uncommitted
  tree or a stale generated bundle, runs the gates and browser smoke, then
  prints the revision and the archive's SHA-256. Also @ilyafefelov.

## 1.0.2 — 2026-08

Makes request blocking reliable when another filtering extension is already
installed.

- Keeps the combined packaged DNR rules at 29,000: Chrome's guaranteed 30,000
  static-rule allowance, with 1,000 reserved for per-site and per-tab session
  rules. The previous 57,104-rule build could be refused as a whole when the
  browser-wide overflow pool was already occupied, leaving blocking silently
  disabled.
- Ranks EasyList rules using hosts observed by this project's live evals and
  broader web prevalence. The unmeasured tail is spread deterministically
  across the list instead of cut at an alphabetical boundary.
- Treats each host's blocks and scoped exceptions as one dependency group, so
  shrinking can drop a block safely but can never keep it after dropping the
  exception that prevents site breakage.
- A full 25-site before/after eval found no measurable loss: every per-site
  card, slot, suspect, caption, health, and policy metric was unchanged, and
  the dedicated AdBlock Tester score remained 97/100.

## 1.0.1 — 2026-08

Fixes the extension breaking the dashboards of the services it blocks.

- Whole-host block rules for services that also have a product console —
  Google Analytics, Sentry, Mixpanel, Amplitude, Hotjar, the TikTok and
  Pinterest ad managers, and two dozen more — now block third-party requests
  only. The console's own pages work again; tracking hits sent from other
  sites stay blocked. Verified against Chrome's own rule matcher across 48
  consoles, with regression cases proving the third-party blocking is intact.
- Scoped allow rules carve consoles out of the generated EasyList ruleset,
  including the AdMob console's calls to its API on a different domain.
- Note replacement is additionally disabled on those console domains, since
  dashboard UIs are full of ad-related class names that read as ad evidence.

## 1.0.0 — 2026-08

First public release.

- Blocks common ad and tracker requests with packaged Manifest V3
  `declarativeNetRequest` static rules: a hand-curated seed set plus a generated
  set derived from EasyList, kept under the MV3 rule cap.
- Finds likely ad and clutter containers left in the page and replaces each with
  a flat card carrying one of up to five notes the user wrote. With no notes
  saved, the surfaces are removed and the page closes over them instead.
- Conservative safety model: whole domains where the extension does nothing at
  all, product and app surfaces where request blocking stays on but nothing in
  the page is replaced, and in-page guards that keep it out of navigation,
  headers, footers, forms, comments, article bodies, editors, and menus.
- Supports a subset of standard cosmetic filter syntax. Procedural filters,
  scriptlets, and anti-adblock countermeasures are out of scope.
- A YouTube-specific layer removes ad entries from the player's own data.
- Local missed-ad reporting and a page inspector. Reports are saved locally and
  never uploaded.
- No accounts, analytics, telemetry, remote rules, or remotely hosted code.
