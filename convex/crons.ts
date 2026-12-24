import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// 22:00 UTC, which is 01:00 in Iraq.
crons.cron("end expired sponsorships", "0 22 * * *", internal.products.cleanupExpiredFeatured, {});

crons.cron("delete old signed-out logins", "30 22 * * *", internal.sessions.deleteOld, {});

export default crons;
