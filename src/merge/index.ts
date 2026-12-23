type MousePrefs = {
  click?: boolean;
  scroll?: boolean;
  drag?: boolean;
  hover?: boolean;
};

type InteractionPrefs = {
  keyboard?: string[];
  mouse?: MousePrefs;
};

type DisplayPrefs = {
  scaling?: string;
  margin?: unknown;
  background?: string;
  autoplay?: boolean;
  loop?: boolean;
  imageRendering?: string;
  interaction?: InteractionPrefs;
  userOverrides?: Record<string, boolean>;
};

type DisplayControls = {
  scaling?: string;
  margin?: unknown;
  background?: string;
  autoplay?: boolean;
  loop?: boolean;
  imageRendering?: string;
  interaction?: unknown;
};

type DefaultsLike = { display?: DisplayPrefs | null } | DisplayPrefs | null | undefined;
type RefLike =
  | { controls?: { display?: DisplayControls | null } | null }
  | DisplayControls
  | null
  | undefined;
type ItemLike =
  | {
      override?: string | Record<string, unknown> | null;
      display?: DisplayPrefs | null;
      inlineManifest?: unknown;
    }
  | null
  | undefined;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function hasMargin(value: unknown) {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.length > 0;
  if (typeof value === 'number') return true;
  return false;
}

function cloneDisplay(display: DisplayPrefs): DisplayPrefs {
  const out: DisplayPrefs = { ...display };
  if (display.interaction) {
    out.interaction = { ...display.interaction };
    if (display.interaction.keyboard) {
      out.interaction.keyboard = [...display.interaction.keyboard];
    }
    if (display.interaction.mouse) {
      out.interaction.mouse = { ...display.interaction.mouse };
    }
  }
  if (display.userOverrides) {
    out.userOverrides = { ...display.userOverrides };
  }
  return out;
}

function overlayDisplay(dst: DisplayPrefs, src: DisplayPrefs) {
  if (src.scaling) dst.scaling = src.scaling;
  if (hasMargin(src.margin)) dst.margin = src.margin;
  if (src.background) dst.background = src.background;
  if (src.autoplay !== undefined) dst.autoplay = src.autoplay;
  if (src.loop !== undefined) dst.loop = src.loop;
  if (src.imageRendering) dst.imageRendering = src.imageRendering;
  if (src.interaction) {
    if (!dst.interaction) dst.interaction = {};
    // An empty list is a value too ("no keys allowed") and replaces the inherited one.
    if (src.interaction.keyboard) {
      dst.interaction.keyboard = [...src.interaction.keyboard];
    }
    if (src.interaction.mouse) {
      if (!dst.interaction.mouse) dst.interaction.mouse = {};
      const m = dst.interaction.mouse;
      const sm = src.interaction.mouse;
      // `false` is a value: an item must be able to turn off a flag that defaults enabled.
      if (sm.click !== undefined) m.click = sm.click;
      if (sm.scroll !== undefined) m.scroll = sm.scroll;
      if (sm.drag !== undefined) m.drag = sm.drag;
      if (sm.hover !== undefined) m.hover = sm.hover;
    }
  }
  if (src.userOverrides && Object.keys(src.userOverrides).length > 0) {
    dst.userOverrides = { ...(dst.userOverrides ?? {}), ...src.userOverrides };
  }
}

function parseRefInteraction(raw: unknown): InteractionPrefs | 'invalid' {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) return 'invalid';

  const obj = raw as Record<string, unknown>;
  const out: InteractionPrefs = {};

  if ('keyboard' in obj) {
    if (!Array.isArray(obj.keyboard) || !obj.keyboard.every(value => typeof value === 'string')) {
      return 'invalid';
    }
    out.keyboard = [...obj.keyboard];
  }

  if ('mouse' in obj) {
    if (obj.mouse === null) {
      return out;
    }
    if (!isRecord(obj.mouse)) return 'invalid';
    const mouse: MousePrefs = {};
    for (const key of ['click', 'scroll', 'drag', 'hover'] as const) {
      if (key in obj.mouse) {
        if (typeof obj.mouse[key] !== 'boolean') return 'invalid';
        mouse[key] = obj.mouse[key];
      }
    }
    out.mouse = mouse;
  }

  return out;
}

function applyDisplayJSON(dst: DisplayPrefs, src: DisplayControls) {
  if (src.scaling) dst.scaling = src.scaling;
  if (hasMargin(src.margin)) dst.margin = src.margin;
  if (src.background) dst.background = src.background;
  if (src.autoplay !== undefined) dst.autoplay = src.autoplay;
  if (src.loop !== undefined) dst.loop = src.loop;
  if (src.imageRendering) dst.imageRendering = src.imageRendering;
  if (src.interaction !== undefined && src.interaction !== null) {
    if (!dst.interaction) dst.interaction = {};
    const parsed = parseRefInteraction(src.interaction);
    if (parsed !== 'invalid') {
      if (parsed.keyboard !== undefined) {
        dst.interaction.keyboard = parsed.keyboard;
      }
      // Per flag, not per object: a manifest that names only `click` leaves the other flags as
      // the lower layer set them (ref-manifest §7, last write wins within the same key path).
      if (parsed.mouse !== undefined) {
        dst.interaction.mouse = { ...dst.interaction.mouse, ...parsed.mouse };
      }
    }
  }
}

function isEmptyDisplay(display: DisplayPrefs) {
  return (
    !display.scaling &&
    !hasMargin(display.margin) &&
    !display.background &&
    display.autoplay === undefined &&
    display.loop === undefined &&
    !display.imageRendering &&
    !display.interaction &&
    (!display.userOverrides || Object.keys(display.userOverrides).length === 0)
  );
}

function defaultsDisplay(def: DefaultsLike): DisplayPrefs | null {
  if (!def) return null;
  if (isRecord(def) && 'display' in def) {
    const nested = (def as { display?: DisplayPrefs | null }).display;
    return nested ? cloneDisplay(nested) : null;
  }
  if (isRecord(def)) return cloneDisplay(def as DisplayPrefs);
  return null;
}

function refDisplay(ref: RefLike): DisplayControls | null {
  if (!ref) return null;
  if (isRecord(ref) && 'controls' in ref) {
    const controls = (ref as { controls?: { display?: DisplayControls | null } | null }).controls;
    return controls?.display ?? null;
  }
  if (isRecord(ref)) return ref as DisplayControls;
  return null;
}

function overrideObject(override: unknown): Record<string, unknown> | null {
  const parsed: unknown = typeof override === 'string' ? JSON.parse(override) : override;
  return isRecord(parsed) ? parsed : null;
}

function manifestDisplay(manifest: unknown): DisplayControls | null {
  if (!isRecord(manifest) || !isRecord(manifest.controls)) return null;
  return isRecord(manifest.controls.display)
    ? (manifest.controls.display as DisplayControls)
    : null;
}

/**
 * The manifest that describes an item: the fetched `ref`, else the item's `inlineManifest`
 * (playlists extension §3.6: `ref` is authoritative, the inline copy is the fallback).
 */
export function ManifestForItem<T = unknown>(
  ref: T | null | undefined,
  item: { inlineManifest?: T | null } | null | undefined
): T | null {
  return ref ?? item?.inlineManifest ?? null;
}

/**
 * Resolve an item's display preferences, last write wins per key:
 * defaults → `inlineManifest` → `ref` → `override.display` → `item.display`.
 * `ref` is the fetched manifest; the inline one is read from the item.
 */
export function DisplayForItem(def: DefaultsLike, ref: RefLike, item: ItemLike) {
  const base = defaultsDisplay(def) ?? {};

  const inlineControls = manifestDisplay(item?.inlineManifest);
  if (inlineControls) applyDisplayJSON(base, inlineControls);

  const refControls = refDisplay(ref);
  if (refControls) applyDisplayJSON(base, refControls);

  const overrideObj = overrideObject(item?.override ?? null);
  const overrideDisplay =
    overrideObj && isRecord(overrideObj.display) ? (overrideObj.display as DisplayPrefs) : null;
  if (overrideDisplay) overlayDisplay(base, overrideDisplay);

  if (item?.display) overlayDisplay(base, cloneDisplay(item.display));

  const out = isEmptyDisplay(base) ? null : base;
  return [out, null] as const;
}

type ScalarDefaultsLike = { duration?: unknown; license?: unknown } | null | undefined;
type ScalarItemLike =
  | { duration?: unknown; license?: unknown; override?: unknown }
  | null
  | undefined;

/**
 * Resolve an item's display duration in seconds: the item's own `duration`, else
 * `override.duration`, else `defaults.duration` (§2 inheritance rule; same order as dp1-go). Returns `undefined` when neither is set, in which
 * case the player keeps rendering until externally instructed. Non-numeric or negative values
 * are treated as unset, as the schema forbids them.
 */
export function DurationForItem(def: ScalarDefaultsLike, item: ScalarItemLike) {
  const valid = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  if (valid(item?.duration)) return item.duration;
  const override = overrideObject(item?.override ?? null);
  if (valid(override?.duration)) return override.duration;
  if (valid(def?.duration)) return def.duration;
  return undefined;
}

/**
 * Resolve an item's license mode: the item's own `license`, else `defaults.license`.
 * Returns `undefined` when neither is set; callers decide the policy for that case. The schema
 * annotates `"default": "open"` but no validator applies it, and this helper does not either:
 * silently turning "unset" into "open" would grant access on a document that never said so.
 */
export function LicenseForItem(def: ScalarDefaultsLike, item: ScalarItemLike) {
  const valid = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
  if (valid(item?.license)) return item.license;
  if (valid(def?.license)) return def.license;
  return undefined;
}
