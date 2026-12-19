"use node";

// Claude suggests topics for the weekly "For Moms" Instagram story (searching
// the web for what's timely) and writes the chosen one's slides in Kurdish.
// Needs ANTHROPIC_API_KEY in this deployment's Convex env.

import Anthropic from "@anthropic-ai/sdk";
import { ConvexError, v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";

const MODEL = "claude-opus-5-5";

const AUDIENCE = `Mndallan is a baby-products marketplace in Erbil, Kurdistan Region of Iraq, selling used and brand-new baby gear. Every Friday its Instagram page posts an informative story series called "هەینیی دایکان" for mothers and mothers-to-be in the Kurdistan Region. The goal is to be genuinely useful and keep the page active, not to sell: never mention Mndallan, products to buy, or prices.

Keep to practical, everyday topics: preparing for birth, the hospital bag, newborn care basics, sleep, feeding routines, bathing, clothing and weather, home safety, travelling with a baby, the mother's own rest and wellbeing, choosing and using baby gear safely. Avoid medical advice: no medicines, doses, diagnoses or treatment. If a topic touches health, keep it general and tell mothers to ask their doctor.`;

function client() {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new ConvexError("ANTHROPIC_API_KEY is not set in Convex. Add it in the Convex dashboard → Settings → Environment Variables.");
  }
  return new Anthropic();
}

function textOf(content: Anthropic.Beta.BetaContentBlock[]) {
  return content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("");
}

function checkStop(msg: Anthropic.Beta.BetaMessage) {
  if (msg.stop_reason === "refusal") throw new ConvexError("Claude declined this one. Try another topic.");
  if (msg.stop_reason === "max_tokens") throw new ConvexError("The answer was cut off. Try again.");
}

function describeError(err: unknown): never {
  if (err instanceof ConvexError) throw err;
  if (err instanceof Anthropic.AuthenticationError) throw new ConvexError("The Anthropic API key is wrong or was revoked.");
  if (err instanceof Anthropic.PermissionDeniedError) throw new ConvexError("The Anthropic account can't use this model. Check billing at console.anthropic.com.");
  if (err instanceof Anthropic.RateLimitError) throw new ConvexError("Too many requests just now. Wait a minute and try again.");
  if (err instanceof Anthropic.BadRequestError && /credit|balance/i.test(err.message)) throw new ConvexError("The Anthropic account is out of credit. Add credit at console.anthropic.com.");
  if (err instanceof Anthropic.APIError) throw new ConvexError(`Claude is unavailable (${err.status}). Try again shortly.`);
  throw err;
}

type Suggestion = { topic: string; why: string };

// About five topic ideas, in Kurdish, each with a line on why it's useful now.
export const suggestTopics = action({
  args: { avoid: v.array(v.string()) },
  handler: async (ctx, { avoid }): Promise<Suggestion[]> => {
    const used: string[] = await ctx.runQuery(internal.momStories.usedTopics, {});
    const skip = [...new Set([...used, ...avoid])].slice(0, 80);
    const today = new Date().toISOString().slice(0, 10);

    const prompt = `Today is ${today}. Suggest 5 topics for this Friday's story.

Search the web for what mothers in the Kurdistan Region and Iraq are dealing with right now: the season and weather, upcoming holidays or school terms, recent public-health guidance (for example from the WHO or UNICEF), and common questions new mothers ask. Pick topics that are timely and practical, and different from each other.

${skip.length ? `Already posted or already suggested, so do not repeat these or close variants:\n${skip.map((t) => `- ${t}`).join("\n")}\n\n` : ""}Write each topic as a short story headline in Central Kurdish (Sorani, Arabic script), with no emoji, and give one short sentence in Central Kurdish on why it is useful this week.

End your reply with only this JSON, nothing after it:
{"suggestions":[{"topic":"...","why":"..."}]}`;

    try {
      const anthropic = client();
      const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt }];
      let msg: Anthropic.Beta.BetaMessage | undefined;
      // web search runs server-side; a long search can pause the turn, so resume it
      for (let i = 0; i < 3; i++) {
        msg = await anthropic.beta.messages.create({
          model: MODEL,
          max_tokens: 16000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: { effort: "medium" },
          system: AUDIENCE,
          tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 5 }],
          messages,
        });
        if (msg.stop_reason !== "pause_turn") break;
        messages.push({ role: "assistant", content: msg.content });
      }
      checkStop(msg!);
      const text = textOf(msg!.content);
      const json = text.slice(text.lastIndexOf('{"suggestions"'));
      const parsed = JSON.parse(json.slice(0, json.lastIndexOf("}") + 1)) as { suggestions?: Suggestion[] };
      const out = (parsed.suggestions ?? [])
        .filter((s) => s && typeof s.topic === "string" && s.topic.trim())
        .map((s) => ({ topic: s.topic.trim(), why: String(s.why ?? "").trim() }))
        .slice(0, 6);
      if (!out.length) throw new ConvexError("No suggestions came back. Try Refresh.");
      return out;
    } catch (err) {
      if (err instanceof SyntaxError) throw new ConvexError("The suggestions came back in the wrong shape. Try Refresh.");
      describeError(err);
    }
  },
});

type Story = {
  title: string;
  intro: string;
  points: string[];
  question: string;
  quiz: { statement: string; isTrue: boolean };
  ask: string;
  recap: string[];
};

const STORY_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    intro: { type: "string" },
    points: { type: "array", items: { type: "string" } },
    question: { type: "string" },
    quiz: {
      type: "object",
      properties: { statement: { type: "string" }, isTrue: { type: "boolean" } },
      required: ["statement", "isTrue"],
      additionalProperties: false,
    },
    ask: { type: "string" },
    recap: { type: "array", items: { type: "string" } },
  },
  required: ["title", "intro", "points", "question", "quiz", "ask", "recap"],
  additionalProperties: false,
};

// The slides' text for one topic, with every kind of last slide written so
// the admin can switch between them without another call.
export const writeStory = action({
  args: { topic: v.string() },
  handler: async (ctx, { topic }): Promise<Story> => {
    await ctx.runQuery(internal.momStories.usedTopics, {}); // admin check
    const prompt = `Write this Friday's story on: ${topic.replace(/\p{Extended_Pictographic}\uFE0F?/gu, "").trim().slice(0, 300)}

All text in Central Kurdish (Sorani, Arabic script), warm and simple, the way a friendly experienced mother would say it. No emoji anywhere (they can't be drawn on the slides).

- title: the story headline, at most 8 words.
- intro: one short line under the title, at most 12 words.
- points: 5 to 7 tips. Each is one practical sentence, at most 14 words, that a mother can act on. No numbering.

Then the text for each possible last slide (the admin picks one):
- quiz: a common myth or a surprising fact about this topic, as a statement followers judge true or false with Instagram's quiz sticker. One of the points above must make the right answer clear. statement: at most 12 words, no question mark. isTrue: whether the statement is true.
- question: a short poll question with a yes/no or this/that answer, at most 8 words.
- ask: a short line inviting followers to send their own question about this topic or for next Friday, at most 10 words.
- recap: the 3 most important points, each shortened to at most 6 words.`;

    try {
      const msg = await client().beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema: STORY_SCHEMA } },
        system: AUDIENCE,
        messages: [{ role: "user", content: prompt }],
      });
      checkStop(msg);
      const s = JSON.parse(textOf(msg.content)) as Story;
      const list = (a: string[]) => a.map((p) => p.trim()).filter(Boolean);
      return {
        title: s.title.trim(),
        intro: s.intro.trim(),
        points: list(s.points).slice(0, 8),
        question: s.question.trim(),
        quiz: { statement: s.quiz.statement.trim(), isTrue: !!s.quiz.isTrue },
        ask: s.ask.trim(),
        recap: list(s.recap).slice(0, 3),
      };
    } catch (err) {
      if (err instanceof SyntaxError) throw new ConvexError("The story came back in the wrong shape. Try again.");
      describeError(err);
    }
  },
});
