import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { R2 } from "@convex-dev/r2";
import { ConvexError, v } from "convex/values";
import { components } from "./_generated/api";
import type { DataModel } from "./_generated/dataModel";
import { mutation } from "./_generated/server";
import { requireUploader } from "./auth";

export const r2 = new R2(components.r2);

export const { syncMetadata } = r2.clientApi<DataModel>({
  checkUpload: async (ctx) => {
    await requireUploader(ctx);
  },
});

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // the same as in lib/useImageUpload.js

// Pages opened before the size was asked for don't send it. They keep working until
// this day; after it, `size` is needed and this date can go.
const SIZE_NEEDED_FROM = Date.UTC(2027, 0, 8);

// Used instead of the R2 component's own generateUploadUrl, whose link accepts
// any file type and size, and can overwrite the file for 15 minutes, so also after
// an admin approved it. These headers are part of this link's signature, so the
// browser must send exactly these (lib/useImageUpload.js):
// - Content-Type: only a plain photo type. An SVG can hold scripts, or look
//   different on a buyer's card than in review.
// - If-None-Match "*": R2 refuses the upload if the file already exists.
// - Content-Length: the size asked for here, at most 8 MB. The browser sends it by
//   itself, and R2 refuses a file of any other size.
export const generateUploadUrl = mutation({
  args: {
    contentType: v.union(v.literal("image/jpeg"), v.literal("image/png"), v.literal("image/webp")),
    size: v.optional(v.number()),
  },
  returns: v.object({ key: v.string(), url: v.string() }),
  handler: async (ctx, { contentType, size }) => {
    await requireUploader(ctx);
    if (size === undefined) {
      if (Date.now() >= SIZE_NEEDED_FROM) throw new ConvexError("Please refresh the page and add the photo again.");
    } else if (!Number.isInteger(size) || size < 1 || size > MAX_UPLOAD_BYTES) {
      throw new ConvexError("The photo is too large: 8 MB at most.");
    }
    const key = crypto.randomUUID();
    const url = await getSignedUrl(
      r2.client,
      new PutObjectCommand({ Bucket: r2.config.bucket, Key: key, ContentType: contentType, ContentLength: size, IfNoneMatch: "*" }),
      { expiresIn: 900, signableHeaders: new Set(["host", "content-type", "content-length", "if-none-match"]) },
    );
    return { key, url };
  },
});
