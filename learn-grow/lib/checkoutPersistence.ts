"use client";

export interface PersistedCheckoutSelection {
  plan: "single" | "quarterly" | "kit" | "school" | "combo";
  courseId?: string;
  comboId?: string;
  kit?: string;
  url: string;
  savedAt: number;
}

const CHECKOUT_STORAGE_KEY = "lg_pending_checkout";
const CHECKOUT_SESSION_KEY = "lg_checkout_session_id";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function saveCheckoutSelection(selection: Omit<PersistedCheckoutSelection, "savedAt">): void {
  if (typeof window === "undefined") return;
  try {
    const payload: PersistedCheckoutSelection = {
      ...selection,
      savedAt: Date.now(),
    };
    const serialized = JSON.stringify(payload);
    localStorage.setItem(CHECKOUT_STORAGE_KEY, serialized);
    sessionStorage.setItem(CHECKOUT_STORAGE_KEY, serialized);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCheckoutSelection(): PersistedCheckoutSelection | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      sessionStorage.getItem(CHECKOUT_STORAGE_KEY) ||
      localStorage.getItem(CHECKOUT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedCheckoutSelection;
    if (!parsed || !parsed.plan || (Date.now() - (parsed.savedAt || 0)) > MAX_AGE_MS) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearCheckoutSelection(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(CHECKOUT_STORAGE_KEY);
    sessionStorage.removeItem(CHECKOUT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function getOrCreateCheckoutSessionKey(): string {
  if (typeof window === "undefined") return "ssr";
  try {
    const existing = localStorage.getItem(CHECKOUT_SESSION_KEY);
    if (existing) return existing;
    const generated = `chk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(CHECKOUT_SESSION_KEY, generated);
    return generated;
  } catch {
    return `chk-${Date.now()}`;
  }
}

/**
 * Resolve where to send the user after login / registration / OAuth.
 * Explicit safe relative `?redirect=...` wins, then any persisted pending
 * checkout selection, then the default role dashboard.
 */
export function resolvePostAuthRedirect(
  explicitRedirect?: string | null,
  fallbackUrl: string = "/student"
): string {
  if (explicitRedirect && explicitRedirect.startsWith("/") && !explicitRedirect.startsWith("//")) {
    // If bare `/checkout` was passed without params, restore richer persisted checkout URL if present
    if (explicitRedirect === "/checkout" || explicitRedirect === "/checkout/") {
      const saved = loadCheckoutSelection();
      if (saved?.url && saved.url.startsWith("/checkout")) {
        return saved.url;
      }
    }
    return explicitRedirect;
  }

  const saved = loadCheckoutSelection();
  if (saved?.url && saved.url.startsWith("/checkout")) {
    return saved.url;
  }

  return fallbackUrl;
}
