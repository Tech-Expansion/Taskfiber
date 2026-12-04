import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { badRequest } from "../util";
import type { ItemInput, TaskType } from "./projects";

/**
 * Demo datasets kept on the server (data/samples): requesters create a project from one by name, so the gold answers
 * are never downloadable by workers. `simTruth` (the authors' answer on real items) is for the worker simulator only.
 */

export interface SampleItem extends ItemInput {
  simTruth?: string | null;
}

interface SampleFile {
  title: string;
  source: string;
  taskType?: TaskType;
  labelSet?: string[];
  instructions?: string;
  items: SampleItem[];
}

export const SAMPLES: Record<string, { file: string; taskType: TaskType }> = {
  pairwise: { file: "pairwise.json", taskType: "pairwise" },
  pets: { file: "pets.json", taskType: "image" },
  reviews: { file: "reviews.json", taskType: "text" },
};

const dir = () => join(process.cwd(), "data", "samples");

export function loadSample(name: string): SampleFile & { taskType: TaskType } {
  const entry = SAMPLES[name];
  if (!entry) throw badRequest(`Unknown sample "${name}".`);
  const path = join(dir(), entry.file);
  if (!existsSync(path)) throw badRequest(`The sample "${name}" is not installed on this server.`);
  const data = JSON.parse(readFileSync(path, "utf8")) as SampleFile;
  return { ...data, taskType: entry.taskType };
}

/** Items for createProject: payload, gold answer and the model's suggestion (if the sample has one). */
export const sampleItems = (name: string): ItemInput[] =>
  loadSample(name).items.map((i) => ({ payload: i.payload, goldAnswer: i.goldAnswer ?? null, ...(i.suggestion ? { suggestion: i.suggestion } : {}) }));

export interface SampleSummary {
  name: string;
  title: string;
  source: string;
  taskType: TaskType;
  labelSet: string[] | null;
  instructions: string | null;
  items: number;
  gold: number;
}

export function listSamples(): SampleSummary[] {
  return Object.keys(SAMPLES)
    .filter((name) => existsSync(join(dir(), SAMPLES[name]!.file)))
    .map((name) => {
      const s = loadSample(name);
      return {
        name,
        title: s.title,
        source: s.source,
        taskType: s.taskType,
        labelSet: s.labelSet ?? null,
        instructions: s.instructions ?? null,
        items: s.items.length,
        gold: s.items.filter((i) => i.goldAnswer).length,
      };
    });
}
