# Diagnostic counters, schema v1

These binaries are for workload reach, **never** for performance timings.
`instrument.py` accepts only public selector revision `583e516`. With
`NODE_PERF_JSON_COUNTS=1`, normally exiting processes that enter any hook
emit one `NODE_PERF_JSON_V1=` line to stderr. Worker-isolate counters are
process-wide. A missing line (including abnormal exit) is missing coverage,
not zero use. No strings, filenames, keys, values or addresses are recorded.

Each numeric row is `[stage, srcWidth, dstWidth, lenBand, densityBand, calls,
units, marks, closePairs]`. Widths are bytes per code unit; zero means not
applicable. Length bands: `<8`, `8..31`, `32..127`, `128..1023`, `1024+`.
Density bands: no marks, `(0,1/8)`, `[1/8,1/4)`, `[1/4,1/2)`, `>=1/2`.

| Stage | Meaning and denominator |
|---:|---|
| 0 | Parse entry, full encoded input units |
| 1, 2 | Validated scanned string without/with escapes. Units are decoded length; marks are **excess encoded units**, not escape counts. |
| 3, 4, 5 | Materialization: raw copy / escaped bulk / escaped fused. Actual source and destination widths; use the sum of these stages for percentages *among materializations*. Interned or otherwise bypassed strings need not materialize here. |
| 6, 7 | Fast stringify attempt / direct slow entry. A fast attempt can fall back; not all attempts emit a fast string. |
| 8, 9 | Actual fast append string: scalar/SWAR or SIMD route. These stages exclude known-clean bypasses. Width is the input representation. |
| 10 | Slow serialized string (excludes raw JSON). |

For stages 8–10 `marks` counts code units requiring JSON escaping (including
lone surrogates, excluding valid surrogate pairs). `closePairs` counts
adjacent escape positions at most eight decoded units apart. Other stages
without marks populate density band zero by convention; it does not mean
their payloads were escape-free. Units across stages describe overlapping
pipeline work: **never sum them to estimate workload size or speedup**.
Calls and units are not CPU shares. Use uninstrumented matched binaries and
per-project timing controls to test actual performance effects.
