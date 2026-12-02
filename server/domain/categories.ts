/** Project categories (domain/details.ts), in a module without server imports so the browser can use it too. */
export const CATEGORIES = ["ai-evaluation", "image-labelling", "content-moderation", "data-collection", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_NAMES: Record<Category, string> = {
  "ai-evaluation": "AI answer rating",
  "image-labelling": "Image labelling",
  "content-moderation": "Content moderation",
  "data-collection": "Data collection",
  other: "Other",
};
