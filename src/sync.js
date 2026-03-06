/**
 * PropertyFinder → monday.com Daily Sync
 * Maguire & Co — Third Party Listings / Marketing
 * 
 * Searches PropertyFinder for commercial listings across target locations
 * and pushes new ones to monday.com board 5092775798
 */

const Anthropic = require("@anthropic-ai/sdk");
const https = require("https");
const fs = require("fs");
const path = require("path");

// ─── CONFIG ─────────────────────────────────────────────────────────────────

const MONDAY_BOARD_ID = 5092775798;
const MONDAY_API_URL = "https://api.monday.com/v2";
const SEEN_LISTINGS_FILE = path.join(__dirname, "../logs/seen_listings.json");
const LOG_FILE = path.join(__dirname, "../logs/sync.log");

const MONDAY_COLUMN_IDS = {
  portal:       "color_mm16pqga",
  listingType:  "color_mm1658gz",
  location:     "text_mm16jath",
  price:        "numeric_mm165vs3",
  bua:          "numeric_mm164s94",
  pricePerSqft: "numeric_mm16nfzd",
  agent:        "text_mm16khks",
  agency:       "text_mm16rpzg",
  url:          "link_mm16x7zb",
  dateListed:   "date_mm16mnxq",
  lastSynced:   "date_mm164k10",
  spec:         "text_mm169vc",
};

const MONDAY_GROUPS = {
  "Jebel Ali Free Zone": "group_mm16vat5",
  "Dubai Investment Park": "group_mm16g894",
  "Dubai South": "group_mm16q73n",
  "Technology Park": "group_mm16kt86",
};

const SEARCH_CONFIGS = [
  { type: "buy",  locationLabel: "Jebel Ali Free Zone",   searchTerms: "commercial warehouse industrial JAFZA Jebel Ali Free Zone for sale" },
  { type: "rent", locationLabel: "Jebel Ali Free Zone",   searchTerms: "commercial warehouse industrial JAFZA Jebel Ali Free Zone for rent" },
  { type: "buy",  locationLabel: "Dubai Investment Park",  searchTerms: "commercial warehouse industrial Dubai Investment Park DIP for sale" },
  { type: "rent", locationLabel: "Dubai Investment Park",  searchTerms: "commercial warehouse industrial Dubai Investment Park DIP for rent" },
  { type: "buy",  locationLabel: "Dubai South",            searchTerms: "commercial warehouse industrial Dubai South DWC for sale" },
  { type: "rent", locationLabel: "Dubai South",            searchTerms: "commercial warehouse industrial Dubai South DWC for rent" },
  { type: "buy",  locationLabel: "Technology Park",        searchTerms: "commercial Dubai Technology Park for sale" },
  { type: "rent", locationLabel: "Technology Park",        searchTerms: "commercial Dubai Technology Park for rent" },
];

// ─── LOGGING ─────────────────────────────────────────────────────────────────

function log(msg, level = "INFO") {
  const line = `[${new Date().toISOString()}] [${level}] ${msg}`;
  console.log(line);
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    fs.appendFileSync(LOG_FILE, line + "\n");
  } catch {}
}

// ─── SEEN LISTINGS (deduplication) ──────────────────────────────────────────

function loadSeen() {
  try {
    if (fs.existsSync(SEEN_LISTINGS_FILE)) {
      return new Set(JSON.parse(fs.readFileSync(SEEN_LISTINGS_FILE, "utf8")));
    }
  } catch {}
  return new Set();
}

function saveSeen(seen) {
  fs.mkdirSync(path.dirname(SEEN_LISTINGS_FILE), { recursive: true });
  fs.writeFileSync(SEEN_LISTINGS_FILE, JSON.stringify([...seen]));
}

function listingKey(listing) {
  return listing.url || `${listing.title}__${listing.price}__${listing.bua_sqft}`;
}

// ─── FETCH LISTINGS VIA ANTHROPIC + WEB SEARCH ──────────────────────────────

async function fetchListings(config) {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  const prompt = `Search propertyfinder.ae for the NEWEST commercial property listings.
Search for: ${config.searchTerms}

Return ONLY a raw JSON array (no markdown, no explanation) of up to 15 listings.
Each object must have these exact fields:
- title: string
- price: number (AED, annual if rent, null if not found)
- bua_sqft: number or null
- location: string (specific area/zone)
- agent_name: string or null
- agency_name: string or null  
- url: string (full propertyfinder.ae listing URL)
- date_listed: string (YYYY-MM-DD, estimate today if unknown)
- property_type: string (Warehouse, Office, Factory, Labour Camp, etc.)

Only include listings from propertyfinder.ae. Only include commercial properties.
ONLY return the JSON array.`;

  const response = await client.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 1000,
    tools: [{ type: "web_search_20250305", name: "web_search" }],
    messages: [{ role: "user", content: prompt }],
  });

  let text = "";
  for (const block of response.content) {
    if (block.type === "text") text += block.text;
  }

  const match = text.match(/\[[\s\S]*?\]/);
  if (!match) return [];

  try {
    const listings = JSON.parse(match[0]);
    return Array.isArray(listings) ? listings : [];
  } catch {
    log(`JSON parse error for ${config.locationLabel} ${config.type}`, "WARN");
    return [];
  }
}

// ─── PUSH TO MONDAY ──────────────────────────────────────────────────────────

function mondayRequest(query, variables = {}) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ query, variables });
    const req = https.request(
      {
        hostname: "api.monday.com",
        path: "/v2",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${process.env.MONDAY_API_KEY}`,
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try {
            const parsed = JSON.parse(data);
            if (parsed.errors) reject(new Error(JSON.stringify(parsed.errors)));
            else resolve(parsed.data);
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

async function pushToMonday(listing, config) {
  const today = new Date().toISOString().split("T")[0];

  const groupId =
    Object.entries(MONDAY_GROUPS).find(([k]) =>
      config.locationLabel.includes(k)
    )?.[1] || "group_mm16vat5";

  const pricePerSqft =
    listing.bua_sqft && listing.price
      ? Math.round(listing.price / listing.bua_sqft)
      : null;

  const columnValues = {
    [MONDAY_COLUMN_IDS.portal]:       { label: "PropertyFinder" },
    [MONDAY_COLUMN_IDS.listingType]:  { label: config.type === "buy" ? "For Sale" : "For Rent" },
    [MONDAY_COLUMN_IDS.location]:     listing.location || config.locationLabel,
    [MONDAY_COLUMN_IDS.agent]:        listing.agent_name || "",
    [MONDAY_COLUMN_IDS.agency]:       listing.agency_name || "",
    [MONDAY_COLUMN_IDS.spec]:         listing.property_type || "",
    [MONDAY_COLUMN_IDS.lastSynced]:   { date: today },
  };

  if (listing.price)        columnValues[MONDAY_COLUMN_IDS.price]       = listing.price;
  if (listing.bua_sqft)     columnValues[MONDAY_COLUMN_IDS.bua]         = listing.bua_sqft;
  if (pricePerSqft)         columnValues[MONDAY_COLUMN_IDS.pricePerSqft]= pricePerSqft;
  if (listing.url)          columnValues[MONDAY_COLUMN_IDS.url]         = { url: listing.url, text: "View Listing" };
  if (listing.date_listed)  columnValues[MONDAY_COLUMN_IDS.dateListed]  = { date: listing.date_listed };

  const mutation = `
    mutation($boardId: ID!, $groupId: String!, $itemName: String!, $columnValues: JSON!) {
      create_item(
        board_id: $boardId
        group_id: $groupId
        item_name: $itemName
        column_values: $columnValues
      ) { id name }
    }`;

  const result = await mondayRequest(mutation, {
    boardId: String(MONDAY_BOARD_ID),
    groupId,
    itemName: listing.title || "Untitled Listing",
    columnValues: JSON.stringify(columnValues),
  });

  return result?.create_item;
}

// ─── MAIN SYNC LOOP ──────────────────────────────────────────────────────────

async function runSync() {
  log("═══════════════════════════════════════");
  log("PropertyFinder Sync — Starting");
  log("═══════════════════════════════════════");

  if (!process.env.ANTHROPIC_API_KEY) {
    log("Missing ANTHROPIC_API_KEY", "ERROR");
    process.exit(1);
  }
  if (!process.env.MONDAY_API_KEY) {
    log("Missing MONDAY_API_KEY", "ERROR");
    process.exit(1);
  }

  const seen = loadSeen();
  let totalNew = 0;
  let totalSkipped = 0;
  let totalErrors = 0;

  for (const config of SEARCH_CONFIGS) {
    log(`Searching: ${config.locationLabel} — ${config.type === "buy" ? "For Sale" : "For Rent"}`);

    let listings = [];
    try {
      listings = await fetchListings(config);
      log(`  Found ${listings.length} listings`);
    } catch (err) {
      log(`  Search failed: ${err.message}`, "ERROR");
      totalErrors++;
      continue;
    }

    // Small delay between AI calls
    await new Promise((r) => setTimeout(r, 2000));

    for (const listing of listings) {
      const key = listingKey(listing);

      if (seen.has(key)) {
        log(`  Skip (already seen): ${listing.title}`);
        totalSkipped++;
        continue;
      }

      try {
        const created = await pushToMonday(listing, config);
        seen.add(key);
        log(`  ✓ Pushed: ${listing.title} (ID: ${created?.id})`);
        totalNew++;
        // Respect monday.com rate limits
        await new Promise((r) => setTimeout(r, 300));
      } catch (err) {
        log(`  ✗ Push failed for "${listing.title}": ${err.message}`, "ERROR");
        totalErrors++;
      }
    }
  }

  saveSeen(seen);

  log("═══════════════════════════════════════");
  log(`Sync complete — New: ${totalNew} | Skipped: ${totalSkipped} | Errors: ${totalErrors}`);
  log("═══════════════════════════════════════");
}

runSync().catch((err) => {
  log(`Fatal error: ${err.message}`, "ERROR");
  process.exit(1);
});
