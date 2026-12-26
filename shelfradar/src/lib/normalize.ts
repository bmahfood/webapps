export function normalizeTitle(rawTitle: string | null | undefined): string {
  if (!rawTitle) return "";
  return String(rawTitle)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\band\b/g, " ")
    .split(/[:–—]/)[0]
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(
      /\b(a novel|a memoir|large print|movie tie[- ]?in|media tie[- ]?in|kindle edition|paperback|hardcover|audiobook|classroom edition|deluxe edition|illustrated edition|anniversary edition|collector'?s edition|part one|part two|volume \d+|vol \d+)\b/g,
      " ",
    )
    .replace(/^(the|a|an)\s+/i, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizePerson(raw: string | null | undefined): string {
  if (!raw) return "";
  return String(raw)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function namesMatch(a: string, b: string): boolean {
  const na = normalizePerson(a);
  const nb = normalizePerson(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const aParts = na.split(" ");
  const bParts = nb.split(" ");
  if (aParts.length >= 2 && bParts.length >= 2) {
    return aParts[0] === bParts[0] && aParts[aParts.length - 1] === bParts[bParts.length - 1];
  }
  return na.includes(nb) || nb.includes(na);
}

export function workKey(author: string, title: string): string {
  return `${normalizePerson(author)}::${normalizeTitle(title)}`;
}

export function primaryAuthorName(rawAuthor: string): string {
  return String(rawAuthor || "")
    .split(/;| and | & |,/i)[0]
    .trim();
}

export function parseDate(value: string | null | undefined): { iso: string | null; year: number | null } {
  if (!value) return { iso: null, year: null };
  const raw = String(value).trim();
  const isoMatch = raw.match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = isoMatch[2] ?? "01";
    const day = isoMatch[3] ?? "01";
    return { iso: `${isoMatch[1]}-${month}-${day}`, year };
  }
  const yearMatch = raw.match(/\b(1[5-9]\d{2}|20\d{2}|21\d{2})\b/);
  if (yearMatch) {
    return { iso: `${yearMatch[1]}-01-01`, year: Number(yearMatch[1]) };
  }
  return { iso: null, year: null };
}

export function languageCode(raw: string | null | undefined): string {
  if (!raw) return "";
  const value = String(raw).trim().toLowerCase();
  const map: Record<string, string> = {
    en: "en",
    eng: "en",
    english: "en",
    es: "es",
    spa: "es",
    spanish: "es",
    fr: "fr",
    fre: "fr",
    fra: "fr",
    french: "fr",
    de: "de",
    ger: "de",
    deu: "de",
    german: "de",
    it: "it",
    ita: "it",
    italian: "it",
    pt: "pt",
    "pt-br": "pt",
    por: "pt",
    portuguese: "pt",
    und: "Other",
    un: "und",
    nl: "nl",
    dut: "nl",
    nld: "nl",
    ja: "ja",
    jpn: "ja",
    zh: "zh",
    chi: "zh",
    ko: "ko",
    kor: "ko",
    ru: "ru",
    rus: "ru",
    pl: "pl",
    pol: "pl",
    sv: "sv",
    swe: "sv",
    tr: "tr",
    tur: "tr",
    hu: "hu",
    hun: "hu",
    cs: "cs",
    cze: "cs",
    el: "el",
    gre: "el",
  };
  return map[value] || (value.length === 2 || value.length === 3 ? value.slice(0, 2) : value);
}

export function languageLabel(code: string): string {
  const labels: Record<string, string> = {
    en: "English",
    es: "Spanish",
    fr: "French",
    de: "German",
    it: "Italian",
    pt: "Portuguese",
    nl: "Dutch",
    ja: "Japanese",
    zh: "Chinese",
    ko: "Korean",
    ru: "Russian",
    pl: "Polish",
    sv: "Swedish",
    tr: "Turkish",
    hu: "Hungarian",
    cs: "Czech",
    el: "Greek",
    da: "Danish",
    fi: "Finnish",
    hr: "Croatian",
    sr: "Serbian",
    no: "Norwegian",
    ca: "Catalan",
    id: "Indonesian",
    ro: "Romanian",
    sk: "Slovak",
    und: "Other",
  };
  return labels[code] || code.toUpperCase();
}
