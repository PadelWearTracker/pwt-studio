# PadelWear score file, version 1

Studio reads UTF-8 JSON files up to 8 MiB. On the recorder's Android phone or iPhone, open a finished watch-scored match in PadelWear Tracker, open the match menu (⋮), and choose **Export score for video**. Save the JSON on Android or use the iPhone share sheet to save it to Files. Import that file in Studio. The recorder's app exports a saved point timeline. A result-only summary has insufficient information to produce it.

The [synthetic example](../examples/video_score_v1.json) records three points across thirty seconds. All game and point pairs list team A (the recorder's team) first. Numeric counts and millisecond offsets are non-negative safe integers.

| Required field | Accepted values |
| --- | --- |
| `format`, `version`, `teams` | `"padelwear-score"`, `1`, `["A", "B"]`, respectively. |
| `matchFormat` | `BEST_OF_THREE_TIEBREAK`, `THREE_FULL_SETS_TIEBREAK`, `ONE_SET_NINE_GAMES`, or `TIMED_GAMES`. |
| `pointRule` | `ADVANTAGE`, `GOLDEN_POINT`, or `STAR_POINT`. |
| `timedMinutes` | A positive integer for `TIMED_GAMES` and `null` for the other formats. |
| `durationMs` | The recorded end offset in milliseconds, or `null` when unknown. An empty point array requires a recorded duration. |
| `initial` | The board at the start of the match. |
| `points` | An array in recorded order. Each point has a unique nonempty string `id`, a millisecond offset `atMs`, a `winner` of `"A"` or `"B"`, and the board `scoreAfter`. Point times may repeat and must be nondecreasing. When duration is known, each point is at or before the end. |
| `ruleChanges` | An array of entries with `atMs`, `afterPoints` (0 through the total number of points), and the new `pointRule`. Both counts are non-negative integers. |

Optional `serviceOrders` entries identify a set (1–3, unique) and its `firstTeam` (A or B). Optional `firstA` and `firstB` identify that pair's first server (1 or 2). A1 is the recorder, A2 the partner, B1 and B2 the two opponent rows. They use recorded left/right order unless a saved side change applies. Both actor and first server follow the same rows. An omitted player or order is unknown. Names and flags are entered in Studio.

Optional `matchInfo` contains the booking `provider` (`PLAYTOMIC` or `PISTA`), local ISO `date` and `time`, and the saved `venue` (up to 500 UTF-16 code units). Omit unavailable fields. Optional `matchInfo.playerLevels` maps assigned player slots to their numeric levels from that provider, for example `{"A1":3.25,"B2":0}`. Each value is finite and non-negative. Zero is a known level. Omit unknown slots and omit the map if no levels are available. Levels follow the same stable player rows as point actors. Studio shows booking and level information locally, outside exported images and video.

Points can also include `actor` (`A1`, `A2`, `B1` or `B2`) and `outcome` together. The actor belongs to the winning team for `WINNER`, and to the losing team for `UNFORCED`, `FORCED` or `ERROR` (an error of unknown type). Old points without both fields retain their team score. A missing annotation or unknown error type prevents an exact individual balance.

Each board has a `sets` array with one to three pairs of game counts, the booleans `tieBreak` and `decidingPoint`, and `points`. Ordinary points are a pair of counts from 0 to 4, displayed as 0, 15, 30, 40 and AD. Tie-break points are a pair of numeric counts. A completed board may use `null` for points.

Studio displays the supplied board for each point. Selecting a starting point makes its score the first frame and its timestamp zero in the exported video. If there is no recorded time after the last point, the renderer holds the final score for two seconds.
