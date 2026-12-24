# IKEA METOD cabinet sizes

Reference sizes for METOD kitchen frames sold on **IKEA Spain** (`ikea.com/es`).
Dimensions are **cm** as listed in the store (width × depth × height). Forma
stores the same sizes in millimetres in `src/domain/catalog.ts`.

Source: METOD frame product size pickers on ikea.com/es.

## Base cabinets — height 80

| Widths | Depths |
|---|---|
| 20, 30, 40, 60, 80 | 37 or 60 |

Sold frame sizes:

- `20×60×80`
- `30×37×80`, `30×60×80`
- `40×37×80`, `40×60×80`
- `60×37×80`, `60×60×80`
- `80×37×80`, `80×60×80`

There is no `20×37` base frame.

Heights exclude legs, plinth and worktop.

## Wall cabinets — depth 37

| Height | Widths |
|---|---|
| 40 | 40, 60, 80 |
| 60 | 30, 40, 60, 80 |
| 80 | 20, 30, 40, 60, 80 |
| 100 | 40, 60, 80 |

Wall units hang from a separately sold suspension rail. The 37 cm shown in the
table is the nominal system depth, not the depth with the rail installed. For
the [60 × 37 × 100 cm wall frame (202.055.38)](https://www.ikea.com/es/es/p/metod-armario-pared-blanco-20205538/),
IKEA Spain lists 366 mm without the rail, 370 mm nominal system depth, and
376 mm with the rail. Forma models the nominal 370 mm depth.

## High cabinets

| Height | Frame sizes (W×D) |
|---|---|
| 140 | e.g. `60×60` |
| 200 | `40×37`, `40×60`, `60×37`, `60×60`, `80×37` |
| 220 | `40×60`, `60×60` |

Fridge / oven niches use matching outer boxes (commonly `60×60`).

## Corner frames

| Type | Sizes |
|---|---|
| Base | `88×88×80`, `88×60×80`, `128×60×80` |
| Wall | `68×37` at heights 60 / 80 / 100 |

Corner frames are L-shaped in plan; they are not rectangular W×H×D boxes.

## Forma library

The rebuilt catalog seeds **rectangular base and wall** frames from this
range. High and corner frames are omitted until added deliberately.
Countertops and appliances in the library come from matching IKEA product
pages and are documented beside their presets in `catalog.ts`.
