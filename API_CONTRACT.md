# Verdia API

Same address as the app. JSON in, JSON out. No sign-in, no cookies, nothing is stored.

## POST /api/recommend

| Field | Meaning | Allowed |
|---|---|---|
| `n`, `p`, `k` | nitrogen, phosphorus, potassium, in the units of the training data | 0-140, 0-145, 0-205 |
| `ph` | soil pH | 3.5-9.5 |
| `temperature` | °C | 5-42 |
| `humidity` | % | 14-100 |
| `rainfall` | mm, on the scale of the training data | 0-300 |
| `state` | two-letter code | AP AR AS BR CG GA GJ HR HP JH KA KL MP MH MN ML MZ NL OD PB RJ SK TN TS TR UP UK WB AN CH DD DL JK LA LD PY |

All fields are required. Numbers must be numbers, not text. Unknown fields are refused.

```json
{
  "recommendations": [
    {
      "crop_id": "rice",
      "score": 0.991,
      "risk": "low",
      "reasons": [{"factor": "rain", "fit": "ok"}],
      "grown_in_state": true,
      "sow": [6, 7]
    }
  ],
  "also_grown": ["mustard", "wheat"]
}
```

- Three crops, best first. `score` is 0 to 1. It is a match, not a yield or a probability of success.
- `risk` is `low`, `medium` or `high`: how far the weather and soil pH are from what the crop is used to.
- `factor` is `rain`, `temp`, `humidity`, `ph`, `nitrogen`, `phosphorus` or `potassium`. `fit` is the farm's value for this crop: `low`, `ok` or `high`.
- `grown_in_state` is `null` when the government records can't tell.
- `sow`: sowing months in the crop's main season in that state, 1 to 12.
- `also_grown`: major crops of the state that the model has no data for.

## POST /api/plan

Send `n`, `p`, `k`, `ph` and `state` as above, and `crop`: any of the 22 crops in `/api/crops`, or `wheat`, `mustard`, `barley` or `tea`.

```json
{
  "crop_id": "wheat",
  "grown_in_state": true,
  "records_from": "PB",
  "seasons": [
    {
      "season": "rabi",
      "share": 1.0,
      "sow": [11, 12],
      "harvest": [3, 4],
      "next": {"season": "kharif", "crops": [{"crop_id": "rice", "pulse": false, "common": true}]}
    }
  ],
  "soil": [{"factor": "ph", "fit": "ok"}]
}
```

- `seasons`, biggest first: `kharif`, `rabi`, `summer`, or `trees` for crops that stay in the field for years. `share` is the part of the crop's area sown in that season.
- `next` is `null` for trees, and when the records show nothing that fits.
- `soil`: `low` means add some, `high` means there is already more than the crop needs. Crops outside the training data only get `ph`.
- `records_from` differs from the state you sent for Delhi and Lakshadweep, which have no records.

## GET /api/weather/{state}

```json
{"temperature": 16.5, "humidity": 64, "days": [{"date": "2026-12-26", "low": 8, "high": 22, "rain": 0.0}]}
```

Temperature and humidity are averages of the last two weeks and the next one. `days` is the coming week. 503 when the weather service can't be reached.

## Others

- `GET /api/health` returns `{"status": "ok", "crops": 22}`
- `GET /api/crops` returns every crop the model can recommend
- `GET /api/model` returns the measured accuracy and each crop's range

## Errors

`{"error": "..."}` with 400 (wrong host name), 404, 405, 413 (over 2 KB), 422 (also lists the bad `fields`), 429 (over 90 a minute, see `Retry-After`), 500 or 503 (no live weather).
