import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { showErrorToast } from "@/lib/errorToasts";
import { ApiError } from "@/lib/axios";
import {
  clearToasts,
  dismissToast,
  getToastSnapshot,
  MAX_VISIBLE_TOASTS,
  pushToast,
  subscribeToasts,
} from "@/lib/toastStore";
import { describeError, shouldRetryQuery } from "@/utils/errorPresentation";

const apiError = (code: string, status: number | null, details?: unknown) =>
  new ApiError(`backend says ${code}`, { status, code, details });

describe("describeError", () => {
  it.each([
    ["same_location", 400, "Origin and destination match", "warning", false],
    ["no_route_found", 502, "No truck route found", "warning", false],
    ["weather_unavailable", 504, "Weather service unavailable", "error", true],
    ["internal_error", 500, "Server error", "error", true],
    ["validation_error", 400, "Check your trip details", "warning", false],
  ] as const)("maps %s to specific copy", (code, status, title, severity, retryable) => {
    const result = describeError(apiError(code, status));
    expect(result).toMatchObject({ code, title, severity, retryable });
    expect(result.message).toBe(`backend says ${code}`);
    expect(result.hint).not.toBeNull();
  });

  it("keeps the backend message for unknown codes and reads retry_after_sec", () => {
    expect(describeError(apiError("brand_new_code", 418))).toMatchObject({
      title: "Request failed",
      message: "backend says brand_new_code",
    });
    expect(
      describeError(apiError("rate_limited", 429, { retry_after_sec: 12 })).retryAfterSec,
    ).toBe(12);
    expect(
      describeError(apiError("rate_limited", 429, { retry_after_sec: "x" })).retryAfterSec,
    ).toBe(null);
  });

  it("explains response-shape failures and plain errors", () => {
    const zodFailure = z.object({ a: z.string() }).safeParse({}).error;
    expect(describeError(zodFailure).title).toBe("Unexpected server response");
    expect(describeError(new Error("boom")).message).toBe("boom");
    expect(describeError("weird").message).toBe("Unknown error.");
  });
});

describe("shouldRetryQuery", () => {
  it("never retries client errors or throttles, retries one transient failure", () => {
    expect(shouldRetryQuery(0, apiError("same_location", 400))).toBe(false);
    expect(shouldRetryQuery(0, apiError("rate_limited", 429))).toBe(false);
    expect(shouldRetryQuery(0, apiError("routing_unavailable", 502))).toBe(true);
    expect(shouldRetryQuery(0, apiError("network_error", null))).toBe(true);
    expect(shouldRetryQuery(1, apiError("routing_unavailable", 502))).toBe(false);
  });
});

describe("toast store", () => {
  afterEach(() => clearToasts());

  it("dedupes identical toasts, caps the stack and notifies subscribers", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToasts(listener);
    const first = pushToast({ title: "A", message: "m", severity: "error" });
    const again = pushToast({ title: "A", message: "m", severity: "error" });
    expect(again).toBe(first);
    expect(getToastSnapshot()).toHaveLength(1);
    expect(getToastSnapshot()[0]?.repeat).toBe(1);
    for (let idx = 0; idx < 5; idx += 1) {
      pushToast({ title: `T${idx}`, message: "m", severity: "info" });
    }
    expect(getToastSnapshot()).toHaveLength(MAX_VISIBLE_TOASTS);
    expect(getToastSnapshot().at(-1)?.title).toBe("T4");
    dismissToast(getToastSnapshot()[0]?.id ?? -1);
    expect(getToastSnapshot()).toHaveLength(MAX_VISIBLE_TOASTS - 1);
    unsubscribe();
    expect(listener).toHaveBeenCalled();
  });

  it("offers Retry only for retryable errors and appends the wait time", () => {
    const retry = vi.fn();
    showErrorToast(apiError("same_location", 400), retry);
    showErrorToast(apiError("rate_limited", 429, { retry_after_sec: 30 }), retry);
    const [sameLocation, throttled] = getToastSnapshot();
    expect(sameLocation?.onAction).toBeUndefined();
    expect(throttled?.actionLabel).toBe("Retry");
    expect(throttled?.hint).toContain("Retry in 30s.");
    throttled?.onAction?.();
    expect(retry).toHaveBeenCalledOnce();
  });
});
