// Login codes: sent through Psoola, through VerifySpeed when Psoola can't, checked by
// whoever sent them; and the ways people type a phone number. Nothing is really sent.
import { fake, reset, ctx, ok, run } from "./fake-convex";
import * as AA from "../convex/authActions";
import * as L from "../convex/otpLimits";
import * as N from "../convex/notifications";
import * as U from "../convex/users";
import * as X from "../convex/pixelenceOtp";
import { isPlausiblePhone, toAsciiDigits, toE164 } from "../src/lib/phone";
import { generateKeyPairSync } from "node:crypto";

run(async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  Object.assign(process.env, {
    JWT_PRIVATE_KEY: Buffer.from(privateKey.export({ type: "pkcs8", format: "pem" }) as string).toString("base64"),
    CONVEX_SITE_URL: "https://x",
    JWKS: '{"keys":[{"kid":"k"}]}',
    PSOOLA_OTP_API_KEY: "psoola-key",
    VERIFYSPEED_SERVER_KEY: "v",
    OTP_GATE_SECRET: "gate",
  });
  console.error = () => {}; // the failures below are on purpose

  // The two services, and what they answer.
  let calls: any[] = [];
  let keys = 0;
  const psSends = () =>
    Response.json({ requestId: "p" + ++keys, status: "pending", channel: "whatsapp", expiresAt: fake.now + 6e5, expiresInSeconds: 600, replayed: false });
  const vsSends = () => Response.json({ verificationKey: "v" + ++keys, methodName: "whatsapp-otp" });
  // What an address answers while it is down (Pixelence, December 2026): no JSON at all.
  const down = () => new Response("error code: 1014", { status: 403 });
  const refuses = (error: string, status: number) => () => Response.json({ error }, { status });
  let ps: any, vs: any, psChecks: any, vsChecks: any;
  globalThis.fetch = (async (url: string, init: any) => {
    const who = url.startsWith("https://messages.psoola.com/v1/otp/") ? "psoola" : "verifyspeed";
    const checking = /verify$|validate-otp$/.test(url);
    calls.push({ who: checking ? who + " check" : who, url, method: init.method, headers: init.headers, body: JSON.parse(init.body) });
    return who === "psoola" ? (checking ? psChecks() : ps()) : checking ? vsChecks() : vs();
  }) as any;
  const who = () => calls.map((c) => c.who).join();

  const fns: any = {
    ".otpLimits.takeSendSlot": L.takeSendSlot,
    ".otpLimits.releaseSendSlot": L.releaseSendSlot,
    ".pixelenceOtp.recordRequest": X.recordRequest,
    ".pixelenceOtp.takeTry": X.takeTry,
    ".pixelenceOtp.clearRequest": X.clearRequest,
    ".notifications.codesTrouble": N.codesTrouble,
    ".users.upsertUserByPhone": U.upsertUserByPhone,
    ".users.setVerifiedPhone": U.setVerifiedPhone,
    ".users.getCurrent": U.getCurrent,
  };
  const runFn = (f: any, a: any) => fns[f.$n].handler(ctx, a);
  const act = { auth: ctx.auth, runMutation: runFn, runQuery: runFn };
  const start = () => {
    reset();
    calls = [];
    fake.now += 3 * 36e5;
    [ps, vs] = [psSends, vsSends];
    psChecks = () => Response.json({ verified: true, status: "verified" });
    vsChecks = () => Response.json({ succeed: true, phoneNumber: "9647509999999" });
  };
  const NEW = "+9647508888888";
  const send = async (more: any = {}) => {
    try {
      const args = { methodName: "whatsapp-otp", phoneNumber: NEW, language: "ckb", clientIpv4: "37.0.0.1", gateSecret: "gate", ...more };
      return { key: (await (AA.sendOtp as any).handler(act, args)).verificationKey };
    } catch (e: any) {
      return { error: e.data?.code ?? e.message };
    }
  };
  const check = (key: any, code = "123456") => (AA.verifyOtp as any).handler(act, { code, verificationKey: key });
  const user = (phone: string) => fake.db.users.find((u: any) => u.phone === phone);
  const notices = () => fake.db.notifications.map((n: any) => n.message);

  // Psoola works: the backup is not touched
  start();
  let r: any = await send();
  ok("sent by Psoola only", r.key?.[0] === "p" && who() === "psoola");
  // Exactly what its documentation asks for; it refuses any other field.
  const asks = (c: any, path: string, body: any) =>
    c.url === "https://messages.psoola.com/v1/otp/" + path &&
    c.method === "POST" &&
    c.headers.authorization === "Bearer psoola-key" &&
    c.headers["content-type"] === "application/json" &&
    JSON.stringify(c.body) === JSON.stringify(body);
  ok("as Psoola wants it", asks(calls[0], "send", { phone: NEW, channel: "whatsapp" }));
  ok("with a key of its own for each code", /^[!-~]{16,128}$/.test(calls[0].headers["idempotency-key"]));
  ok("no notice", notices().length === 0);
  let v: any = await check(r.key);
  ok("signs in, WhatsApp confirmed", v.ok && v.jwt && user(NEW)?.whatsappOkAt);
  ok("the check too", asks(calls[1], "verify", { requestId: r.key, code: "123456" }));
  ok("a code works once", (await check(r.key)).errorCode === "OTP_EXPIRED" && who() === "psoola,psoola check");
  await send();
  ok("the next code has a new key", calls[2].headers["idempotency-key"] !== calls[0].headers["idempotency-key"]);

  // What Psoola says about a code that isn't right
  for (const [status, http, says] of [
    ["invalid", 200, "OTP_INVALID"],
    ["not_found", 404, "OTP_INVALID"],
    ["expired", 200, "OTP_EXPIRED"],
    ["canceled", 200, "OTP_EXPIRED"],
    ["too_many_attempts", 200, "OTP_EXPIRED"],
    ["already_used", 200, "OTP_ALREADY_VERIFIED"],
  ] as any) {
    start();
    r = await send();
    psChecks = () => Response.json({ verified: false, status }, { status: http });
    v = await check(r.key);
    ok(`${status}: not signed in`, !v.ok && !v.jwt && v.errorCode === says && !user(NEW));
  }

  // Psoola is down
  start();
  ps = down;
  r = await send();
  ok("the backup sends it", r.key?.[0] === "v" && who() === "psoola,verifyspeed");
  const b = calls[1];
  ok("on WhatsApp, to the same number, in the same language", b.body.methodName === "whatsapp-otp" && b.body.phoneNumber === NEW && b.body.language === "ckb");
  ok("the admin hears it", notices().join() === "WhatsApp codes: Psoola is not working. Codes go through VerifySpeed for now." && fake.db.notifications[0].sellerId === "ADMIN" && !fake.db.notifications[0].read);
  ok("it counts as a send", fake.db.otpSends.length === 1);
  v = await check(r.key);
  ok("the backup checks it", v.ok && who() === "psoola,verifyspeed,verifyspeed check" && calls[2].body.verificationKey === r.key);
  ok("for the number it was sent to", user(NEW)?.whatsappOkAt && !user("+9647509999999"));
  ok("also works once", (await check(r.key)).errorCode === "OTP_EXPIRED");
  await send();
  ok("one notice a day", notices().length === 1);
  fake.now += 25 * 36e5;
  await send();
  ok("again the next day", notices().length === 2);

  // Every other way Psoola can fail, and what the admin reads
  for (const [name, answer, says] of [
    ["no credit", refuses("insufficient_credits", 402), "Psoola has no credit left"],
    ["wrong key", refuses("invalid_api_key", 401), "Psoola refused the key"],
    ["another kind of key", refuses("missing_api_key", 401), "Psoola refused the key"],
    ["app off", refuses("app_disabled", 403), "the OTP app is turned off at Psoola"],
    ["WhatsApp off", refuses("channel_disabled", 422), "WhatsApp is turned off in the Psoola app"],
    ["something new", refuses("request_in_progress", 409), "Psoola is not working"],
    ["server error", () => new Response("<html>", { status: 500 }), "Psoola is not working"],
    ["no connection", () => Promise.reject(new TypeError("fetch failed")), "Psoola is not working"],
    ["no answer in time", () => Promise.reject(new DOMException("timed out", "TimeoutError")), "Psoola is not working"],
  ] as any) {
    start();
    ps = answer;
    r = await send();
    ok(name + ": the backup sends it", r.key?.[0] === "v" && who() === "psoola,verifyspeed");
    ok(name + ": the admin hears why", notices().join() === `WhatsApp codes: ${says}. Codes go through VerifySpeed for now.`);
  }
  for (const code of ["delivery_failed", "invalid_phone", "rate_limited"]) {
    start();
    ps = refuses(code, 502);
    r = await send();
    ok(code + ", only this number: backup, but no notice", r.key?.[0] === "v" && notices().length === 0);
  }

  // The key on the server: missing, and pasted with an empty line
  start();
  delete process.env.PSOOLA_OTP_API_KEY;
  r = await send();
  ok("no key: the backup sends it, Psoola isn't asked", r.key?.[0] === "v" && who() === "verifyspeed");
  ok("no key: the admin hears it", /^WhatsApp codes: the Psoola key is missing\./.test(notices().join()));
  start();
  process.env.PSOOLA_OTP_API_KEY = " psoola-key\n";
  await send();
  ok("spaces around the key don't matter", calls[0].headers.authorization === "Bearer psoola-key");
  process.env.PSOOLA_OTP_API_KEY = "psoola-key";

  // Wrong codes with the backup
  start();
  ps = down;
  r = await send();
  vsChecks = () => Response.json({ succeed: false, errorCode: "OTP_INVALID" });
  for (let i = 0; i < 5; i++) ok("wrong code " + i, (await check(r.key, "000000")).errorCode === "OTP_INVALID");
  const asked = calls.length;
  vsChecks = () => Response.json({ succeed: true });
  ok("five guesses, then the right one is refused too", (await check(r.key)).errorCode === "OTP_EXPIRED" && calls.length === asked && !user(NEW));
  ok("a made-up key is refused without asking anyone", (await check("made-up")).errorCode === "OTP_EXPIRED" && calls.length === asked);

  // Both down
  start();
  [ps, vs] = [down, refuses("x", 500)];
  r = await send();
  ok("both down: an error", /Psoola OTP send failed: HTTP 403/.test(r.error));
  ok("it doesn't use up a try", fake.db.otpSends.length === 0 && fake.db.pixelenceOtp.length === 0);
  ok(
    "the admin hears that nobody can log in",
    notices().join() === "Nobody can log in or sign up: Psoola is not working, and VerifySpeed can't send codes either.",
  );

  // The limits and refusals from before still hold
  start();
  ps = down;
  for (let i = 0; i < 3; i++) ok("code " + i, (await send()).key);
  const before = calls.length;
  ok("the 4th within the hour is refused", (await send()).error === "OTP_LIMIT" && calls.length === before);
  ok("not from our website", (await send({ gateSecret: "no" })).error === "NOT_ALLOWED" && calls.length === before);
  ok("SMS is refused", (await send({ methodName: "sms-otp", clientIpv4: "37.0.0.2" })).error === "NEEDS_WHATSAPP" && calls.length === before);
  ok("a bad number is refused", (await send({ phoneNumber: "+964750888888" })).error === "BAD_PHONE" && calls.length === before);
  start();
  ps = down;
  await send();
  await send({ clientIpv4: "2a02:2f0:1:2" });
  ok("only a full address is passed on", calls[1].headers["client-ipv4-address"] === "37.0.0.1" && !("client-ipv4-address" in calls[3].headers));

  // Changing a number with a code from the backup
  const change = async (phoneNumber: string) => {
    start();
    ps = down;
    const { key } = await send({ phoneNumber });
    fake.token = { subject: "s1", phone: "+9647501111111", role: "seller" };
    const res = await (AA.verifyOtpForPhoneChange as any).handler(act, { code: "123456", verificationKey: key });
    fake.token = undefined;
    return res;
  };
  ok("number changed", (await change(NEW)).verifiedPhone === NEW && user(NEW)._id === "s1");
  ok("someone else's number is refused", (await change("+9647502222222")).errorCode === "PHONE_TAKEN" && user("+9647502222222")._id === "s2");

  // Ways to type a number: the box keeps digits only
  const typed = (text: string, code = "+964") => {
    const local = toAsciiDigits(text).replace(/\D/g, "");
    const full = toE164(code, local);
    ok(`"${text}": the page and the server agree`, code !== "+964" || isPlausiblePhone(code, local) === L.isValidPhone(full));
    return isPlausiblePhone(code, local) ? full : "wrong";
  };
  for (const text of [
    "0750 750 1234", "750 750 1234", "07507501234", "0750-750-1234", "(0750) 750 1234",
    "٠٧٥٠ ٧٥٠ ١٢٣٤", "۰۷۵۰ ۷۵۰ ۱۲۳۴",
    "+964 750 750 1234", "00964 750 750 1234", "964 0750 750 1234", "+964 (0) 750 750 1234", "٠٠٩٦٤ ٧٥٠ ٧٥٠ ١٢٣٤",
  ])
    ok(`"${text}" is the same number`, typed(text) === "+9647507501234");
  for (const text of ["0750 750 123", "0750 750 12345", "0650 750 1234", "+964 750 750 123", "123456", "", "964"])
    ok(`"${text}" is wrong`, typed(text) === "wrong");
  ok("other countries as before", typed("070 123 45 67", "+46") === "+46701234567" && typed("9641234567", "+1") === "+19641234567");
});
