import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { R2 } from "@convex-dev/r2";
import { v } from "convex/values";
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

// Used instead of the R2 component's own generateUploadUrl, whose link accepts
// any file type and can overwrite the file for 15 minutes, so also after an
// admin approved it. Both headers are part of this link's signature, so the
// browser must send exactly these (lib/useImageUpload.js):
// - Content-Type: only a plain photo type. An SVG can hold scripts, or look
//   different on a buyer's card than in review.
// - If-None-Match "*": R2 refuses the upload if the file already exists.
export const generateUploadUrl = mutation({
  args: {
    contentType: v.union(v.literal("image/jpeg"), v.literal("image/png"), v.literal("image/webp")),
  },
  returns: v.object({ key: v.string(), url: v.string() }),
  handler: async (ctx, { contentType }) => {
    await requireUploader(ctx);
    const key = crypto.randomUUID();
    const url = await getSignedUrl(
      r2.client,
      new PutObjectCommand({ Bucket: r2.config.bucket, Key: key, ContentType: contentType, IfNoneMatch: "*" }),
      { expiresIn: 900, signableHeaders: new Set(["host", "content-type", "if-none-match"]) },
    );
    return { key, url };
  },
});
