import { ConvexError, v } from "convex/values";
import { internalQuery, mutation, query } from "./_generated/server";
import { requireAdmin } from "./auth";

// "For Moms" info stories (Admin → Stories → For Moms). The AI that suggests
// topics and writes the slides lives in momStoriesAi.ts; this file keeps the
// stories the admin made.

const MAX_POINTS = 10;
const MAX_TEXT = 300;

// The latest stories made, newest first.
export const recent = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await ctx.db.query("momStories").order("desc").take(30);
  },
});

// For the AI actions: throws unless the caller is an admin, and returns the
// topics already posted so suggestions don't repeat them.
export const usedTopics = internalQuery({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const rows = await ctx.db.query("momStories").order("desc").take(60);
    return rows.map((r) => r.topic);
  },
});

const clip = (s: string) => s.trim().slice(0, MAX_TEXT);

// Saved when the admin makes the slides.
export const save = mutation({
  args: {
    topic: v.string(),
    title: v.string(),
    intro: v.string(),
    points: v.array(v.string()),
    question: v.string(),
    colour: v.number(),
    lastSlide: v.union(v.literal("end"), v.literal("quiz"), v.literal("poll"), v.literal("ask"), v.literal("save"), v.literal("none")),
    quiz: v.object({ statement: v.string(), isTrue: v.boolean() }),
    ask: v.string(),
    recap: v.array(v.string()),
    endLine: v.string(),
  },
  handler: async (ctx, a) => {
    const { user } = await requireAdmin(ctx);
    const points = a.points.map(clip).filter(Boolean).slice(0, MAX_POINTS);
    if (!a.title.trim() || !points.length) throw new ConvexError("A title and at least one point are needed");
    return await ctx.db.insert("momStories", {
      topic: clip(a.topic) || clip(a.title),
      title: clip(a.title),
      intro: clip(a.intro),
      points,
      question: clip(a.question),
      colour: Math.max(0, Math.min(2, Math.round(a.colour))),
      madeBy: user!.name,
      lastSlide: a.lastSlide,
      quiz: { statement: clip(a.quiz.statement), isTrue: a.quiz.isTrue },
      ask: clip(a.ask),
      recap: a.recap.map(clip).filter(Boolean).slice(0, 3),
      endLine: clip(a.endLine),
    });
  },
});

export const remove = mutation({
  args: { id: v.id("momStories") },
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx);
    await ctx.db.delete(id);
    return null;
  },
});
