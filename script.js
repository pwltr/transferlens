const LN_VARIABLE_PERCENT = 0.004;
const LN_FIXED_SATS = 4;
const ONCHAIN_DEFAULT_TX_VBYTES = 256;
const ONCHAIN_FEE_RATE_KEY = "halfHourFee";
const BTC_USD_FALLBACK = 75000;
const ONCHAIN_FEE_FALLBACK_USD = 1.0;

const estimatorForm = document.getElementById("estimator-form");
const estimatorResults = document.getElementById("estimator-results");
const estimatorFollowup = document.getElementById("estimator-followup");
const estimatorFollowupSections = document.getElementById("estimator-followup-sections");
const introCopySection = document.getElementById("intro-copy");
const fromCountrySelect = document.getElementById("from_country");
const toCountrySelect = document.getElementById("to_country");

const assumptionsDetails = document.getElementById("assumptions-details");
const sourcesList = document.getElementById("sources-list");
const lastUpdated = document.getElementById("last-updated");
const bitkitLink = document.getElementById("bitkit-link");
const bitcoinHowToModal = document.getElementById("bitcoin-howto-modal");
const bitcoinHowToCloseButton = document.getElementById("bitcoin-howto-close");
let corridorDataById = {};
let sourceDataById = {};
let corridorList = [];
let countryNameByCode = {};
/** @type {Record<string, string>} slug (from country label) -> ISO 3166-1 alpha-3 */
let slugToAlpha3 = {};
/** @type {Record<string, string>} alpha-3 -> slug */
let alpha3ToSlug = {};
let onchainFeeEstimateUsd = null;
let btcPriceUsdEstimate = null;
let liveOverridesByCorridorProvider = {};
const ANALYTICS_ENDPOINT = "/api/analytics";
const analyticsSessionId =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
const defaultPageTitle = document.title;
const metaDescriptionElement = document.querySelector('meta[name="description"]');
const defaultMetaDescription = metaDescriptionElement?.getAttribute("content") || "";
const countryCurrencyCache = {};

function normalizeProviderKey(providerName) {
  return String(providerName || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function getOverrideKey(corridorId, providerName) {
  return `${corridorId}::${normalizeProviderKey(providerName)}`;
}

async function loadLiveOverrides() {
  liveOverridesByCorridorProvider = {};
  try {
    const response = await fetch("./data/live_overrides.json", { cache: "no-store" });
    if (!response.ok) {
      if (response.status !== 404) {
        console.warn("Could not load live_overrides.json:", response.status);
      }
      return;
    }
    const payload = await response.json();
    const overrides = payload?.overrides || [];
    overrides.forEach((entry) => {
      const corridorId = String(entry?.corridor_id || "").trim();
      const providerName = String(entry?.provider_name || "").trim();
      if (!corridorId || !providerName) return;
      liveOverridesByCorridorProvider[getOverrideKey(corridorId, providerName)] = {
        percent: Number(entry.percent),
        fixed: Number(entry.fixed || 0),
        speed: entry.speed || null,
        confidence: entry.confidence || null,
        source_label: entry.source_label || "Live override",
        source_url: entry.source_url || null,
        updated_at: entry.updated_at || null,
      };
    });
  } catch (error) {
    console.warn("Failed parsing live_overrides.json:", error);
  }
}

async function getBtcPriceUsd() {
  if (typeof btcPriceUsdEstimate === "number" && Number.isFinite(btcPriceUsdEstimate)) {
    return btcPriceUsdEstimate;
  }
  try {
    const response = await fetch("https://mempool.space/api/v1/prices", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const usd = Number(data?.USD);
    if (!Number.isFinite(usd) || usd <= 0) {
      throw new Error("Invalid BTC price payload");
    }
    btcPriceUsdEstimate = usd;
    return btcPriceUsdEstimate;
  } catch (error) {
    console.warn("Using fallback BTC/USD estimate:", error);
    btcPriceUsdEstimate = BTC_USD_FALLBACK;
    return btcPriceUsdEstimate;
  }
}

async function getOnchainFeeEstimateUsd() {
  if (typeof onchainFeeEstimateUsd === "number" && Number.isFinite(onchainFeeEstimateUsd)) {
    return onchainFeeEstimateUsd;
  }
  try {
    const response = await fetch("https://mempool.space/api/v1/fees/recommended", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const satPerVbyte = Number(data[ONCHAIN_FEE_RATE_KEY] ?? data.hourFee ?? data.economyFee ?? data.minimumFee);
    if (!Number.isFinite(satPerVbyte) || satPerVbyte <= 0) {
      throw new Error("Invalid fee payload");
    }
    const btcUsd = await getBtcPriceUsd();
    const sats = satPerVbyte * ONCHAIN_DEFAULT_TX_VBYTES;
    const btc = sats / 100_000_000;
    const usd = btc * btcUsd;
    onchainFeeEstimateUsd = Math.max(0.01, usd);
    return onchainFeeEstimateUsd;
  } catch (error) {
    console.warn("Using fallback onchain fee estimate:", error);
    onchainFeeEstimateUsd = ONCHAIN_FEE_FALLBACK_USD;
    return onchainFeeEstimateUsd;
  }
}

function setEstimatorIntroMode(isIntro) {
  if (!estimatorForm) return;
  document.body.classList.toggle("estimator-intro", isIntro);
  if (estimatorFollowup) {
    estimatorFollowup.hidden = isIntro;
  }
  if (estimatorFollowupSections) {
    estimatorFollowupSections.hidden = isIntro;
  }
  if (introCopySection) {
    introCopySection.hidden = !isIntro;
  }
  setBitcoinHowToVisible(false);
  if (isIntro) {
    setDefaultSeoMetadata();
  }
}

function setBitcoinHowToVisible(isVisible) {
  if (!bitcoinHowToModal) return;
  if (typeof bitcoinHowToModal.showModal !== "function") {
    bitcoinHowToModal.hidden = !isVisible;
    return;
  }
  if (isVisible) {
    if (!bitcoinHowToModal.open) bitcoinHowToModal.showModal();
    return;
  }
  if (bitcoinHowToModal.open) bitcoinHowToModal.close();
}

function parseCorridorId(corridorId) {
  const [from, to] = corridorId.split("->");
  return { from, to };
}

function getSelectedCorridorId() {
  return `${fromCountrySelect.value}->${toCountrySelect.value}`;
}

function getCorridorDisplayLabel(corridor) {
  if (!corridor || !corridor.id) return "";
  const parsed = parseCorridorId(corridor.id);
  const generated = `${getCountryName(parsed.from)} -> ${getCountryName(parsed.to)}`;
  if (!corridor.label) return generated;
  if (corridor.label === corridor.id) return generated;
  return corridor.label;
}

function getToCountriesForFrom(fromCountryCode) {
  return corridorList
    .filter((corridor) => parseCorridorId(corridor.id).from === fromCountryCode)
    .map((corridor) => parseCorridorId(corridor.id).to)
    .filter((value, index, array) => array.indexOf(value) === index)
    .sort();
}

function getCountryName(countryCode) {
  if (countryNameByCode[countryCode]) {
    return countryNameByCode[countryCode];
  }
  return new Intl.DisplayNames(["en"], { type: "region" }).of(countryCode) || countryCode;
}

function normalizeCountryName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function getBrowserRegionHintsAlpha2() {
  const localeCandidates = [...(navigator.languages || []), navigator.language].filter(Boolean);
  const regions = new Set();
  localeCandidates.forEach((localeValue) => {
    const locale = String(localeValue).replace(/_/g, "-");
    const parts = locale.split("-");
    parts.forEach((part) => {
      if (/^[a-z]{2}$/i.test(part)) {
        regions.add(part.toUpperCase());
      }
    });
  });
  return [...regions];
}

function inferDefaultFromCountry(fromCountries) {
  if (!fromCountries || fromCountries.length === 0) return "";
  const displayNames = new Intl.DisplayNames(["en"], { type: "region" });
  const byNormalizedName = Object.fromEntries(
    fromCountries.map((code) => [normalizeCountryName(getCountryName(code)), code]),
  );
  const alpha2Hints = getBrowserRegionHintsAlpha2();
  for (const alpha2 of alpha2Hints) {
    const browserCountryName = displayNames.of(alpha2);
    const normalized = normalizeCountryName(browserCountryName);
    if (normalized && byNormalizedName[normalized]) {
      return byNormalizedName[normalized];
    }
  }
  return "";
}

function slugifyCountryLabel(name) {
  if (!name) return "";
  const ascii = name.normalize("NFKD").replace(/\p{Mark}/gu, "");
  return ascii
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function buildSlugMapsFromCorridors() {
  slugToAlpha3 = {};
  alpha3ToSlug = {};
  const codes = new Set();
  corridorList.forEach((corridor) => {
    const parsed = parseCorridorId(corridor.id);
    codes.add(parsed.from);
    codes.add(parsed.to);
  });
  const usedSlugs = new Set();
  [...codes].sort().forEach((code) => {
    const label = getCountryName(code);
    let slug = slugifyCountryLabel(label);
    if (!slug) slug = String(code).toLowerCase();
    if (usedSlugs.has(slug)) slug = `${slug}-${String(code).toLowerCase()}`;
    usedSlugs.add(slug);
    slugToAlpha3[slug] = code;
    alpha3ToSlug[code] = slug;
  });
}

/**
 * When the page is already at /transfer/from-x/to-y, ./script.js resolves under that path,
 * so dirname becomes .../transfer/from-x/ and syncEstimatorUrl would stack another /transfer/...
 * Derive the static app root from the pathname first, then fall back to script location.
 */
function getAppDirFromScript() {
  const pathname = window.location.pathname;
  const corridorRoot = pathname.match(/^(.*)\/transfer\/from-[^/]+\/to-[^/]+\/?$/);
  if (corridorRoot) {
    const prefix = corridorRoot[1];
    if (prefix === "" || prefix === "/") return "/";
    return prefix.endsWith("/") ? prefix : `${prefix}/`;
  }
  const marker = document.querySelector('script[src*="script.js"]');
  if (!marker) return "/";
  const url = new URL(marker.getAttribute("src"), window.location.href);
  let dir = url.pathname.replace(/[^/]+$/, "");
  if (!dir.endsWith("/")) dir = `${dir}/`;
  return dir || "/";
}

/** Collapse duplicated /transfer/from-…/to-… segments; keep mount prefix + last valid corridor path. */
function pathnameWithSingleTransferTail(pathname) {
  const re = /\/transfer\/from-[^/]+\/to-[^/]+/g;
  let last = null;
  let match;
  while ((match = re.exec(pathname)) !== null) {
    last = match;
  }
  if (!last) return pathname;
  const tail = last[0].replace(/\/+$/, "");
  const firstTransfer = pathname.indexOf("/transfer/");
  if (firstTransfer < 0) return pathname;
  const prefix = pathname.slice(0, firstTransfer);
  const fixed = `${prefix}${tail}`;
  return fixed === pathname ? pathname : fixed;
}

function repairCorruptedTransferUrlIfNeeded() {
  const raw = window.location.pathname;
  const fixed = pathnameWithSingleTransferTail(raw);
  if (fixed !== raw) {
    window.history.replaceState(null, "", fixed + window.location.search + window.location.hash);
  }
}

/** Directory URL for the app root (trailing slash unless `/`). */
function getAppHomePath() {
  const dir = getAppDirFromScript();
  if (dir === "/") return "/";
  return dir.replace(/\/+$/, "") + "/";
}

function parseTransferPath(pathname) {
  const m = pathname.match(/\/transfer\/from-([^/]+)\/to-([^/]+)\/?$/);
  if (!m) return null;
  return { fromSlug: decodeURIComponent(m[1]), toSlug: decodeURIComponent(m[2]) };
}

function populateToCountryOptions(fromCountryCode, preferredToCountryCode = "") {
  const availableToCountries = getToCountriesForFrom(fromCountryCode);
  toCountrySelect.innerHTML = "";

  availableToCountries.forEach((countryCode) => {
    const option = document.createElement("option");
    option.value = countryCode;
    option.textContent = getCountryName(countryCode);
    toCountrySelect.appendChild(option);
  });

  if (availableToCountries.length === 0) {
    return;
  }

  if (preferredToCountryCode && availableToCountries.includes(preferredToCountryCode)) {
    toCountrySelect.value = preferredToCountryCode;
  } else {
    toCountrySelect.value = availableToCountries[0];
  }
}

function formatMoney(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(value);
}

async function getLightningFeeEstimateUsd(amountUsd) {
  const btcUsd = await getBtcPriceUsd();
  const fixedUsd = (LN_FIXED_SATS / 100_000_000) * btcUsd;
  const estimated = amountUsd * LN_VARIABLE_PERCENT + fixedUsd;
  return Math.max(0.001, estimated);
}

function setDefaultSeoMetadata() {
  document.title = defaultPageTitle;
  if (metaDescriptionElement && defaultMetaDescription) {
    metaDescriptionElement.setAttribute("content", defaultMetaDescription);
  }
}

function setCorridorSeoMetadata(corridorLabel, amount) {
  const corridorForSeo = String(corridorLabel || "")
    .replace(/\s*->\s*/g, " to ")
    .trim();
  if (!corridorForSeo) {
    setDefaultSeoMetadata();
    return;
  }
  const amountText = Number.isFinite(amount) ? ` for ${formatMoney(amount)}` : "";
  document.title = `TransferLens | ${corridorForSeo} transfer comparison`;
  if (metaDescriptionElement) {
    metaDescriptionElement.setAttribute(
      "content",
      `Compare transfer options ${corridorForSeo}${amountText} using estimated fees, speed insights, and confidence scores on TransferLens.`,
    );
  }
}

function getAmountBand(amount) {
  if (amount < 100) return "<100";
  if (amount < 1000) return "100-999";
  if (amount < 10000) return "1k-9.9k";
  return "10k+";
}

function sanitizeAnalyticsProperties(properties) {
  if (!properties || typeof properties !== "object") return {};
  return Object.fromEntries(
    Object.entries(properties)
      .slice(0, 24)
      .filter(([key]) => /^[a-z0-9_]{1,40}$/i.test(key))
      .map(([key, value]) => {
        if (typeof value === "number") return [key, Number.isFinite(value) ? value : null];
        if (typeof value === "boolean" || value == null) return [key, value];
        return [key, String(value).slice(0, 200)];
      }),
  );
}

function postAnalyticsEvent(payload) {
  const body = JSON.stringify(payload);
  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: "application/json" });
      if (navigator.sendBeacon(ANALYTICS_ENDPOINT, blob)) return;
    }
  } catch (error) {
    console.warn("sendBeacon analytics fallback:", error);
  }
  fetch(ANALYTICS_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  }).catch((error) => {
    console.warn("analytics post failed:", error);
  });
}

function trackEvent(name, properties = {}) {
  if (!name) return;
  const payload = {
    name: String(name),
    properties: sanitizeAnalyticsProperties(properties),
    sent_at: new Date().toISOString(),
    session_id: analyticsSessionId,
    page_path: window.location.pathname,
    page_search: window.location.search,
  };
  console.info("event", payload.name, payload.properties);
  postAnalyticsEvent(payload);
}

function copyCurrentEstimatorUrl() {
  const url = window.location.href;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(url);
  }
  return Promise.reject(new Error("Clipboard API unavailable"));
}

const PROVIDER_LINKS_BY_NAME = {
  wise: "https://wise.com/",
  remitly: "https://www.remitly.com/",
  westernunion: "https://www.westernunion.com/",
  "western union": "https://www.westernunion.com/",
  xe: "https://www.xe.com/",
  paysend: "https://paysend.com/",
  ofx: "https://www.ofx.com/",
  xoom: "https://www.xoom.com/",
  worldremit: "https://www.worldremit.com/",
  ria: "https://www.riamoneytransfer.com/",
  moneygram: "https://www.moneygram.com/",
  transfergo: "https://www.transfergo.com/",
  taptap: "https://www.taptapsend.com/",
};

const PROVIDER_LOGOS_BY_NAME = {
  wise: "./assets/providers/wise.svg",
  moneygram: "./assets/providers/moneygram.svg",
  westernunion: "./assets/providers/westernunion.svg",
  "western union": "./assets/providers/westernunion.svg",
};

function getProviderDestination(providerName) {
  const rawName = String(providerName || "").trim();
  const normalized = rawName.toLowerCase();
  const compact = normalized.replace(/[^a-z0-9]/g, "");
  const direct = PROVIDER_LINKS_BY_NAME[normalized] || PROVIDER_LINKS_BY_NAME[compact];
  if (direct) return direct;
  const q = encodeURIComponent(`${rawName} money transfer`);
  return `https://www.google.com/search?q=${q}`;
}

function getProviderLogoUrl(providerName, providerType) {
  const isBitcoin = String(providerType || "").toLowerCase().includes("bitcoin");
  if (isBitcoin) return "./assets/providers/bitcoin.svg";
  const normalized = String(providerName || "").toLowerCase().trim();
  const compact = normalizeProviderKey(providerName);
  let hostname = "";
  const destination = getProviderDestination(providerName);
  if (destination && !destination.includes("google.com/search")) {
    try {
      hostname = new URL(destination).hostname.replace(/^www\./, "");
    } catch {
      // fall through to local mapping
    }
  }
  if (hostname) return `https://icons.duckduckgo.com/ip3/${hostname}.ico`;
  const local = PROVIDER_LOGOS_BY_NAME[normalized] || PROVIDER_LOGOS_BY_NAME[compact];
  return local || "";
}

function getProviderInitials(providerName, providerType) {
  const isBitcoin = String(providerType || "").toLowerCase().includes("bitcoin");
  if (isBitcoin) return "₿";
  const name = String(providerName || "").trim();
  if (!name) return "?";
  const tokens = name.split(/\s+/).slice(0, 2);
  const initials = tokens.map((token) => token[0]).join("");
  return initials.toUpperCase();
}

function getProviderLogoMarkup(providerName, providerType) {
  const isBitcoin =
    String(providerType || "").toLowerCase().includes("bitcoin") ||
    String(providerName || "").toLowerCase().includes("bitcoin");
  if (isBitcoin) {
    return `
      <span class="provider-logo-shell provider-logo-shell--bitcoin" aria-hidden="true">
        <svg class="provider-logo-bitcoin-svg" viewBox="0 0 64 64" role="presentation" focusable="false">
          <circle cx="32" cy="32" r="31" fill="#f7931a"></circle>
          <path fill="#ffffff" d="M46.103 27.444c.637-4.258-2.605-6.547-7.038-8.074l1.438-5.768-3.511-.875-1.4 5.616a94.84 94.84 0 0 0-2.813-.662l1.41-5.653-3.509-.875-1.439 5.766c-.764-.174-1.514-.346-2.242-.527l.004-.018-4.842-1.209-.934 3.75s2.605.597 2.55.634c1.422.355 1.679 1.296 1.636 2.042l-1.638 6.571c.098.025.225.061.365.117-.117-.029-.242-.061-.371-.092l-2.296 9.205c-.174.432-.615 1.08-1.609.834.035.051-2.552-.637-2.552-.637l-1.743 4.019 4.569 1.139c.85.213 1.683.436 2.503.646l-1.453 5.834 3.507.875 1.439-5.772c.958.26 1.888.5 2.798.726l-1.434 5.745 3.511.875 1.453-5.823c5.987 1.133 10.489.676 12.384-4.739 1.527-4.36-.076-6.875-3.226-8.515 2.294-.529 4.022-2.038 4.483-5.155zm-8.022 11.249c-1.085 4.36-8.426 2.003-10.806 1.412l1.928-7.729c2.38.594 10.012 1.77 8.878 6.317zm1.086-11.312c-.99 3.966-7.1 1.951-9.082 1.457l1.748-7.01c1.982.494 8.365 1.416 7.334 5.553z"></path>
        </svg>
      </span>
    `;
  }
  const logoUrl = getProviderLogoUrl(providerName, providerType);
  const initials = escapeHtml(getProviderInitials(providerName, providerType));
  if (!logoUrl) {
    return `<span class="provider-logo-fallback" aria-hidden="true">${initials}</span>`;
  }
  return `
    <span class="provider-logo-shell" aria-hidden="true">
      <img class="provider-logo-img" src="${escapeHtml(logoUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none';this.nextElementSibling.style.display='inline-flex';">
      <span class="provider-logo-fallback" style="display:none;">${initials}</span>
    </span>
  `;
}

function getSourceType(provider) {
  if (String(provider.type || "").toLowerCase().includes("bitcoin")) return "modeled";
  if (provider.isLiveApi) return "live_api";
  if (provider.isLiveOverride) return "manual_override";
  return "rpw_model";
}

function getSourceBadgeLabel(sourceType) {
  if (sourceType === "live_api") return "LIVE";
  if (sourceType === "manual_override") return "OVERRIDE";
  if (sourceType === "modeled") return "MODELED";
  return "RPW";
}

const COUNTRY_TO_CURRENCY = {
  AFG: "AFN",
  AGO: "AOA",
  ALB: "ALL",
  ARE: "AED",
  ARM: "AMD",
  AUS: "AUD",
  AUT: "EUR",
  BEL: "EUR",
  BGD: "BDT",
  BGR: "BGN",
  BHR: "BHD",
  BIH: "BAM",
  BOL: "BOB",
  BRA: "BRL",
  BWA: "BWP",
  CAN: "CAD",
  CHE: "CHF",
  CHL: "CLP",
  CHN: "CNY",
  CIV: "XOF",
  CMR: "XAF",
  COD: "CDF",
  COL: "COP",
  COM: "KMF",
  CPV: "CVE",
  CRI: "CRC",
  CUB: "CUP",
  CZE: "CZK",
  DEU: "EUR",
  DOM: "DOP",
  DZA: "DZD",
  ECU: "USD",
  EGY: "EGP",
  ERI: "ERN",
  ESP: "EUR",
  ETH: "ETB",
  FJI: "FJD",
  FRA: "EUR",
  GBR: "GBP",
  GHA: "GHS",
  GMB: "GMD",
  GTM: "GTQ",
  GUY: "GYD",
  HND: "HNL",
  HRV: "EUR",
  HTI: "HTG",
  HUN: "HUF",
  IDN: "IDR",
  IND: "INR",
  ISR: "ILS",
  ITA: "EUR",
  JAM: "JMD",
  JOR: "JOD",
  JPN: "JPY",
  KEN: "KES",
  KGZ: "KGS",
  KHM: "KHR",
  KOR: "KRW",
  KSV: "EUR",
  KWT: "KWD",
  LAO: "LAK",
  LBN: "LBP",
  LBR: "LRD",
  LKA: "LKR",
  LSO: "LSL",
  LTU: "EUR",
  MAR: "MAD",
  MDA: "MDL",
  MDG: "MGA",
  MEX: "MXN",
  MKD: "MKD",
  MLI: "XOF",
  MMR: "MMK",
  MOZ: "MZN",
  MWI: "MWK",
  MYS: "MYR",
  NAM: "NAD",
  NGA: "NGN",
  NIC: "NIO",
  NLD: "EUR",
  NOR: "NOK",
  NPL: "NPR",
  NZL: "NZD",
  OMN: "OMR",
  PAK: "PKR",
  PAN: "USD",
  PER: "PEN",
  PHL: "PHP",
  POL: "PLN",
  PRT: "EUR",
  PRY: "PYG",
  PSE: "ILS",
  QAT: "QAR",
  ROU: "RON",
  RWA: "RWF",
  SAU: "SAR",
  SDN: "SDG",
  SEN: "XOF",
  SGP: "SGD",
  SLE: "SLE",
  SLV: "USD",
  SOM: "SOS",
  SRB: "RSD",
  SSD: "SSP",
  SUR: "SRD",
  SWE: "SEK",
  SWZ: "SZL",
  SYR: "SYP",
  TGO: "XOF",
  THA: "THB",
  TJK: "TJS",
  TON: "TOP",
  TUN: "TND",
  TUR: "TRY",
  TZA: "TZS",
  UGA: "UGX",
  UKR: "UAH",
  USA: "USD",
  VNM: "VND",
  VUT: "VUV",
  WSM: "WST",
  YEM: "YER",
  ZAF: "ZAR",
  ZMB: "ZMW",
  ZWE: "ZWG",
};

async function resolveCountryCurrency(countryAlpha3) {
  const code = String(countryAlpha3 || "").toUpperCase();
  if (!code) return "";
  if (countryCurrencyCache[code]) return countryCurrencyCache[code];
  if (COUNTRY_TO_CURRENCY[code]) {
    countryCurrencyCache[code] = COUNTRY_TO_CURRENCY[code];
    return countryCurrencyCache[code];
  }
  try {
    const response = await fetch(`https://restcountries.com/v3.1/alpha/${encodeURIComponent(code)}`);
    if (!response.ok) return "";
    const payload = await response.json();
    const first = Array.isArray(payload) ? payload[0] : payload;
    const currencies = first?.currencies ? Object.keys(first.currencies) : [];
    const resolved = String(currencies[0] || "").toUpperCase();
    if (resolved) {
      countryCurrencyCache[code] = resolved;
      return resolved;
    }
  } catch (error) {
    console.warn("Country currency lookup failed:", code, error);
  }
  return "";
}

async function getWiseLiveQuoteForCorridor(corridorId, amountUsd) {
  const parsed = parseCorridorId(corridorId);
  if (!parsed || parsed.from !== "USA") return null;
  const sourceCurrency = "USD";
  const targetCurrency = await resolveCountryCurrency(parsed.to);
  if (!sourceCurrency || !targetCurrency || sourceCurrency === targetCurrency) return null;
  try {
    const params = new URLSearchParams({
      sourceCurrency,
      targetCurrency,
      amount: String(amountUsd),
    });
    const response = await fetch(`/api/wise-quote?${params.toString()}`);
    if (!response.ok) return null;
    const payload = await response.json();
    if (!Number.isFinite(payload?.feeUsd)) return null;
    return {
      feeUsd: Number(payload.feeUsd),
      sourceLabel: "Wise live quote API",
      sourceUrl: "https://docs.wise.com/api-docs/api-reference/quote",
      updatedAt: payload?.rateTimestamp || new Date().toISOString().slice(0, 10),
      payIn: payload?.payIn || "",
    };
  } catch (error) {
    console.warn("Wise live quote unavailable:", error);
    return null;
  }
}

function renderEstimatorResults(data) {
  const rankingCards = data.rankedProviders
    .map((provider, index) => {
      const topClass = index === 0 ? " ranking-card--top" : "";
      const isBitcoinRail = String(provider.type || "").toLowerCase().includes("bitcoin");
      const interactiveClass = isBitcoinRail ? " ranking-card--bitcoin" : " ranking-card--provider";
      const ctaLabel = isBitcoinRail ? "Show More" : "Check live quote";
      const sourceType = getSourceType(provider);
      const sourceBadge = getSourceBadgeLabel(sourceType);
      const sourceText = provider.sourceLabel || "Unknown";
      const providerLogo = getProviderLogoMarkup(provider.name, provider.type);
      const lowConfidenceNote =
        provider.confidence === "low"
          ? '<p class="ranking-low-confidence-note">Low-confidence estimate for this corridor. Confirm details on provider checkout.</p>'
          : "";
      return `
        <article class="ranking-card${topClass}${interactiveClass}">
          <div class="ranking-card-content">
            <div class="ranking-rank-badge">${index + 1}</div>
            <div class="ranking-card-provider">
              <div class="ranking-provider-header">
                ${providerLogo}
                <p class="ranking-name">${escapeHtml(provider.name)}</p>
              </div>
              <p class="ranking-type">${escapeHtml(provider.type)}</p>
              <p class="ranking-source"><span class="source-badge source-badge--${sourceType}">${sourceBadge}</span> ${escapeHtml(sourceText)}${provider.updatedAt ? ` - ${escapeHtml(provider.updatedAt)}` : ""}</p>
            </div>
            <div class="ranking-card-metrics">
              <div class="ranking-card-metric">
                <span class="metric-label">Estimated fee</span>
                <strong class="ranking-fee">${formatMoney(provider.estimatedFee)}</strong>
              </div>
              <div class="ranking-card-metric">
                <span class="metric-label">Speed</span>
                <strong class="ranking-speed">${escapeHtml(provider.speed)}</strong>
              </div>
            </div>
            ${lowConfidenceNote}
          </div>
          <button type="button" class="provider-cta${isBitcoinRail ? " provider-cta--bitcoin" : ""}" data-provider-name="${escapeHtml(provider.name)}" data-provider-type="${escapeHtml(provider.type)}" data-provider-is-bitcoin="${isBitcoinRail ? "1" : "0"}">${ctaLabel}</button>
        </article>
      `;
    })
    .join("");

  estimatorResults.innerHTML = `
    <div class="ranking-header">
      <button type="button" class="share-link-btn" id="copy-share-link">Copy share link</button>
    </div>

    <p class="ranking-provider-count">Comparing ${data.rankedProviders.length} providers</p>

    <div class="ranking-card-list">
      ${rankingCards}
    </div>
    <section class="data-legend">
      <p class="data-legend-title">Data labels</p>
      <p class="data-legend-items">
        <span class="source-badge source-badge--live_api">LIVE</span>
        <span class="source-badge source-badge--manual_override">OVERRIDE</span>
        <span class="source-badge source-badge--rpw_model">RPW</span>
        <span class="source-badge source-badge--modeled">MODELED</span>
      </p>
      <p class="meta">LIVE = real-time provider quote API. OVERRIDE = manually refreshed estimate. RPW = historical RPW model. MODELED = Bitcoin assumptions.</p>
    </section>
    <p class="meta recommendation"><strong>Note:</strong> Treat these as directional estimates and always confirm on the provider checkout page.</p>
    <p class="meta">Corridor source baseline: <a href="${data.sourceUrl}" target="_blank" rel="noopener noreferrer">${escapeHtml(data.sourceLabel)}</a></p>
    <p class="meta">Corridor data updated: ${escapeHtml(data.assumptionUpdated)}</p>
  `;

  const copyShareLinkButton = document.getElementById("copy-share-link");
  const rankingCardList = estimatorResults.querySelector(".ranking-card-list");
  if (copyShareLinkButton) {
    copyShareLinkButton.addEventListener("click", async () => {
      try {
        await copyCurrentEstimatorUrl();
        copyShareLinkButton.textContent = "Link copied";
        setTimeout(() => {
          copyShareLinkButton.textContent = "Copy share link";
        }, 1500);
      } catch (error) {
        copyShareLinkButton.textContent = "Copy failed";
      }
    });
  }
  if (rankingCardList) {
    rankingCardList.addEventListener("click", (event) => {
      const ctaButton = event.target.closest("button.provider-cta[data-provider-name]");
      if (!ctaButton) return;
      const providerName = ctaButton.getAttribute("data-provider-name") || "Provider";
      const providerType = ctaButton.getAttribute("data-provider-type") || "";
      const isBitcoinFlag = ctaButton.getAttribute("data-provider-is-bitcoin") === "1";
      const isBitcoinName = providerName.toLowerCase().includes("bitcoin");
      const isBitcoin = isBitcoinFlag || isBitcoinName;
      if (isBitcoin) {
        if (bitcoinHowToModal) {
          setBitcoinHowToVisible(true);
        } else {
          updateBitkitLink("estimator_provider_click");
          const destination = bitkitLink ? bitkitLink.href : "https://bitkit.to";
          window.open(destination, "_blank", "noopener,noreferrer");
        }
        trackEvent("provider_row_click", {
          tool: "estimator",
          provider: providerName,
          provider_type: providerType,
          action: bitcoinHowToModal ? "open_bitcoin_modal" : "open_bitkit",
        });
        return;
      }
      const destination = getProviderDestination(providerName);
      window.open(destination, "_blank", "noopener,noreferrer");
      trackEvent("provider_row_click", {
        tool: "estimator",
        provider: providerName,
        provider_type: providerType,
        action: "open_provider_destination",
      });
    });
  }
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text == null ? "" : String(text);
  return div.innerHTML;
}

function debounce(fn, ms) {
  let timeoutId;
  return (...args) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), ms);
  };
}

function readEstimatorParamsFromUrl() {
  const params = new URLSearchParams(window.location.search);
  let from = (params.get("from") || "").trim();
  let to = (params.get("to") || "").trim();
  const pathParts = parseTransferPath(window.location.pathname);
  if (pathParts) {
    const fromCode = slugToAlpha3[pathParts.fromSlug];
    const toCode = slugToAlpha3[pathParts.toSlug];
    if (fromCode) from = fromCode;
    if (toCode) to = toCode;
  }
  return {
    from,
    to,
    amount: (params.get("amount") || "").trim(),
  };
}

function syncEstimatorUrl() {
  if (!fromCountrySelect || !toCountrySelect) return;
  const amountInput = document.getElementById("send_amount_usd");
  const amountParams = new URLSearchParams();
  if (amountInput && amountInput.value !== "") {
    const n = Number(amountInput.value);
    if (Number.isFinite(n)) amountParams.set("amount", String(Math.round(n)));
  }
  const fromCode = fromCountrySelect.value;
  const toCode = toCountrySelect.value;
  const fromSlug = alpha3ToSlug[fromCode];
  const toSlug = alpha3ToSlug[toCode];
  const dir = getAppDirFromScript();
  const amountQs = amountParams.toString();
  let nextUrl;
  if (fromSlug && toSlug) {
    nextUrl = `${dir}transfer/from-${encodeURIComponent(fromSlug)}/to-${encodeURIComponent(toSlug)}${amountQs ? `?${amountQs}` : ""}`;
  } else {
    const legacy = new URLSearchParams();
    if (fromCode) legacy.set("from", fromCode);
    if (toCode) legacy.set("to", toCode);
    if (amountParams.has("amount")) legacy.set("amount", amountParams.get("amount"));
    const l = legacy.toString();
    const home = getAppHomePath();
    nextUrl = l ? `${home}?${l}`.replace(/\/{2,}/g, "/") : home;
  }
  window.history.replaceState(null, "", nextUrl + window.location.hash);
}

function clearEstimatorUrl() {
  window.history.replaceState(null, "", getAppHomePath() + window.location.hash);
}

function applyEstimatorUrlToForm(urlParams) {
  if (!fromCountrySelect || !toCountrySelect) return;
  const fromOptions = [...fromCountrySelect.options].map((o) => o.value);
  if (urlParams.from && fromOptions.includes(urlParams.from)) {
    fromCountrySelect.value = urlParams.from;
    populateToCountryOptions(urlParams.from, urlParams.to);
  }
  const amountInput = document.getElementById("send_amount_usd");
  if (amountInput && urlParams.amount) {
    const n = Number(urlParams.amount);
    if (Number.isFinite(n)) {
      const min = Number(amountInput.min) || 10;
      const max = Number(amountInput.max) || 50000;
      amountInput.value = String(Math.min(max, Math.max(min, n)));
    }
  }
}

function updateBitkitLink(contentTag) {
  if (!bitkitLink) return;
  const url = new URL(bitkitLink.href);
  url.searchParams.set("utm_content", contentTag);
  bitkitLink.href = url.toString();
}

async function loadCorridors() {
  repairCorruptedTransferUrlIfNeeded();

  const [response, _] = await Promise.all([fetch("./data/corridors.json"), loadLiveOverrides()]);
  const data = await response.json();

  sourceDataById = data.sources || {};
  corridorList = data.corridors || [];
  corridorDataById = Object.fromEntries((data.corridors || []).map((corridor) => [corridor.id, corridor]));
  countryNameByCode = {};
  corridorList.forEach((corridor) => {
    const parsed = parseCorridorId(corridor.id);
    if (!corridor.label || !corridor.label.includes("->")) {
      return;
    }
    const [fromName, toName] = corridor.label.split("->").map((value) => value.trim());
    if (fromName) {
      countryNameByCode[parsed.from] = fromName;
    }
    if (toName) {
      countryNameByCode[parsed.to] = toName;
    }
  });

  buildSlugMapsFromCorridors();

  const fromCountries = [...new Set(data.corridors.map((corridor) => parseCorridorId(corridor.id).from))].sort();

  fromCountries.forEach((countryCode) => {
    const option = document.createElement("option");
    option.value = countryCode;
    option.textContent = getCountryName(countryCode);
    fromCountrySelect.appendChild(option);
  });

  if (fromCountries.length > 0) {
    const firstCorridor = data.corridors[0]?.id;
    const hasUsaMexico = Boolean(corridorDataById["USA->MEX"]);
    const preferredFrom = hasUsaMexico ? "USA" : "";
    const preferredTo = hasUsaMexico ? "MEX" : "";
    const inferredFromCountry = inferDefaultFromCountry(fromCountries);
    const defaultFrom = preferredFrom || inferredFromCountry || (firstCorridor ? parseCorridorId(firstCorridor).from : fromCountries[0]);
    if (defaultFrom) {
      const defaultCorridorForFrom = corridorList.find((corridor) => parseCorridorId(corridor.id).from === defaultFrom);
      const defaultTo = preferredTo || (defaultCorridorForFrom ? parseCorridorId(defaultCorridorForFrom.id).to : "");
      fromCountrySelect.value = defaultFrom;
      populateToCountryOptions(defaultFrom, defaultTo);
    } else if (firstCorridor) {
      const first = parseCorridorId(firstCorridor);
      fromCountrySelect.value = first.from;
      populateToCountryOptions(first.from, first.to);
    }
  }

  lastUpdated.textContent = data.last_updated;
  sourcesList.innerHTML = Object.values(sourceDataById)
    .map((source) => `<li><a href="${source.url}" target="_blank" rel="noopener noreferrer">${source.label}</a>${source.note ? ` - ${source.note}` : ""}</li>`)
    .join("");

  if (fromCountrySelect && toCountrySelect) {
    const urlParams = readEstimatorParamsFromUrl();
    const hadEstimatorQuery = !!(urlParams.from || urlParams.to || urlParams.amount);
    setEstimatorIntroMode(!hadEstimatorQuery);
    applyEstimatorUrlToForm(urlParams);
    if (hadEstimatorQuery) {
      syncEstimatorUrl();
      if (
        urlParams.from &&
        urlParams.to &&
        corridorDataById[`${urlParams.from}->${urlParams.to}`] &&
        estimatorForm
      ) {
        await runEstimatorRanking();
      }
    }
  }
}

async function runEstimatorRanking() {
  if (!estimatorForm || !estimatorResults) return;

  const amount = Number(document.getElementById("send_amount_usd").value);
  const corridorId = getSelectedCorridorId();
  const corridor = corridorDataById[corridorId];
  setEstimatorIntroMode(false);
  setBitcoinHowToVisible(false);
  syncEstimatorUrl();

  if (!corridor) {
    estimatorResults.innerHTML = `
      <div class="best-option trend-neutral">
        <p class="label">Pair not available</p>
        <p class="value">This country pair is not in the v1 dataset yet.</p>
      </div>
      <p class="meta">Try another country combination from the supported corridors.</p>
    `;
    return;
  }
  const source = sourceDataById["world_bank_rpwq4_2025"] || {
    label: "Default estimator assumptions",
    url: "https://remittanceprices.worldbank.org/",
  };
  const assumptionUpdated = corridor?.last_updated || lastUpdated.textContent;
  const providerRows = (corridor.providers || []).map((provider) => {
    const override = liveOverridesByCorridorProvider[getOverrideKey(corridorId, provider.name)];
    const resolvedPercent = Number.isFinite(override?.percent) ? override.percent : Number(provider.percent || 0);
    const resolvedFixed = Number.isFinite(override?.fixed) ? override.fixed : Number(provider.fixed || 0);
    const resolvedSpeed = override?.speed || provider.speed || "Unknown";
    const resolvedConfidence = override?.confidence || provider.confidence || "low";
    const sourceMeta = sourceDataById[provider.source_id] || {};
    return {
      name: provider.name,
      type: provider.firm_type || "Provider",
      estimatedFee: amount * resolvedPercent + resolvedFixed,
      speed: resolvedSpeed,
      confidence: resolvedConfidence,
      sourceLabel: override?.source_label || sourceMeta.label || "RPW aggregate",
      sourceUrl: override?.source_url || sourceMeta.url || "",
      updatedAt: override?.updated_at || provider.last_updated || corridor.last_updated || "",
      isLiveOverride: Boolean(override),
      isLiveApi: false,
    };
  });

  const wiseLiveQuote = await getWiseLiveQuoteForCorridor(corridorId, amount);
  if (wiseLiveQuote) {
    const wiseRow = providerRows.find((row) => normalizeProviderKey(row.name) === "wise");
    if (wiseRow) {
      wiseRow.estimatedFee = wiseLiveQuote.feeUsd;
      wiseRow.sourceLabel = wiseLiveQuote.sourceLabel;
      wiseRow.sourceUrl = wiseLiveQuote.sourceUrl;
      wiseRow.updatedAt = wiseLiveQuote.updatedAt;
      wiseRow.isLiveOverride = true;
      wiseRow.isLiveApi = true;
      if (wiseLiveQuote.payIn) {
        wiseRow.type = `${wiseRow.type} (${wiseLiveQuote.payIn.toLowerCase()})`;
      }
      wiseRow.confidence = "high";
    }
  }

  providerRows.push({
    name: "Bitcoin Lightning",
    type: "Bitcoin",
    estimatedFee: await getLightningFeeEstimateUsd(amount),
    speed: "Seconds to minutes",
    confidence: "medium",
    sourceLabel: "Modeled (0.4% + 4 sat)",
    sourceUrl: "https://mempool.space/",
    updatedAt: assumptionUpdated,
    isLiveOverride: false,
    isLiveApi: false,
  });
  const onchainFeeUsd = await getOnchainFeeEstimateUsd();
  providerRows.push({
    name: "Bitcoin Onchain",
    type: "Bitcoin",
    estimatedFee: onchainFeeUsd,
    speed: "10-60+ minutes",
    confidence: "medium",
    sourceLabel: "Mempool fee + BTC price model",
    sourceUrl: "https://mempool.space/",
    updatedAt: assumptionUpdated,
    isLiveOverride: false,
    isLiveApi: false,
  });

  const rankedProviders = providerRows.sort((a, b) => a.estimatedFee - b.estimatedFee);

  renderEstimatorResults({
    corridorLabel: getCorridorDisplayLabel(corridor),
    amount,
    rankedProviders,
    sourceLabel: source.label,
    sourceUrl: source.url,
    assumptionUpdated,
  });
  setCorridorSeoMetadata(getCorridorDisplayLabel(corridor), amount);

  updateBitkitLink("estimator_result");
  trackEvent("estimator_run", {
    tool: "estimator",
    corridor: corridorId,
    amount_band: getAmountBand(amount),
  });
}

if (estimatorForm && estimatorResults) {
  estimatorForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await runEstimatorRanking();
  });
}

function onCountryPairChange() {
  const previouslySelectedTo = toCountrySelect.value;
  populateToCountryOptions(fromCountrySelect.value, previouslySelectedTo);
  syncEstimatorUrl();
  trackEvent("corridor_change", {
    tool: "estimator",
    corridor: getSelectedCorridorId(),
  });
}

if (fromCountrySelect && toCountrySelect) {
  fromCountrySelect.addEventListener("change", onCountryPairChange);
  toCountrySelect.addEventListener("change", onCountryPairChange);
}

const sendAmountInput = document.getElementById("send_amount_usd");
if (sendAmountInput) {
  const debouncedUrlSync = debounce(() => syncEstimatorUrl(), 400);
  sendAmountInput.addEventListener("input", debouncedUrlSync);
  sendAmountInput.addEventListener("change", () => syncEstimatorUrl());
}

if (assumptionsDetails) {
  assumptionsDetails.addEventListener("toggle", () => {
    if (assumptionsDetails.open) {
      trackEvent("assumptions_open");
    }
  });
}

if (bitkitLink) {
  bitkitLink.addEventListener("click", () => {
    trackEvent("bitkit_cta_click");
  });
}

if (bitcoinHowToCloseButton) {
  bitcoinHowToCloseButton.addEventListener("click", () => setBitcoinHowToVisible(false));
}

if (bitcoinHowToModal) {
  bitcoinHowToModal.addEventListener("click", (event) => {
    const dialogRect = bitcoinHowToModal.getBoundingClientRect();
    const clickedOutside =
      event.clientX < dialogRect.left ||
      event.clientX > dialogRect.right ||
      event.clientY < dialogRect.top ||
      event.clientY > dialogRect.bottom;
    if (clickedOutside) setBitcoinHowToVisible(false);
  });
}

trackEvent("payment_advantage_view");
if (estimatorForm || assumptionsDetails || fromCountrySelect || toCountrySelect || sourcesList || lastUpdated) {
  loadCorridors().catch((error) => {
    console.error("Failed to load corridor data:", error);
    if (lastUpdated) {
      lastUpdated.textContent = "Unavailable";
    }
  });
}
