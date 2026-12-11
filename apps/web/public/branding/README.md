# Branding assets

## University logo (sign-in page)

`shu-logo.png` is the **official** Salim Habib University logo — the
university's own artwork, extracted at full resolution from the logo file
published on its website (`https://shu.edu.pk/wp-content/uploads/shu-main-logo.svg`,
fetched 2026-10-17) and trimmed to the artwork (crimson “SALIM HABIB UNIVERSITY”
wordmark over the “SHU” monogram with the rose). Nothing here is invented or
redrawn.

Only the raster ships: the site's SVG wrapper masks its embedded image in a way
that renders blank when embedded elsewhere, so the extracted PNG is the display
copy.

The sign-in page renders this file; if it is missing or renamed, a
clearly-labelled dashed “SHU logo” placeholder appears instead. To swap in a
different authorized asset, replace this file keeping the same name; to opt out
of redistributing the logo in this repository, delete it and the placeholder
returns automatically.

## Sign-in campus photograph

`shu-campus.jpg` (750×1000) is a photograph **published by the university on
its own website** — `https://shu.edu.pk/wp-content/uploads/2-19.jpg` from the
official gallery page (`https://shu.edu.pk/gallery/`, fetched 2026-10-18). It
shows the campus building's stone-clad façade with the glass-rail staircase
and a group of people on the entrance plinth.

Provenance and handling, so nothing is misrepresented:

- The original carries the university's own corner logo and a
  “© All Rights Reserved by Salim Habib University” line across the bottom
  strip; the shipped file is a **centre 3:4 crop that excludes both**, so the
  panel shows an un-watermarked, uncaptioned photo.
- It is used here on a Salim Habib University student project, sourced from
  the university's public site. It is presented as campus photography, **not**
  captioned as an official campaign or brand image.
- If an authorized replacement is preferred, overwrite this file (any
  portrait-ish JPG works — the panel crops with `background-size: cover`); if
  the file is missing entirely, the sign-in panel falls back to its crimson
  gradient and never shows a broken-image icon.

## CS department sign-in photograph

`cs-faculty.jpg` (1500×1500) is the Computer Science programme visual published
by the university on its official Faculty of Information Technology page —
`https://shu.edu.pk/wp-content/uploads/2024/12/BS-CS.jpg`, fetched 2026-12-12.
It shows a student coding on a laptop surrounded by monitors in a darkened lab,
with no university logo, faculty portrait or readable programme text in the
frame. It is used as the CS department visual on the sign-in and activation
panels (behind the crimson gradient) and is presented as programme photography,
not as an official campaign image.

If an authorized replacement is preferred, overwrite this file (any portrait-ish
JPG works — the panel crops with `background-size: cover`); if the file is
missing entirely, the panels fall back to their crimson gradient and never show
a broken-image icon.

## Favicon

The browser icon (`apps/web/src/app/favicon.ico`) is the UniSphere product
placeholder — a crimson square with a white “U”. It is not a university logo
and can be replaced independently of the artwork above.
