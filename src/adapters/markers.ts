export interface MarkerDelimiters {
  start: string;
  end: string;
}

export const HTML_MARKERS: MarkerDelimiters = {
  start: "<!-- oneconnect:start -->",
  end: "<!-- oneconnect:end -->",
};

export const HASH_MARKERS: MarkerDelimiters = {
  start: "# oneconnect:start",
  end: "# oneconnect:end",
};

export function getMarkers(style: "html" | "hash" = "html"): MarkerDelimiters {
  return style === "hash" ? HASH_MARKERS : HTML_MARKERS;
}

export function detectEol(text: string): "\r\n" | "\n" {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

export function hasIntactMarkers(
  content: string,
  style: "html" | "hash" = "html",
): boolean {
  const { start, end } = getMarkers(style);
  const startIdx = content.indexOf(start);
  if (startIdx === -1) return false;
  const endIdx = content.indexOf(end, startIdx + start.length);
  return endIdx !== -1;
}

export interface UpsertResult {
  content: string;
  created: boolean;
  changed: boolean;
  originalTrailing: string | null;
}

/**
 * Inserts or updates a marker-wrapped block inside existing file content
 * without altering user content outside the markers.
 */
export function upsertMarkerBlock(
  existingContent: string | null,
  innerBody: string,
  style: "html" | "hash" = "html",
): UpsertResult {
  const { start, end } = getMarkers(style);
  const eol = existingContent ? detectEol(existingContent) : "\n";
  const normalizedBody = innerBody.trim().replace(/\r?\n/g, eol);
  const wrapped = `${start}${eol}${normalizedBody}${eol}${end}`;

  if (existingContent === null) {
    return {
      content: `${wrapped}${eol}`,
      created: true,
      changed: true,
      originalTrailing: null,
    };
  }

  const startIdx = existingContent.indexOf(start);
  const endIdx =
    startIdx !== -1
      ? existingContent.indexOf(end, startIdx + start.length)
      : -1;

  if (startIdx !== -1 && endIdx !== -1) {
    const before = existingContent.slice(0, startIdx);
    const after = existingContent.slice(endIdx + end.length);
    const next = `${before}${wrapped}${after}`;
    return {
      content: next,
      created: false,
      changed: next !== existingContent,
      originalTrailing: null,
    };
  }

  if (existingContent.length === 0) {
    return {
      content: `${wrapped}${eol}`,
      created: false,
      changed: true,
      originalTrailing: "",
    };
  }

  const trailingMatch = existingContent.match(/(?:\r\n|\n)+$/);
  const originalTrailing = trailingMatch ? trailingMatch[0] : "";
  const baseWithoutTrailing = existingContent.slice(
    0,
    existingContent.length - originalTrailing.length,
  );
  const next = `${baseWithoutTrailing}${eol}${eol}${wrapped}${eol}`;

  return {
    content: next,
    created: false,
    changed: next !== existingContent,
    originalTrailing,
  };
}

export interface RemoveResult {
  content: string | null;
  removed: boolean;
}

/**
 * Removes a marker-wrapped block, restoring original trailing whitespace
 * when provided (for byte-exact uninstall) or returning null if file should be deleted.
 */
export function removeMarkerBlock(
  existingContent: string,
  options: {
    style?: "html" | "hash";
    wasCreatedByInit?: boolean;
    originalTrailing?: string | null;
  } = {},
): RemoveResult {
  const style = options.style ?? "html";
  const { start, end } = getMarkers(style);
  const startIdx = existingContent.indexOf(start);
  const endIdx =
    startIdx !== -1
      ? existingContent.indexOf(end, startIdx + start.length)
      : -1;

  if (startIdx === -1 || endIdx === -1) {
    return { content: existingContent, removed: false };
  }

  const before = existingContent.slice(0, startIdx);
  const after = existingContent.slice(endIdx + end.length);

  // Clean up whitespace around removed block
  const trimmedBefore = before.replace(/(?:\r\n|\n)+$/, "");
  const trimmedAfter = after.replace(/^(?:\r\n|\n)+/, "");

  if (trimmedBefore === "" && trimmedAfter === "") {
    if (options.wasCreatedByInit) {
      return { content: null, removed: true };
    }
    if (typeof options.originalTrailing === "string") {
      return { content: options.originalTrailing, removed: true };
    }
    return { content: "", removed: true };
  }

  if (trimmedBefore !== "" && trimmedAfter === "") {
    const trailing =
      typeof options.originalTrailing === "string"
        ? options.originalTrailing
        : detectEol(existingContent);
    return { content: `${trimmedBefore}${trailing}`, removed: true };
  }

  if (trimmedBefore === "" && trimmedAfter !== "") {
    return { content: trimmedAfter, removed: true };
  }

  const eol = detectEol(existingContent);
  return { content: `${trimmedBefore}${eol}${eol}${trimmedAfter}`, removed: true };
}
