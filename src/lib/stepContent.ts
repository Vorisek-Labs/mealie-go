// Splits recipe step text into plain text and the images embedded in it.
//
// Mealie's web editor appends `<img src="/api/media/recipes/{id}/assets/{file}"
// height="100%" width="100%"/>` to a step's text when a photo is dropped on it
// (absolute URL when copied from the attachments list or written by v2
// servers). Markdown images (`![alt](url)`) render there too. This is not a
// markdown renderer: everything that isn't an image is passed through as is.

export interface StepImage {
  type: 'image';
  uri: string;
  alt: string;
  // True only for media on the user's own Mealie server. The Bearer token must
  // never be sent anywhere else: step text is written by scrapers and other
  // group members, so an image URL in it can point at any host.
  isMealieMedia: boolean;
}

export type StepSegment = { type: 'text'; text: string } | StepImage;

const IMAGE_PATTERN = /<img\b(?:[^>"']|"[^"]*"|'[^']*')*>|!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/gi;
const MEDIA_PATH = /^\/api\/media\/recipes\/[^?#]+/i;

function attribute(tag: string, name: string): string {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag);
  return decodeEntities((match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim());
}

function decodeEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function resolveImage(src: string, alt: string, serverUrl: string): StepImage | null {
  const base = serverUrl.replace(/\/+$/, '');
  const absolute = /^https?:\/\/[^/?#]+([^?#]*)/i.exec(src);
  const path = absolute ? absolute[1] : src;

  // Any Mealie media path is loaded from the server the app is signed in to,
  // whatever host the URL names: people embed images over a LAN address and
  // then open the recipe through their public one. `..` could climb out of the
  // media folder, so those are refused.
  const media = MEDIA_PATH.exec(path);
  if (media) {
    if (!base || /(?:^|\/)(?:\.|%2e){2}(?:\/|$)/i.test(media[0])) return null;
    return { type: 'image', uri: `${base}${encodeSpaces(media[0])}`, alt, isMealieMedia: true };
  }
  if (absolute) return { type: 'image', uri: encodeSpaces(src), alt, isMealieMedia: false };
  return null;
}

function encodeSpaces(url: string): string {
  return url.replace(/ /g, '%20');
}

export function parseStepContent(text: string | null | undefined, serverUrl: string): StepSegment[] {
  const source = text ?? '';
  const segments: StepSegment[] = [];
  const pushText = (value: string) => {
    const trimmed = value.trim();
    if (trimmed) segments.push({ type: 'text', text: trimmed });
  };

  let last = 0;
  for (const match of source.matchAll(IMAGE_PATTERN)) {
    const isTag = match[0].startsWith('<');
    const image = resolveImage(
      isTag ? attribute(match[0], 'src') : match[2],
      isTag ? attribute(match[0], 'alt') : match[1],
      serverUrl,
    );
    pushText(source.slice(last, match.index));
    if (image) segments.push(image);
    last = match.index + match[0].length;
  }
  // Untouched when there is no image, so ordinary steps keep their exact text.
  if (last === 0) return source ? [{ type: 'text', text: source }] : [];
  pushText(source.slice(last));
  return segments;
}

// For places that can only show text (the PDF export).
export function stepTextOnly(text: string | null | undefined): string {
  return parseStepContent(text, '')
    .flatMap(segment => segment.type === 'text' ? [segment.text] : [])
    .join('\n');
}
