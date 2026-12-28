// A new code for a product that shares its code with an older one.
import { fake, reset, find, call, ok, run } from "./fake-convex";
import * as F from "../convex/fixSeq";

run(async () => {
  const add = (_id: string, _creationTime: number, seq: string, more = {}) =>
    fake.db.products.push({ _id, _creationTime, seq, title: _id, status: "approved", dateAdded: "2026-10-16", ...more });
  const codes = () => fake.db.products.map((p: any) => p.seq.slice(3)).join(" ");
  const fix = async (dryRun: boolean, only?: string[]) => (await call(F.renumberDuplicates, { dryRun, codes: only })).v as any[];

  reset();
  fake.db.counters.push({ _id: "c", name: "seq-26", value: 445 });
  add("seat", 2, "26-0144");
  add("swing", 1, "26-0144");
  add("one sold seat", 3, "26-0144", { soldFromId: "seat", status: "paid" });
  add("lamp", 4, "26-0119");
  add("sold swing", 5, "26-0119", { status: "paid" });
  add("bag", 6, "26-0200");
  add("one sold bag", 7, "26-0200", { soldFromId: "bag", status: "paid" });
  const before = codes();

  const dry = await fix(true, ["26-0144"]);
  ok("a dry run names the newer product and changes nothing", dry.length === 1 && dry[0].title === "seat" && codes() === before && fake.db.counters[0].value === 445);

  const done = await fix(false, ["26-0144"]);
  ok("the newer product gets the next code", done.length === 1 && find("seat").seq === "26-0446" && done[0].newSeq === "26-0446");
  ok("the older one keeps its code", find("swing").seq === "26-0144");
  ok("a sold unit follows its listing", find("one sold seat").seq === "26-0446");
  ok("shared codes that weren't asked for stay", codes() === "0446 0144 0446 0119 0119 0200 0200");
  ok("again: nothing left to change", (await fix(false, ["26-0144"])).length === 0 && fake.db.counters[0].value === 446);
  ok("a code that isn't shared stays, with its sold units", (await fix(false, ["26-0200", "26-9999"])).length === 0);
  ok("without a list, every shared code", (await fix(false)).length === 1 && find("sold swing").seq === "26-0447" && find("lamp").seq === "26-0119");
});
