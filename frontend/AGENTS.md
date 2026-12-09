---
description: Strict TypeScript, React, Material UI (MUI), TanStack Query, Zod, and MapLibre GL JS rules for RoadCast frontend.
---

# Frontend Engineering Rules (TypeScript + React + MUI + MapLibre)

These rules govern all code inside `frontend/`.

## 1. Strict TypeScript Standards

- **Compiler Strictness**: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, and `verbatimModuleSyntax` are mandatory and must never be weakened.
- **Zero `any` Policy**:
  - `any`, `@ts-ignore`, `@ts-nocheck`, and unsafe double-casts (`as unknown as T`) are strictly forbidden.
  - Use `unknown` at untrusted boundaries and narrow via **Zod** schemas or explicit type-predicate guards (`value is Foo`).
  - Avoid non-null assertions (`!`). Guard nullable values explicitly (`if (!item) return ...`) so `noUncheckedIndexedAccess` protects array/record lookups.
- **Type Idioms**:
  - Use `import type { ... }` for all type-only imports (`verbatimModuleSyntax`).
  - Prefer string literal unions or `as const` objects with derived union types over runtime TypeScript `enum`.
  - Export inferred types directly from Zod schemas (`export type AnalyzeRouteResponse = z.infer<typeof analyzeRouteResponseSchema>`) rather than maintaining duplicate interfaces.

## 2. Three-Layer Data Architecture (`schema` -> `api` -> `hook`)

Every backend integration inside `src/features/<feature>/` must strictly separate validation, HTTP transport, and React cache state into three files:

1. **`<feature>.schema.ts` (Validation & Types)**:
   - Owns all Zod request/response schemas and `z.infer` TypeScript types.
   - Serves as the single validation source for both Axios response parsing and React Hook Form (`zodResolver`).
2. **`<feature>.api.ts` (Pure Transport)**:
   - Pure async functions using the shared Axios client (`src/lib/axios.ts`).
   - Must accept and forward `signal?: AbortSignal` for automatic request cancellation.
   - Must parse `res.data` with `.parse(...)` before returning and normalize DRF error payloads into a typed `ApiError`.
   - Must **never** import React or hooks.
3. **`<feature>.hook.ts` (TanStack Query v5)**:
   - Exposes custom query hooks (`useGeocodeQuery`, `useRouteAnalysisQuery`) backed by a query-key factory (`routeKeys.analyze(params)`).
   - Configure `useRouteAnalysisQuery` with `placeholderData: keepPreviousData` so changing weight, interval, or HOS toggles never blanks the map during refetch.
   - Keep `refetchOnWindowFocus: false` globally in `src/lib/queryClient.ts` to prevent unintended Azure Maps / Open-Meteo API calls on tab switches.
   - **Never perform HTTP fetching inside `useEffect`.**

## 3. React Component & State Discipline

- **Component Structure**:
  - Functional components only, one primary exported component per file, explicit `Props` type (`readonly` fields).
  - Keep UI components focused (aim for `< 180` lines; closely related markup and logic may go over rather than being split artificially). Move pure math, formatting, and GeoJSON builders into `src/utils/` with dedicated Vitest unit tests.
- **State Minimization & Derived Values**:
  - Compute derived values inline during render (or inside `useMemo` when measurably expensive, such as building 49-hour GeoJSON `FeatureCollection`s).
  - **Never** mirror props or query results into `useState` via `useEffect`.
  - Keep server state strictly in TanStack Query and high-frequency UI playback state (`hourIndex`, `isPlaying`, `heatmapMetric`, `selectedRouteId`, `hoveredCheckpoint`) in narrow local React state so slider ticks only re-render controls that need them.
- **Forms (`TripForm.tsx`)**:
  - Use **React Hook Form** (`useForm` + `zodResolver`) bound to MUI inputs via `Controller`.
  - Preserve `departure_local` as a raw `YYYY-MM-DDTHH:mm` string—never pass it through `new Date(...).toISOString()`.
  - Compute the origin timezone badge (`Origin: PST` vs. `Origin: PDT`) using `Intl.DateTimeFormat` anchored to `origin.timezone` **at the selected departure date**, not `new Date()`.

## 4. Material UI (MUI) & UX Polish

- **Centralized Theme (`src/theme/theme.ts`)**:
  - Define typography, 8px spacing rhythm, elevation borders, and semantic risk tokens (`low`, `moderate`, `high`, `severe`, `noTravel`) in one `createTheme()` configuration using TypeScript theme module augmentation.
  - Reuse the exact same semantic risk palette across MUI `Chip`s, route summary bars, `RiskLegend`, and MapLibre paint expressions—no hardcoded ad-hoc hex values in components.
- **Styling & Responsiveness**:
  - Style with MUI `sx` or `styled()`—avoid raw CSS files and inline `style={{}}` objects.
  - Desktop (`md` and up) uses a fixed sidebar (`380–420px`) beside the full-bleed map; viewports below `md` collapse cleanly into a toggleable MUI `Drawer`.
  - Always provide loading `Skeleton` states, accessible form labels/`aria-label`s, keyboard focus states, and unmistakable `Alert` banners for `delay_recommended`, `route_notice`, `demo_storm_mode`, and API errors.

## 5. MapLibre GL JS & 60fps WebGL Performance

- **Zero-Rebuild Slider Playback**:
  - Construct the corridor weather GeoJSON `FeatureCollection` **once per response** inside `useMemo(() => buildHeatmapGeoJson(data.heatmap), [data.heatmap])` with flat properties (`r0..r48`, `w0..w48`, `p0..p48`, `s0..s48`).
  - Pass that memoized reference to `<Source data={heatmapGeoJson}>` so `react-map-gl` never calls `source.setData(...)` on slider ticks.
  - Scrubbing or playing the 0–48h timeline must update only the layer's paint expression (`["get", `${prefix}${hourIndex}`]`) via `setPaintProperty` / dynamic layer paint props.
- **WebGL Layers Over DOM Markers**:
  - Render routes, checkpoints (hundreds of points at 10-mile intervals), corridor weather, and the synced moving truck icon as WebGL layers—never mount per-checkpoint HTML DOM markers.
  - Keep the moving truck marker synced to `clamp(base_utc + hourIndex * 3600 - departure_utc, 0, travel_time_sec)`.
