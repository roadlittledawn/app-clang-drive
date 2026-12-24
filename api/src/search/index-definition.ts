/** The Atlas Search index on `items` (docs/architecture.md: "Search"). Applied by `npm run search-index -w api`. */
export const SEARCH_INDEX = "items_search";

/**
 * Names are split the way people think about them: "IMG_2026_report-final.PDF" is found by "img",
 * "2026", "report", "final" or "pdf", and accents don't matter ("resume" finds "Résumé").
 */
const filename = {
  name: "filename",
  charFilters: [],
  tokenizer: { type: "whitespace" },
  tokenFilters: [
    {
      type: "wordDelimiterGraph",
      delimiterOptions: {
        generateWordParts: true,
        generateNumberParts: true,
        splitOnCaseChange: true,
        splitOnNumerics: true,
        preserveOriginal: true,
        stemEnglishPossessive: true,
      },
    },
    { type: "lowercase" },
    { type: "icuFolding" },
  ],
};

/**
 * For autocomplete, which can't take the word-delimiter filter (a "graph" token stream): split on
 * spaces, underscores, hyphens and dots instead.
 */
const filenamePrefix = {
  name: "filenamePrefix",
  charFilters: [],
  tokenizer: { type: "regexSplit", pattern: "[\\s_.\\-]+" },
  tokenFilters: [{ type: "lowercase" }, { type: "icuFolding" }],
};

const english = { type: "string", analyzer: "lucene.english" } as const;
const token = { type: "token" } as const;

export const searchIndexDefinition = {
  analyzers: [filename, filenamePrefix],
  mappings: {
    // Only what search uses: smaller index, and fields added later don't change ranking by accident.
    dynamic: false,
    fields: {
      name: [
        { type: "string", analyzer: "filename" },
        { type: "autocomplete", analyzer: "filenamePrefix", tokenization: "edgeGram", minGrams: 2, maxGrams: 15, foldDiacritics: true },
      ],
      pathText: { type: "string", analyzer: "filename" },
      uploaderName: { type: "string", analyzer: "lucene.standard" },
      tags: { type: "document", fields: { name: english } },
      description: { type: "document", fields: { value: english } },
      people: english,
      place: english,
      extractedText: english,
      // Filters.
      _id: { type: "objectId" },
      driveId: { type: "objectId" },
      ancestors: { type: "document", fields: { _id: { type: "objectId" } } },
      uploaderId: token,
      kind: token,
      category: token,
      uploadStatus: token,
      trashed: { type: "boolean" },
      modifiedAt: { type: "date" },
    },
  },
};
