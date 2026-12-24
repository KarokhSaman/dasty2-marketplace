// Quick look at a live environment, without logging in:
//   node .claude/skills/release/check-live.mjs dev|production
// Public pages answer, strangers are refused, and public products hold no private field.
const ENV = {
  dev: ["https://dev.mndallan.com", "https://grandiose-pig-440.convex.cloud"],
  production: ["https://mndallan.com", "https://artful-firefly-452.convex.cloud"],
}[process.argv[2]];
if (!ENV) { console.error("usage: check-live.mjs dev|production"); process.exit(1); }
const [site, backend] = ENV;
const PRIVATE = [
  "sellerId", "sellerName", "sellerPhone", "profit", "notes", "approvedBy", "offerId", "offerDropped",
  "editCount", "storeId", "feeReceiptUrl", "leadCount", "followUpAt", "deleteRequestReason",
];
let bad = 0;
const check = (name, passed, detail = "") => { if (!passed) bad++; console.log(`${passed ? "✓" : "✗"} ${name} ${detail}`); };
const convex = async (kind, path, args = {}) => {
  const res = await fetch(`${backend}/api/${kind}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ path, args, format: "json" }), signal: AbortSignal.timeout(20_000),
  });
  return await res.json();
};
const refused = async (kind, path, args) => check(`stranger refused: ${path}`, (await convex(kind, path, args)).status === "error");
await Promise.all([
  ...["/", "/seller", "/admin"].map(async (p) => {
    const res = await fetch(site + p, { redirect: "manual", signal: AbortSignal.timeout(20_000) });
    check(`page ${p}`, res.status < 400, String(res.status));
  }),
  refused("mutation", "r2:generateUploadUrl", { contentType: "image/jpeg", size: 9 }),
  refused("query", "adminLogs:list", { paginationOpts: { numItems: 1, cursor: null } }),
  refused("query", "users:getAll", {}),
  convex("query", "products:getPublic").then(({ value }) => {
    const leaking = (value ?? []).flatMap((p) => PRIVATE.filter((k) => k in p));
    check("public products", value?.length > 0 && !leaking.length, `${value?.length} products, private fields: ${[...new Set(leaking)].join(", ") || "none"}`);
  }),
]);
process.exitCode = bad ? 1 : 0;
