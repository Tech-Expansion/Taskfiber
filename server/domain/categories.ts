/**
 * Task types and project categories (domain/details.ts), in a module without server imports so the browser can use it
 * too. Every category maps to work a task type can do.
 */
export const TASK_TYPES = ["pairwise", "image", "text"] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const TASK_NAMES: Record<TaskType, string> = {
  pairwise: "Pairwise AI rating",
  image: "Image classification",
  text: "Text classification",
};

export const CATEGORIES = ["ai-evaluation", "image-labelling", "text-labelling", "content-moderation", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_NAMES: Record<Category, string> = {
  "ai-evaluation": "AI answer rating",
  "image-labelling": "Image labelling",
  "text-labelling": "Text labelling",
  "content-moderation": "Content moderation",
  other: "Other",
};
