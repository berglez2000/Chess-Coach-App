import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildOpeningBook, serializeOpeningBook, type OpeningSource } from "../lib/openings/build";

// Rebuilds lib/openings/eco.json from the TSV files in data/openings. Run it after editing them: npm run openings:build
const data = new URL("../data/openings/", import.meta.url);
const output = new URL("../lib/openings/eco.json", import.meta.url);

function source(file: string): OpeningSource {
  return { file: `data/openings/${file}`, text: readFileSync(new URL(file, data), "utf8") };
}

try {
  const sources = ["a", "b", "c", "d", "e"].map(volume => source(`${volume}.tsv`));
  const overrides = existsSync(new URL("overrides.tsv", data)) ? source("overrides.tsv") : undefined;
  const book = buildOpeningBook(sources, overrides);
  writeFileSync(output, serializeOpeningBook(book));
  console.log(`Wrote ${Object.keys(book).length} positions to ${fileURLToPath(output)}.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
