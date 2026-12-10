// Example pool. Prices from Pi 1.8.0's catalog via OpenRouter, read 2026-12-08.
import type { ModelInfo, Tier } from "../types.ts";

export const MODELS: Record<string, ModelInfo> = {
  "anthropic/claude-sonnet-4.6":   { id: "anthropic/claude-sonnet-4.6",   tier: "strong", input: 3.0, read: 0.30, write: 3.75,     output: 15.0, ttlSec: 300, effortChangeResetsMessages: true },
  "anthropic/claude-haiku-4.5":    { id: "anthropic/claude-haiku-4.5",    tier: "middle", input: 1.0, read: 0.10, write: 1.25,     output: 5.0,  ttlSec: 300, effortChangeResetsMessages: true },
  // Pi lists write = 0.083333, below input. Kept as listed on purpose: estimator.writePrice() must correct it (finding F3).
  "google/gemini-2.5-flash-lite":  { id: "google/gemini-2.5-flash-lite",  tier: "cheap",  input: 0.10, read: 0.01, write: 0.083333, output: 0.40, ttlSec: 300, effortChangeResetsMessages: false } // not documented either way; unverified,
};

export const BY_TIER: Record<Tier, string> = {
  strong: "anthropic/claude-sonnet-4.6",
  middle: "anthropic/claude-haiku-4.5",
  cheap: "google/gemini-2.5-flash-lite",
};

export const info = (id: string): ModelInfo => {
  const m = MODELS[id];
  if (!m) throw new Error(`unknown model ${id}`);
  return m;
};
