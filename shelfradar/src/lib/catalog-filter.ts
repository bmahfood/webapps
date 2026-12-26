import { languageCode, namesMatch, normalizeTitle } from "./normalize";

const JUNK_PATTERNS: RegExp[] = [
  /\bbox(ed)?\s*sets?\b/i,
  /\bbooks?\s*\d+\s*[-–]\s*\d+\b/i,
  /\b\d+\s*[- ]book\b/i,
  /\bbundle\b/i,
  /\bombibus\b/i,
  /\bomnibus\b/i,
  /\bcollection pack\b/i,
  /\bestuche\b/i,
  /\bcoffret\b/i,
  /\bcofanetto\b/i,
  /\bschuber\b/i,
  /\bslipcase\b/i,
  /\bedici[oó]n estuche\b/i,
  /\bbooks are my happy place\b/i,
  /\b\d+\s*[- ]in[- ]\d+\b/i,
  /\bcollection set\b/i,
  /\b\d+\s+books collection\b/i,
  /\bbox [a-z]/i,
  /\bkit [a-z]/i,
  /\btrilogy\b/i,
  /\bseries\b/i,
  /\blarge type\b/i,
  /^untitled\d*/i,
  /#\d+\s*[-–]\s*\d+/,
  /\bdramatized adaptation\b/i,
  /\bcomplete (series|collection|works|novels|epic)\b/i,
  /\bfloor display\b/i,
  /\bw\/\s*riser\b/i,
  /\bwith riser\b/i,
  /\bprepack\b/i,
  /\bcounterpack\b/i,
  /\bdumpbin\b/i,
  /\bretail display\b/i,
  /\bcoloring book\b/i,
  /\bcolouring book\b/i,
  /\bactivity book\b/i,
  /\bstudy guide\b/i,
  /\bsummary of\b/i,
  /\bsummar(y|ies)\b/i,
  /\bworkbook\b/i,
  /\bcompanion\b/i,
  /\bsparknotes\b/i,
  /\bcliffsnotes\b/i,
  /\bconversation starters\b/i,
  /\btrivia(?:\s+book)?\b/i,
  /\banalysis of\b/i,
  /\bunofficial\b/i,
  /\bteacher('?s)? guide\b/i,
  /\blesson plan\b/i,
  /\bcalendar\b/i,
  /\bjournal\b/i,
  /\bnotebook\b/i,
  /\bposter\b/i,
  /,\s*part\s*\d+\b/i,
  /\btome\s*\d+\b/i,
  /\bvolume\s*\d+\b/i,
  /\bosa\s+[ivx\d]+\b/i,
  /\bbook club kit\b/i,
  /\blove tale\b/i,
  /\bfree preview\b/i,
  /\bfirst \d+ chapters\b/i,
  /\bexcerpt\b/i,
  /\bsample chapters?\b/i,
  /\bas pets\b/i,
  /\bguide to the selection\b/i,
  /\bbible dictionary\b/i,
  /\bencyclopedia of\b/i,
];

const ANTHOLOGY_HINTS = [
  /\banthology\b/i,
  /\bbest american\b/i,
  /\bstories edited\b/i,
  /\bforeword by\b/i,
];

export type CatalogCandidate = {
  title: string;
  authors: string[];
  language?: string | null;
  publishedDate?: string | null;
  publishedYear?: number | null;
  isbn?: string | null;
  coverUrls?: string[];
  description?: string | null;
  source: string;
};

const ENGLISH_MARKERS = /\b(the|of|and|with|from|your|my|into|about|for|who|what|when|where)\b/i;

const ENGLISH_WORDS = new Set(
  `a an the of and or to in on for with from by at as is it its my your our their
  who what when where why how not no yes me you he she we they this that these those
  into about after before over under again once here there all any both each few more
  most other some such only own same so than too very can will just should now
  book books novel story stories life love last first new old good great big little
  dark light night day world house home girl boy man woman people place way time
  project hail mary martian happy beach read lovers vacation summer winter spring
  autumn frost snow storm rain fire water earth sky star stars moon sun wind truth
  war peace king queen lord lady city town road street door doors window heart
  mind secret secrets lost found run running upgrade pines wayward recursion
  abandon famous reset serial desert locked hunting season snowbound stirred
  perfect little red fully loaded break confidence good behavior eerie remaking
  summer meteorologist unconditional pushed far belly beast bad girl pain others
  cylinder sunbird wild justice sunset key last town egg other randomize
  cheshire crossing consulting criminal saves galaxy moriarty yuri gagarin
  atmosphere carrie soto back maybe another forever interrupted true loves
  seven husbands evelyn hugo daisy jones malibu rising evidence affair
  million junes split fell splendor hello girls funny beautiful modern classic
  vacation love split world sky looked songs dead dog dragon fires december
  wandersail girl who up king lopen first elsecaller alethkar boring ever
  original tailored realities dragonsteel prime isles emberdark nightmare
  painter yumi tress emerald sea sunlit man wind oathbringer rhythm words
  radiance well ascension hero ages final empire alloy law shadows self bands
  mourning lost metal edgedancer dawnshard calamity firefight steelheart
  starsight skyward cytonic defiant redawn sunreach rithmatist emperor soul
  warbreaker elantris mistborn arcanum unbounded cosmere collection legion
  alcatraz evil librarians bastille dark talent scrivener bones shattered lens
  frugal wizard handbook surviving medieval england most boring book ever
  horizon astronaut tale vacation people meet`.split(/\s+/),
);

const FOREIGN_MARKERS: Array<[RegExp, string]> = [
  [/\b(edici[oó]n|estuche|marciano|proyecto|siempre|felices|ilimitado|los|las|del|una)\b/i, "es"],
  [/\b(projet|derni[eè]re|seul|voie|rois|les|des|une|dans)\b/i, "fr"],
  [/\b(marsianer|astronaut|herz|der|die|das|und|eine)\b/i, "de"],
  [/\b(sopravvissuto|marziano|sette|mariti|scusa|improvviso|gli|della)\b/i, "it"],
  [/\b(projeto|edi[cç][aã]o|liga|lei|amores|verdadeiros|maridos|doidos|lugar feliz|sem volta)\b/i, "pt"],
  [/\b(sterrenvlucht|vlucht|het|een)\b/i, "nl"],
  [/\b(viimeinen|valtakunta|ylenemisen|kaivo)\b/i, "fi"],
  [/\b(sahte|bellek|belki|baska|hayatta|evet|sonsuza|karanlik)\b/i, "tr"],
  [/\b(powraca|mroczna|zaginiony)\b/i, "pl"],
  [/\b(flammer|malibu i)\b/i, "da"],
  [/\b(marsovac|smaragdnog|frcokla|mora)\b/i, "hr"],
  [/\b(slova|paprsku)\b/i, "cs"],
  [/\b(artemisa|proiectul|marsboeren|marsi|atmosfera|amore|vacanza|lacero)\b/i, "und"],
  [/\b(gestohlene|psychose|verlaten)\b/i, "und"],
  [/\bosa\b/i, "fi"],
  [/\btome\b/i, "fr"],
  [/[ąćęłńóśźż]/i, "pl"],
  [/[ăâîșț]/i, "ro"],
  [/[áéíóöőúüű]/i, "hu"],
];

const ISBN_GROUPS: Array<[string, string]> = [
  ["0", "en"],
  ["1", "en"],
  ["2", "fr"],
  ["3", "de"],
  ["4", "ja"],
  ["5", "ru"],
  ["7", "zh"],
  ["80", "cs"],
  ["82", "no"],
  ["83", "pl"],
  ["84", "es"],
  ["85", "pt"],
  ["86", "sr"],
  ["87", "da"],
  ["88", "it"],
  ["89", "ko"],
  ["90", "nl"],
  ["91", "sv"],
  ["605", "tr"],
  ["951", "fi"],
  ["952", "fi"],
  ["953", "hr"],
  ["954", "bg"],
  ["961", "sl"],
  ["963", "hu"],
  ["972", "pt"],
  ["973", "ro"],
  ["975", "tr"],
  ["989", "pt"],
];

export function isJunkTitle(title: string): boolean {
  const value = title.trim();
  if (!value) return true;
  if (JUNK_PATTERNS.some((pattern) => pattern.test(value))) return true;
  if (ANTHOLOGY_HINTS.some((pattern) => pattern.test(value))) return true;
  const slashParts = value.split(/\s\/\s/).map((part) => part.trim()).filter(Boolean);
  if (slashParts.length >= 2 && slashParts.every((part) => part.split(" ").length <= 8)) {
    return true;
  }
  const tokens = value.split(/\s+/);
  if (tokens.length >= 4 && tokens.filter((token) => token.length === 1).length >= 3) return true;
  return false;
}

export function isPrimaryAuthor(authors: string[], trackedAuthor: string): boolean {
  if (!authors.length) return false;
  return namesMatch(authors[0], trackedAuthor);
}

export function looksNonEnglish(title: string): boolean {
  return /[^\u0000-\u007f]/.test(title.replace(/[’‘“”–—]/g, ""));
}

export function stronglyEnglishTitle(title: string): boolean {
  return ENGLISH_MARKERS.test(title);
}

export function englishTokenRatio(title: string): number {
  const tokens = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token && !/^\d+$/.test(token));
  if (!tokens.length) return 0;
  const hits = tokens.filter((token) => ENGLISH_WORDS.has(token)).length;
  return hits / tokens.length;
}

export function isbnLanguage(isbn: string | null | undefined): string {
  if (!isbn) return "";
  const digits = isbn.replace(/[^0-9Xx]/g, "");
  let body = "";
  if (digits.length === 13 && (digits.startsWith("978") || digits.startsWith("979"))) {
    body = digits.slice(3);
  } else if (digits.length === 10) {
    body = digits;
  } else {
    return "";
  }
  const ranked = [...ISBN_GROUPS].sort((a, b) => b[0].length - a[0].length);
  for (const [prefix, code] of ranked) {
    if (body.startsWith(prefix)) return code;
  }
  return "";
}

export function inferLanguageFromTitle(title: string): string {
  if (looksNonEnglish(title)) return "und";
  if (stronglyEnglishTitle(title)) return "en";
  if (englishTokenRatio(title) < 0.5) {
    if (/^(el|la|los|las)\b/i.test(title) || /\b(de la|de los|de las|islas|sombras|identidad)\b/i.test(title)) return "es";
    if (/^(uma|um|os|as)\b/i.test(title) || /\b(vida|supenso)\b/i.test(title)) return "pt";
    if (/^(le|les|un|une)\b/i.test(title)) return "fr";
    if (/^(der|die|das|ein|eine)\b/i.test(title)) return "de";
    if (/^(il|lo|gli)\b/i.test(title)) return "it";
  }
  for (const [pattern, code] of FOREIGN_MARKERS) {
    if (pattern.test(title)) return code;
  }
  if (/[àâçèêëîïôùûüÿœæ]/i.test(title)) return "fr";
  if (/[ñ¿¡]/i.test(title)) return "es";
  if (englishTokenRatio(title) < 0.5 && /\b(de|del|da|do|dos|das|di|van|von)\b/i.test(title)) return "und";
  return "en";
}

export function lacksEnglishContentWords(title: string): boolean {
  if (stronglyEnglishTitle(title)) return false;
  const content = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token && !["a", "an", "the", "and", "of"].includes(token) && !/^\d+$/.test(token));
  return content.length >= 2 && content.every((token) => !ENGLISH_WORDS.has(token));
}

export function resolveLanguage(input: {
  title: string;
  language?: string | null;
  isbn?: string | null;
}): string {
  const inferred = inferLanguageFromTitle(input.title);
  if (inferred !== "en") return inferred;
  const coded = languageCode(input.language);
  if (coded && coded !== "en" && coded !== "und") return coded;
  const fromIsbn = isbnLanguage(input.isbn);
  if (
    fromIsbn &&
    fromIsbn !== "en" &&
    !stronglyEnglishTitle(input.title) &&
    englishTokenRatio(input.title) < 0.5
  ) {
    return fromIsbn;
  }
  if (coded === "en" || !coded) return "en";
  return coded;
}

export function candidateLanguage(candidate: CatalogCandidate): string {
  return resolveLanguage(candidate);
}

export function keepCandidate(candidate: CatalogCandidate, trackedAuthor: string): boolean {
  if (isJunkTitle(candidate.title)) return false;
  if (!normalizeTitle(candidate.title)) return false;
  if (!isPrimaryAuthor(candidate.authors, trackedAuthor)) return false;
  const authorBlob = candidate.authors.join(" ").toLowerCase();
  if (/\b(summary|summaries|easy reads|study guide|supersummary)\b/i.test(authorBlob)) return false;
  return true;
}
