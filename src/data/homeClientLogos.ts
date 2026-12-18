import curation from './homeClientLogoCuration.json';

export type HomeClientRow = {
  id: string;
  name: string;
  name_en: string | null;
  image_url: string | null;
  logo_url: string | null;
};

export type HomeClientLogo = Pick<HomeClientRow, 'id' | 'name' | 'name_en'> & { src: string };

// Temporary bridge for visually reviewed legacy data. Match the row AND the reviewed
// image: a new cover should never become a homepage logo by accident. If an old
// placeholder is replaced with an explicit logo, the new URL is eligible as usual.
const reviewedCovers = new Map(Object.entries(curation.legacyCovers));
const nonLogos = new Map(Object.entries(curation.excludedLegacyLogos));
const coverOrder = new Map([...reviewedCovers.keys()].map((id, index) => [id, index]));

function normalizeName(name: string) {
  const key = name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const aliases: Record<string, string> = {
    prime: 'primedentalcare',
    azamdetalclinic: 'azamdentalclinic',
    infixsport: 'infix',
    drgehadfawzy: 'drgehadfawzyfertiscope',
  };
  return aliases[key] ?? key;
}

function imageUrl(value: string | null) {
  try {
    const url = new URL(value?.trim() || '');
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function selectHomeClientLogos(rows: HomeClientRow[]): HomeClientLogo[] {
  const explicit: HomeClientLogo[] = [];
  const covers: HomeClientLogo[] = [];
  for (const { id, name, name_en, logo_url, image_url } of rows) {
    const logo = imageUrl(logo_url);
    if (logo && logo !== imageUrl(nonLogos.get(id) ?? null)) {
      explicit.push({ id, name, name_en, src: logo });
      continue;
    }
    const reviewedCover = imageUrl(reviewedCovers.get(id) ?? null);
    if (reviewedCover && reviewedCover === imageUrl(image_url)) {
      covers.push({ id, name, name_en, src: reviewedCover });
    }
  }
  covers.sort((a, b) => coverOrder.get(a.id)! - coverOrder.get(b.id)!);

  const seenNames = new Set<string>();
  const seenImages = new Set<string>();
  return [...explicit, ...covers].filter(({ name, name_en, src }) => {
    const names = [name, name_en].flatMap(value => value ? [normalizeName(value)] : []).filter(Boolean);
    if (!names.length || names.some(key => seenNames.has(key)) || seenImages.has(src)) return false;
    names.forEach(key => seenNames.add(key));
    seenImages.add(src);
    return true;
  });
}
