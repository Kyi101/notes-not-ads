// The runtime page gate had no test, which is how the Google false positives
// shipped: `accounts.google.com` was excluded in the manifest while
// `myaccount.google.com` and `workspace.google.com` were not, and nothing
// noticed. The live smoke could not catch it either, because those surfaces
// need a login.
//
// The gate is pure hostname + path logic, so it can be answered offline for
// every surface at once. This runs the ACTUAL text of the content modules in a
// vm with a stubbed location, so it cannot drift from what ships.
//
// Two tiers are asserted, and the difference matters:
//   off   - no DOM replacement, request blocking stays on (product/app UIs)
//   none  - extension does nothing at all (money, credentials, private mail)
//   full  - replacement and blocking both active (the product's actual job)
import { readFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// build-content.mjs order, minus src/init.js which is the entry call.
const MODULES = ["shared", "main", "inspector", "scanner", "replacer"];
const body = (
  await Promise.all(
    MODULES.map((name) => readFile(path.join(projectRoot, `src/${name}.js`), "utf8"))
  )
).join("\n");

// The bundler wraps the modules in a function, so the sources may use top-level
// `return`. Reproduce that wrapper and hand the gate symbols back out.
const source = `function __gate(){\n${body}\n__out.isPageAllowed = isPageAllowed;\n__out.isDomReplacementAllowed = isDomReplacementAllowed;\n__out.SENSITIVE_DOMAINS = SENSITIVE_DOMAINS;\n}\n__gate();`;

const sandbox = {
  location: { hostname: "", pathname: "", search: "" },
  document: { body: null, querySelectorAll: () => [] },
  chrome: { runtime: {} },
  console,
  __out: {}
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.runInContext(source, vm.createContext(sandbox));

const gate = sandbox.__out;
for (const name of ["isPageAllowed", "isDomReplacementAllowed"]) {
  if (typeof gate[name] !== "function") {
    throw new Error(`gate symbol missing from the content modules: ${name}`);
  }
}

// The manifest keeps the content script off these hosts entirely, so the gate
// is never consulted there. Mirrored here so the test tells the whole truth.
const manifest = JSON.parse(
  await readFile(path.join(projectRoot, "manifest.json"), "utf8")
);
const seedRules = JSON.parse(
  await readFile(path.join(projectRoot, "rules/rules_1.json"), "utf8")
);
const staticSensitiveRules = seedRules.filter(
  (rule) => rule.action?.type === "allowAllRequests"
);
const manifestExcluded = (manifest.content_scripts || [])
  .flatMap((entry) => entry.exclude_matches || [])
  .map((pattern) => pattern.replace(/^https?:\/\//, "").replace(/\/.*$/, ""));

// The background worker keeps its own copy so the allow rules exist before the
// first request. The two drifting is precisely how a host ends up half
// protected, so require them to be identical.
const backgroundSource = await readFile(path.join(projectRoot, "src/background.js"), "utf8");
const backgroundList = backgroundSource.match(/const SENSITIVE_DNR_DOMAINS = (\[[^\]]*\]);/);
if (!backgroundList) {
  throw new Error("could not read SENSITIVE_DNR_DOMAINS from src/background.js");
}
const dnrDomains = JSON.parse(backgroundList[1].replace(/,(\s*])/, "$1"));
const sharedDomains = gate.SENSITIVE_DOMAINS;
const onlyShared = sharedDomains.filter((d) => !dnrDomains.includes(d));
const onlyBackground = dnrDomains.filter((d) => !sharedDomains.includes(d));

// The worker also mirrors the path and host-word rules, because it has to reach
// the same verdict at navigation time that the content script reaches at
// document_end. Same reason as the domain list: two copies that drift are how a
// surface ends up half protected.
const sharedText = (
  await Promise.all(
    ["shared"].map((name) => readFile(path.join(projectRoot, `src/${name}.js`), "utf8"))
  )
).join("\n");

const gateSource = await readFile(path.join(projectRoot, "src/sensitive-gate.js"), "utf8");

for (const [sharedName, backgroundName] of [
  ["SENSITIVE_HOST_WORDS", "SENSITIVE_DNR_HOST_WORDS"],
  ["SENSITIVE_PATH_RE", "SENSITIVE_DNR_PATH_RE"]
]) {
  const inShared = sharedText.match(new RegExp(`const ${sharedName} =\\s*([\\s\\S]*?);\\n`));
  const inBackground = backgroundSource.match(
    new RegExp(`const ${backgroundName} =\\s*([\\s\\S]*?);\\n`)
  );
  if (!inShared) throw new Error(`src/shared.js no longer defines ${sharedName}`);
  if (!inBackground) throw new Error(`src/background.js no longer defines ${backgroundName}`);
  const normalize = (value) => value.replace(/\s+/g, "");
  if (normalize(inShared[1]) !== normalize(inBackground[1])) {
    console.error(
      `${sharedName} and ${backgroundName} have drifted. The worker decides sensitivity at navigation time and the content script decides it again at document_end; if they disagree, a page is protected by one and not the other.`
    );
    process.exit(1);
  }

  // And the third copy. The document_start gate carries these too, because it
  // has to answer before anything can be imported or asked. Three copies is the
  // price of being early in three different execution contexts; drifting is what
  // makes that price too high.
  const inGate = gateSource.match(new RegExp(`const ${sharedName} =\\s*([\\s\\S]*?);\\n`));
  if (!inGate) {
    throw new Error(`src/sensitive-gate.js no longer defines ${sharedName}`);
  }
  if (inGate[1].replace(/\s+/g, "") !== inShared[1].replace(/\s+/g, "")) {
    console.error(
      `${sharedName} has drifted between src/shared.js and src/sensitive-gate.js. The gate decides at document_start and the content script decides again at document_end; if they disagree, a page is protected by one and not the other.`
    );
    process.exit(1);
  }
}

if (onlyShared.length || onlyBackground.length) {
  console.error("SENSITIVE_DOMAINS and SENSITIVE_DNR_DOMAINS have drifted:\n");
  for (const d of onlyShared) console.error(`  only in src/shared.js:     ${d}`);
  for (const d of onlyBackground) console.error(`  only in src/background.js: ${d}`);
  process.exit(1);
}

const CASES = [
  // --- Google products. Reported by Hlib 2026-08-16: the extension replaced
  // surfaces during Workspace registration and on Google Account itself.
  ["https://myaccount.google.com/", "off", "Google Account home"],
  ["https://myaccount.google.com/personal-info", "off", "Google Account personal info"],
  ["https://myaccount.google.com/data-and-privacy", "off", "Google Account data & privacy"],
  ["https://workspace.google.com/", "off", "Workspace marketing"],
  ["https://workspace.google.com/business/signup/welcome", "off", "Workspace registration"],
  ["https://admin.google.com/ac/home", "off", "Workspace Admin console"],
  ["https://ads.google.com/aw/campaigns", "off", "Google Ads"],
  ["https://analytics.google.com/analytics/web/", "off", "Google Analytics"],
  ["https://console.cloud.google.com/home/dashboard", "off", "Google Cloud console"],
  ["https://news.google.com/", "off", "Google News — replaced its own logo, 2026-08-16"],
  ["https://photos.google.com/", "off", "Google Photos"],
  ["https://meet.google.com/abc-defg-hij", "off", "Google Meet"],
  ["https://gemini.google.com/app", "off", "Gemini"],
  ["https://play.google.com/store/apps", "off", "Play Store"],
  ["https://support.google.com/accounts/answer/1234", "off", "Google Support"],

  // --- Other vendor product surfaces.
  ["https://portal.azure.com/", "off", "Azure portal"],
  ["https://admin.microsoft.com/", "off", "Microsoft 365 admin"],
  ["https://teams.microsoft.com/", "off", "Teams"],
  ["https://outlook.office.com/mail/", "off", "Outlook web"],
  ["https://github.com/Kyi101/notes-not-ads", "off", "GitHub"],
  ["https://chatgpt.com/", "off", "ChatGPT"],
  ["https://platform.openai.com/usage", "off", "OpenAI platform"],
  ["https://claude.ai/chats", "off", "Claude"],
  ["https://console.aws.amazon.com/console/home", "off", "AWS console"],
  // Creative tools and the two reported product surfaces (#32, #33).
  ["https://elevenlabs.io/app/voice-library", "off", "ElevenLabs voice controls, #33"],
  ["https://elevenlabs.io/app/speech-synthesis", "off", "ElevenLabs editor"],
  ["https://www.krea.ai/apps", "off", "Krea tools"],
  ["https://app.runwayml.com/", "off", "Runway editor"],
  ["https://runway.com/", "off", "Runway's current domain"],
  ["https://suno.com/create", "off", "Suno studio"],
  ["https://web.descript.com/", "off", "Descript editor"],
  ["https://gdbrowser.com/u/qalli", "off", "GDBrowser icon kit, #32"],
  ["https://gdbrowser.com/iconkit/", "off", "GDBrowser icon editor"],
  ["https://certmanager.certum.pl/activation/form/csr-creation", "off", "Certum certificate manager, #37"],
  ["https://certmanager.certum.pl.example.net/", "full", "console name as a prefix is not the console host"],
  ["https://elevenlabs.io.example.net/app", "full", "app-name prefix is not the app host"],
  ["https://not-elevenlabs.io/", "full", "app-name suffix needs a domain boundary"],
  ["https://dash.cloudflare.com/", "off", "Cloudflare dash"],
  ["https://app.slack.com/client/T1/C1", "off", "Slack"],
  ["https://admin.shopify.com/store/x/products", "off", "Shopify admin"],
  ["https://acme.atlassian.net/jira/software/projects/X/boards/1", "off", "Jira tenant"],
  ["https://acme.sharepoint.com/sites/team", "off", "SharePoint tenant"],
  ["https://acme.lightning.force.com/lightning/page/home", "off", "Salesforce tenant"],
  ["https://icloud.com/mail", "off", "iCloud"],
  // --- Marketing, analytics, and ad-platform consoles. Reported by Hlib
  // 2026-08-17: the GA dashboard broke; the class is every console whose UI
  // is full of ad-bearing class names.
  ["https://ads.tiktok.com/i18n/dashboard", "off", "TikTok Ads Manager"],
  ["https://ads.pinterest.com/advertiser/1/reporting", "off", "Pinterest Ads"],
  ["https://business.facebook.com/adsmanager", "off", "Meta Ads Manager"],
  ["https://www.instagram.com/ad_tools/", "off", "Instagram ad tools, reached from inside Instagram"],
  ["https://www.instagram.com/ad_tools/insights/1", "off", "Instagram ad tools subpage"],
  ["https://www.instagram.com/", "full", "Instagram feed still carries pushed ads"],
  ["https://www.instagram.com/ad_toolshed/", "full", "path needs a segment boundary"],
  ["https://www.facebook.com/adsmanager/manage/campaigns", "off", "Ads Manager on the main Facebook host"],
  ["https://www.facebook.com/", "full", "Facebook feed still carries pushed ads"],
  // Audit after the Instagram report: consoles on hosts and paths the first
  // pass did not name, each paired with the feed that must keep its cards.
  ["https://www.facebook.com/ads/library/?q=shoes", "off", "Meta Ad Library, whose content is ads"],
  ["https://www.facebook.com/ad_center/", "off", "Meta Ad Center"],
  ["https://www.facebook.com/adsense-tips-group", "full", "path needs a segment boundary"],
  ["https://accountscenter.instagram.com/ad_preferences/", "off", "Meta ad preferences"],
  ["https://library.tiktok.com/ads", "off", "TikTok ad library"],
  ["https://www.tiktok.com/tiktokstudio/analytics", "off", "TikTok Studio"],
  ["https://www.tiktok.com/foryou", "full", "TikTok feed"],
  ["https://analytics.x.com/user/x/home", "off", "X analytics"],
  ["https://x.com/home", "full", "X feed"],
  ["https://business.snapchat.com/", "off", "Snapchat business manager"],
  ["https://sellercentral.amazon.com/cm/campaigns", "off", "Amazon seller campaign manager"],
  ["https://www.amazon.com/dp/B000000000", "full", "Amazon product page"],
  ["https://dashboard.twitch.tv/u/x/monetization/ads", "off", "Twitch ads manager"],
  ["https://www.twitch.tv/directory", "full", "Twitch itself"],
  ["https://www.pinterest.com/business/hub/", "off", "Pinterest business hub"],
  ["https://www.pinterest.com/", "full", "Pinterest feed"],
  ["https://www.quora.com/ads/account/1/manage", "off", "Quora Ads Manager"],
  ["https://www.quora.com/What-is-an-ad", "full", "Quora question"],
  ["https://www.etsy.com/your/shops/me/advertising", "off", "Etsy Ads dashboard"],
  ["https://www.etsy.com/listing/1/x", "full", "Etsy listing"],
  ["https://www.ebay.com/sh/mkt/promoted-listings", "off", "eBay Seller Hub promoted listings"],
  ["https://www.ebay.com/shop/x", "full", "eBay path needs a segment boundary"],
  ["https://desk.thetradedesk.com/app/campaigns", "off", "The Trade Desk"],
  ["https://hq1.appsflyer.com/unified-ltv/dashboard", "off", "AppsFlyer"],
  ["https://www.semrush.com/analytics/advertising/overview", "off", "Semrush advertising research"],
  ["https://blog.example.org/wp-admin/options-general.php?page=ad-inserter.php", "off", "WordPress admin on any host"],
  ["https://blog.example.org/wp-administrator-tips/", "full", "wp-admin needs a segment boundary"],
  ["https://mixpanel.com/project/1/view/1/app/boards", "off", "Mixpanel"],
  ["https://app.amplitude.com/analytics/demo/home", "off", "Amplitude"],
  ["https://backstage.taboola.com/backstage/", "off", "Taboola Backstage"],
  ["https://metrika.yandex.ru/dashboard", "off", "Yandex Metrica"],
  ["https://insights.hotjar.com/sites", "off", "Hotjar"],

  // --- Classifieds. Reported by Hlib 2026-09-03: an OLX item page reached
  // from a ChatGPT deep link had 15 of its own content blocks replaced,
  // including the price and contact-seller box, because on a classifieds site
  // the user's listing IS an ad and the DOM says so. The homepage and the
  // listing grids looked clean, so nothing surfaced until someone followed a
  // link straight to an item.
  ["https://www.olx.ua/uk/", "off", "OLX home"],
  ["https://www.olx.ua/d/uk/obyavlenie/iphone-11-IDxyz.html", "off", "OLX item page — the reported failure"],
  ["https://www.olx.ua/uk/list/q-iphone/", "off", "OLX search"],
  ["https://www.olx.pl/", "off", "OLX Poland shares the frontend"],

  // --- Zero-footprint tier: money, credentials, private mail.
  ["https://mail.proton.me/u/0/inbox", "none", "Proton Mail inbox"],
  ["https://mail.protonmail.com/inbox", "none", "Proton Mail legacy app"],
  ["https://app.fastmail.com/mail/Inbox", "none", "Fastmail inbox"],
  ["https://app.beta.fastmail.com/mail/Inbox", "none", "Fastmail beta inbox"],
  ["https://child.mail.proton.me/", "none", "mail-app subdomain"],
  ["https://proton.me/", "full", "Proton marketing site is outside the mail exclusion"],
  ["https://www.fastmail.com/", "full", "Fastmail marketing site is outside the mail exclusion"],
  ["https://mail.proton.me.example.net/", "full", "mail-name prefix is not the mail app"],
  ["https://not-app.fastmail.com/", "full", "mail-name suffix needs a domain boundary"],
  ["https://vault.bitwarden.com/", "none", "Bitwarden vault"],
  ["https://my.1password.com/vaults", "none", "1Password"],
  ["https://schwab.com/accounts", "none", "Brokerage"],
  ["https://pay.google.com/", "none", "Google Pay"],
  ["https://chase.com/", "none", "Bank — already shipped"],
  ["https://mail.google.com/mail/u/0/", "none", "Gmail — manifest excluded"],
  ["https://drive.google.com/drive/my-drive", "none", "Drive — manifest excluded"],
  ["https://accounts.google.com/signin", "none", "Sign-in — manifest excluded"],
  ["https://www.notion.so/workspace", "none", "Notion — already shipped"],

  // --- Search engines. Their ads answer a query the person typed, so they stay
  // visible and labelled: blocking on, nothing replaced (2026-09-28). A card
  // here used to cover the "Sponsored results" heading and leave the ads.
  ["https://www.google.com/search?q=car+insurance", "off", "Google Search"],
  ["https://www.google.com/search?q=car+insurance&udm=2", "off", "another Google Search tab"],
  ["https://www.google.com.ua/search?q=car+insurance", "off", "Google Search on a ccTLD"],
  ["https://www.google.com/search?q=deepseek+flash+vs+pro+v4&sourceid=chrome&ie=UTF-8&udm=50", "off", "Google AI Mode, as reported in #26"],
  ["https://www.google.com.ua/search?q=x&udm=50", "off", "Google AI Mode on a ccTLD"],
  ["https://www.google.co.uk/maps", "off", "Google Maps on a ccTLD the domain list does not name"],
  ["https://www.bing.com/search?q=car+insurance", "off", "Bing Search"],
  ["https://cn.bing.com/search?q=car+insurance", "off", "Bing on a regional subdomain"],
  ["https://duckduckgo.com/?q=car+insurance", "off", "DuckDuckGo"],
  ["https://html.duckduckgo.com/html/?q=car+insurance", "off", "DuckDuckGo HTML"],
  ["https://search.yahoo.com/search?p=car+insurance", "off", "Yahoo Search"],
  ["https://uk.search.yahoo.com/search?p=car+insurance", "off", "Yahoo Search, regional"],
  ["https://www.ecosia.org/search?q=car+insurance", "off", "Ecosia"],
  ["https://search.brave.com/search?q=car+insurance", "off", "Brave Search"],
  ["https://www.startpage.com/do/search?q=car+insurance", "off", "Startpage"],
  ["https://www.qwant.com/?q=car+insurance", "off", "Qwant"],
  ["https://ya.ru/search/?text=car+insurance", "off", "Yandex on ya.ru"],
  ["https://yandex.ru/search/?text=car+insurance", "off", "Yandex"],
  ["https://yandex.com.tr/search/?text=car+insurance", "off", "Yandex on a two-part TLD"],

  // --- Deliberately still in scope.
  ["https://x.com/home", "full", "X report is unconfirmed; feed ads remain in scope"],
  ["https://twitter.com/example/status/123", "full", "Twitter post is not automatically exempt"],
  ["https://www.msn.com/", "full", "MSN is a portal, not search — its ads are pushed"],
  ["https://www.yahoo.com/", "full", "Yahoo portal — only search.yahoo.com is search"],
  ["https://finance.yahoo.com/", "full", "Yahoo Finance, a live-eval site"],
  ["https://www.tiktok.com/foryou", "full", "consumer TikTok stays in scope — only ads.tiktok.com is a console"],
  ["https://www.pinterest.com/ideas/", "full", "consumer Pinterest stays in scope — only ads.pinterest.com is a console"],

  // --- The product's actual job. If these ever flip, the fix went too far.
  ["https://www.tomsguide.com/", "full", "ad-heavy publisher"],
  ["https://nypost.com/", "full", "ad-heavy publisher"],
  ["https://www.forbes.com/", "full", "ad-heavy publisher"],
  ["https://www.dailymail.co.uk/news/index.html", "full", "ad-heavy publisher"],
  ["https://screenrant.com/", "full", "ad-heavy publisher"],
  ["https://www.espn.com/", "full", "ad-heavy publisher"],

  // --- Path rules must survive the domain additions.
  ["https://shop.example.com/checkout", "none", "checkout path"],
  ["https://shop.example.com/cart", "none", "cart path"],
  ["https://example.com/login", "none", "login path"],
  ["https://example.com/", "full", "ordinary page"]
];

const settings = { enabled: true, disabledDomains: [] };
const failures = [];

for (const [url, expected, label] of CASES) {
  const parsed = new URL(url);
  sandbox.location.hostname = parsed.hostname;
  sandbox.location.pathname = parsed.pathname;
  sandbox.location.search = parsed.search;

  const excludedByManifest = manifestExcluded.includes(parsed.hostname);
  const pageAllowed = excludedByManifest ? false : gate.isPageAllowed(settings);
  const domAllowed = excludedByManifest ? false : gate.isDomReplacementAllowed(settings);

  const actual = !pageAllowed ? "none" : domAllowed ? "full" : "off";

  if (actual !== expected) {
    failures.push({ url, expected, actual, label });
  }

  const staticSensitive = staticSensitiveRules.some((rule) => {
    const domains = rule.condition?.requestDomains || [];
    if (domains.some((domain) =>
      parsed.hostname === domain || parsed.hostname.endsWith(`.${domain}`)
    )) return true;
    const regex = rule.condition?.regexFilter;
    return typeof regex === "string" && new RegExp(regex, "i").test(url);
  });
  if (staticSensitive !== (expected === "none")) {
    failures.push({
      url,
      expected: expected === "none" ? "none" : "full",
      actual: staticSensitive ? "none" : "full",
      label: `${label} — packaged sensitive-navigation profile drift`
    });
  }
}

if (staticSensitiveRules.length !== 6) {
  failures.push({
    url: "rules/rules_1.json",
    expected: "6",
    actual: String(staticSensitiveRules.length),
    label: "packaged sensitive-navigation profile count"
  });
}

if (failures.length) {
  const width = Math.max(...failures.map((f) => f.url.length));
  console.error("Page gate mismatches:\n");
  for (const f of failures) {
    console.error(
      `  ${f.url.padEnd(width)}  expected=${f.expected.padEnd(4)} actual=${f.actual.padEnd(4)}  ${f.label}`
    );
  }
  console.error(`\n${failures.length} of ${CASES.length} page-gate cases failed.`);
  process.exit(1);
}

console.log(`Page gate OK — ${CASES.length} surfaces classified as expected.`);
