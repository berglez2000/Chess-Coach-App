# Opening names

The app names the opening of every game itself, from the positions on the board. It never
takes the name from a PGN header, so a game is called the same wherever it was played.

- `a.tsv` … `e.tsv`: one opening line per row (`eco`, `name`, `pgn`), by ECO volume.
- `overrides.tsv`: our own renames and additions (`eco`, `pgn`, `name`). A row here wins over
  the base data for the position its moves end in.
- `lib/openings/eco.json`: the book the app reads, built from the files above. It maps a
  position (the first four FEN fields) to its ECO code and name. Do not edit it by hand.

After changing a TSV file, rebuild the book and commit both:

```
npm run openings:build
```

The build stops on a line that does not replay as legal chess. `npm run openings:backfill`
then renames the games already saved; the deploy script runs it after every migration.

The family of an opening is the part of its name before the first colon:
"Sicilian Defense: Najdorf Variation" belongs to "Sicilian Defense".

## Source and licence

The base data was copied from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings)
(commit `48a8c0e733facfdc9a3723fe882e51ec28014074`, 2026-11-20). That dataset is released
into the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
It was only the starting point: the files here are maintained as our own data.
