// Logins, signing out, changing a phone number and deactivated accounts.
import { fake, reset, find, ctx, call, ok, run } from "./fake-convex";
import * as U from "../convex/users";
import * as SS from "../convex/sessions";
import * as AA from "../convex/authActions";
import * as X from "../convex/pixelenceOtp";
import { generateKeyPairSync } from "node:crypto";

run(async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  Object.assign(process.env, {
    JWT_PRIVATE_KEY: Buffer.from(privateKey.export({ type: "pkcs8", format: "pem" }) as string).toString("base64"),
    CONVEX_SITE_URL: "https://x",
    JWKS: '{"keys":[{"kid":"k"}]}',
    PSOOLA_OTP_API_KEY: "f",
    ALLOW_MOCK_AUTH: "false",
  });
  globalThis.fetch = (async () => Response.json({ verified: true, status: "verified" })) as any;
  const dec = (j: string) => {
    const p = JSON.parse(Buffer.from(j.split(".")[1], "base64url").toString());
    return { ...p, subject: p.sub };
  };
  const fns: any = {
    ".pixelenceOtp.takeTry": X.takeTry,
    ".pixelenceOtp.clearRequest": X.clearRequest,
    ".users.upsertUserByPhone": U.upsertUserByPhone,
    ".users.setVerifiedPhone": U.setVerifiedPhone,
    ".users.getCurrent": U.getCurrent,
  };
  const runFn = (f: any, a: any) => fns[f.$n].handler(ctx, a);
  const act = { auth: ctx.auth, runMutation: runFn, runQuery: runFn };
  let k = 0;
  const key = (phone: string) => {
    const requestId = "r" + ++k;
    fake.db.pixelenceOtp.push({
      _id: "px" + k,
      _creationTime: fake.now,
      requestId,
      phone,
      expiresAt: fake.now + 3e5,
      expiresAtMs: fake.now + 3e5,
    });
    return requestId;
  };
  const login = async (phone: string) => {
    fake.token = null;
    const r = await (AA.verifyOtp as any).handler(act, { code: "1", verificationKey: key(phone) });
    if (!r.ok) throw Error(JSON.stringify(r));
    return dec(r.jwt);
  };
  const inn = async (t: any) => {
    fake.token = t;
    return !!(await call(U.getCurrent)).v;
  };
  const refresh = async (t: any) => {
    fake.token = t;
    const r = await (AA.refreshSession as any).handler(act, {});
    return r && dec(r.jwt);
  };
  const change = async (t: any, phone: string) => {
    fake.token = t;
    return await (AA.verifyOtpForPhoneChange as any)
      .handler(act, { code: "1", verificationKey: key(phone) })
      .catch((e: any) => ({ ok: false, err: e.data ?? e.message }));
  };
  const S1 = "+9647501111111",
    legacy = (id = "s1", phone = S1) => ({ subject: id, phone, role: "seller" });
  reset();
  const a = await login(S1),
    b = await login(S1);
  ok("two logins, two ids", a.session && b.session && a.session !== b.session);
  ok("both in", (await inn(a)) && (await inn(b)));
  const a2 = await refresh(a);
  ok("renewal keeps the id", a2.session === a.session);
  fake.token = a2;
  await call(SS.end);
  ok("signed out here, old copies too", !(await inn(a)) && !(await inn(a2)));
  ok("can't be renewed", (await refresh(a)) === null);
  ok("other device stays", await inn(b));
  fake.token = a;
  ok("page is told", (await call(SS.isEnded)).v === true);
  fake.token = b;
  ok("other page is not", (await call(SS.isEnded)).v === false);
  fake.token = a;
  await call(SS.end);
  ok("signing out twice: one row", fake.db.endedSessions.length === 1);
  fake.token = null;
  ok("visitor sign out is harmless", (await call(SS.end)).e === undefined && (await call(SS.isEnded)).v === false);
  ok("can log in again", await inn(await login(S1)));
  // logins from before this change
  reset();
  ok("old login works", await inn(legacy()));
  const l2 = await refresh(legacy());
  ok("old login gets an id", l2.session && (await inn(l2)));
  ok("admin old login works", await inn({ subject: "ad", phone: "x" }));
  fake.token = legacy();
  ok("old login sign out is harmless", (await call(SS.end)).e === undefined);
  // seller changes number
  reset();
  const d1 = await login(S1),
    d2 = await login(S1),
    old = legacy();
  let r = await change(d1, "+9647509999999");
  ok("number changed " + JSON.stringify(r), r.ok);
  ok("this device stays", await inn(d1));
  ok(
    "others out",
    !(await inn(d2)) && !(await inn(old)) && (await refresh(d2)) === null && (await refresh(old)) === null,
  );
  const d1r = await refresh(d1);
  ok("renewed after change", d1r.sessionVersion === 1 && (await inn(d1r)));
  const n1 = await login("+9647509999999");
  ok("login with new number", await inn(n1));
  r = await change(n1, "+9647508888888");
  ok("second change ends the first device", r.ok && (await inn(n1)) && !(await inn(d1)) && !(await inn(d1r)));
  // admin moves the number
  const ad = await login("+9647503333333");
  fake.token = ad;
  const e = await call(U.adminSetPhone, { id: "s1", phone: "+9647507777777" });
  ok("admin moved number " + e.e, e.e === undefined);
  ok("all seller's logins end", !(await inn(n1)) && !(await inn(d1r)));
  ok("admin still in", await inn(ad));
  ok("seller logs in with new number", await inn(await login("+9647507777777")));
  ok("other seller untouched", await inn(legacy("s2", "+9647502222222")));
  // deactivated
  reset();
  const z = await login(S1);
  find("s1").isActive = false;
  r = await change(z, "+9647509999999");
  ok("deactivated can't change number", !r.ok && find("s1").phone === S1);
  ok(
    "server check too",
    /not active/.test(
      (await call(U.setVerifiedPhone, { userId: "s1", newPhone: "+9647509999999", onWhatsapp: true })).e,
    ),
  );
  const cnt = fake.db.users.length;
  await login(S1);
  ok("same number is still the blocked account", fake.db.users.length === cnt);
  // old signed-out rows
  reset();
  fake.db.endedSessions.push(
    { _id: "o", _creationTime: fake.now - 402 * 864e5, session: "o" },
    { _id: "n", _creationTime: fake.now - 399 * 864e5, session: "n" },
  );
  await call(SS.deleteOld);
  ok("only rows past 401 days go", fake.db.endedSessions.map((x: any) => x._id).join() === "n");
});
