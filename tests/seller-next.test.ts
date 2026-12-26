// Where a seller lands after logging in.
import { ok, run } from "./fake-convex";
import { returningSellerPath, sellerNextPath } from "../src/lib/sellerNext.js";

run(async () => {
  const some = async () => [{}], none = async () => [];
  const fails = async () => { throw new Error("offline"); };
  let asked = 0;
  ok("Sell now, has posts: dashboard", await returningSellerPath("add", some) === "/seller");
  ok("Sell now, no posts: the form", await returningSellerPath("add", none) === "/seller/add");
  ok("the form opened while signed out: same rule", await returningSellerPath("/seller/add", some) === "/seller");
  ok("posts can't be read: the form", await returningSellerPath("add", fails) === "/seller/add");
  const edit = "/seller/products/p1/edit";
  ok("an edit link opens that post", await returningSellerPath(edit, async () => { asked++; return [{}]; }) === edit);
  ok("posts are only read for Sell now", asked === 0);
  ok("Log in: dashboard", await returningSellerPath(null, some) === "/seller");
  ok("other sites are refused", sellerNextPath("https://evil.example") === "/seller" && sellerNextPath("/seller//evil.example") === "/seller");
});
