import { create, isAxiosError, isCancel } from "axios";
import { z } from "zod";

const backendErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown(),
  }),
});

export class ApiError extends Error {
  public readonly status: number | null;
  public readonly code: string;
  public readonly details: unknown;

  public constructor(
    message: string,
    options: {
      readonly status: number | null;
      readonly code: string;
      readonly details?: unknown;
    },
  ) {
    super(message);
    this.name = "ApiError";
    this.status = options.status;
    this.code = options.code;
    this.details = options.details ?? null;
  }
}

const rawBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim();
const API_BASE_URL = rawBaseUrl && rawBaseUrl.length > 0 ? rawBaseUrl : "http://localhost:8000";

export const apiClient = create({
  baseURL: API_BASE_URL,
  timeout: 30_000,
  headers: {
    "Content-Type": "application/json",
  },
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (isCancel(error)) {
      return Promise.reject(error);
    }

    if (isAxiosError(error)) {
      const status = error.response?.status ?? null;
      const parsed = backendErrorEnvelopeSchema.safeParse(error.response?.data);
      if (parsed.success) {
        return Promise.reject(
          new ApiError(parsed.data.error.message, {
            status,
            code: parsed.data.error.code,
            details: parsed.data.error.details,
          }),
        );
      }

      const fallbackMessage =
        error.code === "ECONNABORTED"
          ? "Request timed out while waiting for route weather analysis."
          : error.message || "Unable to reach the RoadCast API.";

      return Promise.reject(
        new ApiError(fallbackMessage, {
          status,
          code: status === 429 ? "rate_limited" : "network_error",
        }),
      );
    }

    return Promise.reject(
      new ApiError("An unexpected client error occurred.", {
        status: null,
        code: "client_error",
      }),
    );
  },
);
