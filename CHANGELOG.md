# Changelog — Rowtine

All notable changes to the app. Date format: YYYY-MM-DD.

## [1.6.1]

- Technical fix for F-Droid.

## [1.6.0]

- New "Suppliers" tab under Expenses: your shops with address, phone, website, email and notes. The yarn and tool forms offer them in a list.
- You can mark events on the Statistics calendar (holidays, a move, illness, a yarn show), for one day or a period. They also show in the stats of the projects concerned.
- The yarn stash remembers the sort order you choose.
- Cables: you can tick a cable from an interchangeable set without taking a needle size, and record the connector size (Mini, S, L) of a cable added on its own.
- PDF import is much better: two-column layouts, charts found and better placed, parts specific to some sizes, and cover images that stayed blank.

## [1.5.3]

- Gloves and mittens are recognised on import: cuff, hand, thumb and fingers start as two copies, and the reader goes through all of hand 1, then all of hand 2.
- A part meant for other sizes is greyed out, has no checkbox and does not count towards progress. It can be folded, and stays folded.
- A chart's total number of repeats is now kept.
- PDF import: more charts found and better placed, texts read in the right order.
- Yarns: favourites, a 5-star rating, sorting, filtering and two more spreadsheet export columns.
- Android: smaller app (R8), native libraries ready for 16 KB memory pages.

## [1.5.2]

- You can pick up to 5 PDF patterns at once. They are analysed one by one, with a file-by-file summary at the end.
- The PDF import engine has been improved.
- In the editor, an "Add a diagram from the PDF" button brings in a diagram the import missed.
- In landscape, the reader gives the diagram the full screen width.
- The Photos tab adds up to 20 photos at once. You can crop a photo afterwards from the viewer, with undo.
- You can save a project's badge and photos to your phone, in Rowtine/Partage. They show up in the gallery.
- The main technique chosen in Settings is preselected for a new project or pattern, in the stitch memo and in the needle calculator.
- Availability icons for your tools have been added to the "My tools" view.
- The Australian dollar joins the currency list, and Australia offers it by default. The four spreadsheet export buttons are stacked.

## [1.5.1]

- Photos in your backup folder no longer show up in the phone gallery or in
  Google Photos. For photos that were already showing, a phone restart may be
  needed before they leave the gallery.
- If you picked a folder that already contained photos as your backup folder,
  those are hidden too.
- Nothing else changes: backup and restore work as before.

## [1.5.0]

- New "My tools" screen: your needles, hooks and interchangeable sets, with
  size, length, material, photos and price. A set can have cables of several
  lengths and fixing diameters.
- Link tools to a project: its page warns when a size is missing from your
  stash. For a set, you take one exact size and one cable, and the rest of
  the set stays free for another project.
- Pausing a project offers to free its tools for another project; resuming it
  offers to take back the ones that are still free.
- Tools you bought count in Expenses, and the tool stash exports to a
  spreadsheet.
- Finished project: a Cancel button in the skeins window, a cap at what is
  available, and a way to correct the skeins afterwards from the Edit screen.
- After an update, a window shows what's new once, and the About screen keeps
  the log of every version.

## [1.4.3]

- Yarn swatches: note the gauge you got with a yarn (flat or in the round,
  needle or hook size, stitches and rows over 10 cm) on its page in the
  stash. Swatches follow the yarn in backups and in the stash export.
- Stitch memo: a new "US / UK" tab (English only) lists the crochet and
  knitting terms that differ between US and UK patterns, such as single
  crochet and double crochet, or bind off and cast off. The memo also gains
  the British abbreviations (yfwd, yrn, yon, psso and more).
- English sample patterns now say clearly that they are written in US terms.
- Writing a pattern by hand: "Write the instructions" opens the editor right
  away, even without a photo.
- Choosing a yarn from your stash: each row now shows the brand, the model
  and the colorway.

## [1.4.2]

- Repeated sections: a section can be worked several times (socks, sleeves,
  ears or legs of an amigurumi), and each copy keeps its own progress. By
  default, sleeves, ears, limbs and legs are worked in pairs.
- Pair of socks: knit them one after the other, or both at the same time,
  row by row.
- PDFs that hold several patterns can now be imported.
- Pattern designer: shown on the pattern and on the shared badge.
- New section types for socks (toe, foot, heel, leg, gusset, cuff) and a
  "Generic repeatable" type.

## [1.4.1]

- Tracking notification: a button tap is kept even if Android has closed or
  frozen the app.
- Notification turned on only on request, with a background permission
  pop-up (replaces "on by default").
- Reopening a project lands on the last row you worked on: a pattern can be
  worked out of order.
- Project page: a "Keep the screen on" switch, available while you work.

## [1.4.0]

- Stitch memo: basic and common knitting and crochet techniques (cast-ons,
  bind-offs, stitches), in the Tools and in the reader's cheat sheet; pick
  the stitches that go with each pattern.
- Current row in a notification while following a pattern: check off the
  row, count repeats with minus and plus, chart reminders, visible on the
  lock screen. On by default, can be turned off in Settings.
- The screen stays on while following a pattern (on by default).
- Reader: the current step also stops on repeat counters; tapping the left
  third of a step card checks it off.
- Share badge: each yarn shows its colorway, the project's fibres above the
  calendar, sharper image.
- Stash: each yarn card shows the total yardage of the lot.

## [1.3.4]

- No app change from 1.3.3: release tooling for F-Droid updates.

## [1.3.3]

- Decimal yarn quantities (e.g. 2.5 skeins): stash, purchases, reservations,
  per-project usage, CSV export and sharing.
- PDF import: the pattern's pictures are better preserved.
- Pattern viewer: large step images, PDF cover at the top, improved preview.
- PDF import: patterns are read more accurately, German ones in particular.
- Various UI improvements.
- Various fixes.

## [1.3.2]

- Import your yarn stash from a Ravelry export (.xlsx): status, colour,
  purchases, notes, storage location, and "bought at" on each purchase.
- Various display fixes.

## [1.3.1]

- HEIC/HEIF photo support (requires Android 9 / API 28 or higher).
- Yarn stash menu: UX improvements.

## [1.3.0]

- Stats tab on every project: total time, sessions, skeins used, timespan,
  longest daily streak, and a calendar view.
- Share button: compose a badge of your project (photo, numbers, colors,
  four layouts, free text, choice of language) and send it anywhere.
- Share a project photo from the gallery.
- Yarn stash: the price field now accepts a comma.
- Removed the unused READ_MEDIA_IMAGES permission (the photo picker doesn't
  need it).

## [1.2.2]

- No code change — adds the Fastlane store listing (description,
  screenshots) requested during F-Droid review.

## [1.2.1]

- No code change from 1.2 — switches to a 3-part version scheme (required
  for F-Droid reproducible-build verification).

## [1.2]

- Build: excluded the dependency metadata block from the release APK/AAB.
  No functional change — required for F-Droid inclusion, whose scanner
  rejects it.

## [1.1]

- Build: removed an unused Google Play Services reference from the Android
  build configuration. No functional change — the app has never used any
  Google service.

## [1.0]

First public release.

- Knitting and crochet project tracking: row and stitch counters,
  timed sessions.
- Pattern library: PDF import, step-by-step reader, charts.
- Yarn stash, purchases, and per-project cost.
- Stats and activity log.
- Offline, local data; backup to a folder of your choice.
- French, English, Spanish, and German interface.
