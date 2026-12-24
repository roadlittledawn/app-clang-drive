/**
 * The relevance fixture (docs/architecture.md: "Search"): a small family library and the results each query
 * must give. It checks the ranking (R41), typo and prefix matching (R42), filters (R44) and access
 * (R45) against real Atlas Search. When ranking changes, this decides whether it got better.
 */

export interface FixtureItem {
  name: string;
  /** mine = Alice's personal drive; family = a shared drive she's in; bobs = Bob's, hidden from her. */
  drive: "mine" | "family" | "bobs";
  /** Folders it's in ("Photos/2026"); they're created as folders too. */
  path?: string;
  kind?: "folder";
  uploader?: "alice" | "mom" | "dad" | "bob";
  tags?: string[];
  description?: string;
  people?: string[];
  place?: string;
  /** Text extracted from the file. */
  text?: string;
  /** YYYY-MM-DD; otherwise recent. */
  modified?: string;
  trashed?: boolean;
  uploading?: boolean;
}

export interface RelevanceCase {
  q: string;
  why: string;
  /** The top result. */
  first?: string;
  /** All of these are in the top 3. */
  top3?: string[];
  /** The first ranks above the second (both must be found). */
  before?: [string, string];
  mustNot?: string[];
  /** No results at all. */
  none?: boolean;
}

export const ITEMS: FixtureItem[] = [
  // Family recipes and food.
  { name: "Grandma's Recipes", kind: "folder", drive: "family", uploader: "mom" },
  { name: "Apple pie.pdf", drive: "family", path: "Grandma's Recipes", uploader: "mom", text: "Grandma's apple pie. Six apples, cinnamon, a butter crust. Bake at 375." },
  { name: "Christmas cookies.docx", drive: "family", path: "Grandma's Recipes", uploader: "mom", text: "Sugar cookies with frosting and sprinkles." },
  { name: "Thanksgiving menu.docx", drive: "family", uploader: "mom", text: "Turkey, stuffing, pumpkin pie, apple cider and cranberry sauce." },
  { name: "Recipe box.jpg", drive: "family", path: "Photos", uploader: "mom", tags: ["recipes", "kitchen"] },
  { name: "Pie chart.png", drive: "mine", path: "Work", uploader: "alice" },
  { name: "Recipes to try.docx", drive: "mine", uploader: "alice" },

  // Taxes and money.
  { name: "Tax Return 2024.pdf", drive: "mine", path: "Taxes", uploader: "alice", text: "Form 1040 U.S. Individual Income Tax Return. Adjusted gross income." },
  { name: "Tax Return 2023.pdf", drive: "mine", path: "Taxes", uploader: "alice", modified: "2024-04-10" },
  { name: "W-2 2024.pdf", drive: "mine", path: "Taxes", uploader: "alice", text: "Wage and Tax Statement. Employer identification number." },
  { name: "Budget 2025.xlsx", drive: "mine", path: "Finance", uploader: "alice" },
  { name: "Budget presentation.pptx", drive: "mine", path: "Finance", uploader: "alice" },
  { name: "Electric bill March.pdf", drive: "mine", path: "Finance", uploader: "alice", text: "Pacific Power statement, amount due." },
  { name: "Secret budget.xlsx", drive: "bobs", uploader: "bob" },
  { name: "Old budget draft.xlsx", drive: "mine", path: "Finance", uploader: "alice", trashed: true },
  { name: "Budget in progress.xlsx", drive: "mine", path: "Finance", uploader: "alice", uploading: true },

  // Photos and video.
  { name: "IMG_2026_birthday-party.jpg", drive: "mine", path: "Photos", uploader: "alice", tags: ["birthday", "party"] },
  { name: "IMG_1999_beach.jpg", drive: "family", path: "Photos", uploader: "dad", people: ["Clinton", "Grandpa"], place: "Cannon Beach" },
  { name: "Vegetable garden.jpg", drive: "family", path: "Photos", uploader: "mom" },
  { name: "Holiday card 2019.jpg", drive: "family", path: "Photos", uploader: "mom", modified: "2019-12-01" },
  { name: "Holiday card 2020.jpg", drive: "family", path: "Photos", uploader: "mom", modified: "2020-12-01" },
  { name: "Wedding video.mov", drive: "family", path: "Videos", uploader: "dad", description: "Mom and Dad's wedding, June 1985" },
  { name: "Piano recital.mov", drive: "family", path: "Videos", uploader: "dad" },

  // Documents.
  { name: "Résumé.docx", drive: "mine", path: "Documents", uploader: "alice" },
  { name: "Beach house lease.pdf", drive: "mine", path: "Documents", uploader: "alice", text: "Lease agreement for the beach house on Ocean Avenue." },
  { name: "Insurance policy.pdf", drive: "mine", path: "Documents", uploader: "alice", text: "Homeowners insurance policy. Deductible and coverage limits." },
  { name: "Car insurance card.pdf", drive: "mine", path: "Documents", uploader: "alice" },
  { name: "Passport scan.pdf", drive: "mine", path: "Documents", uploader: "alice" },
  { name: "notes.txt", drive: "mine", uploader: "alice", text: "Call about the passport renewal appointment next week." },
  { name: "Birth certificate.pdf", drive: "family", path: "Records", uploader: "mom" },
  { name: "Marriage certificate.pdf", drive: "family", path: "Records", uploader: "mom" },
  { name: "Family tree.pdf", drive: "family", path: "Records", uploader: "dad", description: "Genealogy going back to 1850" },
  { name: "Medical records.pdf", drive: "mine", path: "Health", uploader: "alice", text: "Vaccination record: measles, tetanus booster." },
  { name: "Vaccination card.jpg", drive: "mine", path: "Health", uploader: "alice" },

  // School, garden, the house.
  { name: "Report card 1995.pdf", drive: "family", path: "School", uploader: "mom", text: "Clinton: reading excellent, math good." },
  { name: "Garden plans.pdf", drive: "family", uploader: "mom", tags: ["garden"], description: "Vegetable garden layout for spring" },
  { name: "Dad's toolbox inventory.xlsx", drive: "family", uploader: "dad" },
  { name: "Mom's address book.pdf", drive: "family", uploader: "mom" },
];

export const CASES: RelevanceCase[] = [
  // The name wins (R41).
  { q: "apple pie", first: "Apple pie.pdf", before: ["Apple pie.pdf", "Thanksgiving menu.docx"], why: "exact name beats the same words inside another file" },
  { q: "wedding", first: "Wedding video.mov", why: "name match" },
  { q: "resume", first: "Résumé.docx", why: "accents don't matter" },
  { q: "birthday", first: "IMG_2026_birthday-party.jpg", why: "words inside camera-style names are found" },
  { q: "tax 2024", first: "Tax Return 2024.pdf", top3: ["Tax Return 2024.pdf", "W-2 2024.pdf"], why: "every word in the name beats some" },
  { q: "insurance", top3: ["Insurance policy.pdf", "Car insurance card.pdf"], why: "name matches lead" },
  { q: "certificate", top3: ["Birth certificate.pdf", "Marriage certificate.pdf"], why: "name matches lead" },
  { q: "passport", first: "Passport scan.pdf", before: ["Passport scan.pdf", "notes.txt"], why: "name beats content" },
  { q: "vaccination", first: "Vaccination card.jpg", before: ["Vaccination card.jpg", "Medical records.pdf"], why: "name beats content" },
  { q: "grandma", first: "Grandma's Recipes", top3: ["Grandma's Recipes", "Apple pie.pdf"], why: "the folder by name, then what's in it (path)" },
  { q: "mom", first: "Mom's address book.pdf", why: "name beats uploader" },

  // Metadata ranks next, then content (R41).
  { q: "cannon beach", first: "IMG_1999_beach.jpg", why: "the place, plus a word of the name" },
  { q: "genealogy", first: "Family tree.pdf", why: "description" },
  { q: "garden", first: "Garden plans.pdf", top3: ["Garden plans.pdf", "Vegetable garden.jpg"], why: "name plus tag plus description beats name alone" },
  { q: "1040", first: "Tax Return 2024.pdf", why: "found by text inside the file" },
  { q: "pumpkin", first: "Thanksgiving menu.docx", why: "content only, still found" },

  // Typos and prefixes (R42).
  { q: "aple pie", first: "Apple pie.pdf", why: "one typo" },
  { q: "insurnce", top3: ["Insurance policy.pdf", "Car insurance card.pdf"], why: "one typo" },
  { q: "recip", top3: ["Grandma's Recipes", "Recipe box.jpg", "Recipes to try.docx"], why: "prefix as you type (the photo also has a recipes tag)" },
  { q: "vacc", first: "Vaccination card.jpg", why: "prefix as you type" },

  // Access and state (R45).
  { q: "budget", top3: ["Budget 2025.xlsx", "Budget presentation.pptx"], mustNot: ["Secret budget.xlsx", "Old budget draft.xlsx", "Budget in progress.xlsx"], why: "not Bob's, not trashed, not still uploading" },

  // Filters (R44).
  { q: "type:pdf beach", first: "Beach house lease.pdf", mustNot: ["IMG_1999_beach.jpg"], why: "type filter" },
  { q: "owner:mom recipes", first: "Grandma's Recipes", mustNot: ["Recipes to try.docx"], why: "owner filter keeps Mom's things" },
  { q: "in:Family garden", first: "Garden plans.pdf", mustNot: ["Budget 2025.xlsx"], why: "drive filter" },
  { q: "holiday before:2020", first: "Holiday card 2019.jpg", mustNot: ["Holiday card 2020.jpg"], why: "date filter" },
  { q: "type:video", top3: ["Wedding video.mov", "Piano recital.mov"], why: "filters alone list matches" },
  { q: "owner:bob", none: true, why: "Bob's things are his" },
];
