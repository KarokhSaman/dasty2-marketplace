/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as adminLogs from "../adminLogs.js";
import type * as auth from "../auth.js";
import type * as authActions from "../authActions.js";
import type * as crons from "../crons.js";
import type * as devUploads from "../devUploads.js";
import type * as discount from "../discount.js";
import type * as fees from "../fees.js";
import type * as firstReels from "../firstReels.js";
import type * as fixSeq from "../fixSeq.js";
import type * as http from "../http.js";
import type * as instagramPosts from "../instagramPosts.js";
import type * as leads from "../leads.js";
import type * as limits from "../limits.js";
import type * as messageTemplates from "../messageTemplates.js";
import type * as migrate from "../migrate.js";
import type * as migrateImages from "../migrateImages.js";
import type * as migrate_image_urls from "../migrate_image_urls.js";
import type * as momStories from "../momStories.js";
import type * as momStoriesAi from "../momStoriesAi.js";
import type * as notifications from "../notifications.js";
import type * as offers from "../offers.js";
import type * as otpLimits from "../otpLimits.js";
import type * as phoneHistory from "../phoneHistory.js";
import type * as pixelence from "../pixelence.js";
import type * as pixelenceOtp from "../pixelenceOtp.js";
import type * as products from "../products.js";
import type * as r2 from "../r2.js";
import type * as seed from "../seed.js";
import type * as seq from "../seq.js";
import type * as sessions from "../sessions.js";
import type * as stats from "../stats.js";
import type * as stores from "../stores.js";
import type * as types from "../types.js";
import type * as users from "../users.js";
import type * as verifyspeed from "../verifyspeed.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  adminLogs: typeof adminLogs;
  auth: typeof auth;
  authActions: typeof authActions;
  crons: typeof crons;
  devUploads: typeof devUploads;
  discount: typeof discount;
  fees: typeof fees;
  firstReels: typeof firstReels;
  fixSeq: typeof fixSeq;
  http: typeof http;
  instagramPosts: typeof instagramPosts;
  leads: typeof leads;
  limits: typeof limits;
  messageTemplates: typeof messageTemplates;
  migrate: typeof migrate;
  migrateImages: typeof migrateImages;
  migrate_image_urls: typeof migrate_image_urls;
  momStories: typeof momStories;
  momStoriesAi: typeof momStoriesAi;
  notifications: typeof notifications;
  offers: typeof offers;
  otpLimits: typeof otpLimits;
  phoneHistory: typeof phoneHistory;
  pixelence: typeof pixelence;
  pixelenceOtp: typeof pixelenceOtp;
  products: typeof products;
  r2: typeof r2;
  seed: typeof seed;
  seq: typeof seq;
  sessions: typeof sessions;
  stats: typeof stats;
  stores: typeof stores;
  types: typeof types;
  users: typeof users;
  verifyspeed: typeof verifyspeed;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  r2: import("@convex-dev/r2/_generated/component.js").ComponentApi<"r2">;
};
