# osu! API fixtures

Hand-written answers of the osu! API v2 (`x-api-version: 20240529`), shaped after the
fields of the official documentation (https://osu.ppy.sh/docs/). Every name, id, title and
number in them is made up: none of them refers to a real player, score or beatmap.

Where the website's real answers differ from the documentation, the fixtures follow the
answers. For instance, the beatmap set that comes with a score (`/scores/{id}`, best scores)
is the compact one, which has no `ranked_date` field.
