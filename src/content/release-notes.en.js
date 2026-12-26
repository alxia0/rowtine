// Journal des nouveautés, traduction anglaise (revue du 02/08 — ce fichier
// n'existait pas : la section se rendait en français aux quatre langues). Traduite depuis
// release-notes.fr.js, la source de vérité — voir le commentaire de tête de ce fichier pour
// le mécanisme (une entrée par version, marqueur `{app}` substitué à l'affichage).
//
// ⚠️ Cette version anglaise n'a PAS été relue par une personne de langue maternelle anglaise,
// même réserve que les traductions d'interface des 29/07 et 31/07.
export const RELEASE_NOTES_EN = [
  {
    version: '1.6.1',
    // La fenêtre « Nouveautés » ajoute les points de cette version (jamais sortie sur F-Droid).
    with: '1.6.0',
    notes: [
      "Technical fix for F-Droid.",
    ],
  },
  {
    version: '1.6.0',
    notes: [
      "New \"Suppliers\" tab under Expenses: your shops with address, phone, website, email and notes. The yarn and tool forms offer them in a list.",
      "You can mark events on the Statistics calendar (holidays, a move, illness, a yarn show), for one day or a period. They also show in the stats of the projects concerned.",
      "The yarn stash remembers the sort order you choose.",
      "Cables: you can tick a cable from an interchangeable set without taking a needle size, and record the connector size (Mini, S, L) of a cable added on its own.",
      "PDF import is much better: two-column layouts, charts found and better placed, parts specific to some sizes, and cover images that stayed blank.",
    ],
  },
  {
    version: '1.5.3',
    notes: [
      'Gloves and mittens are recognised on import: cuff, hand, thumb and fingers start as two copies, and the reader goes through all of hand 1, then all of hand 2. You can also pick these part types yourself in the editor.',
      'A part meant for sizes other than yours is greyed out, has no checkbox and does not count towards your progress. An arrow on its title lets you fold it.',
      "A chart's total number of repeats is now kept, and its bar looks like the one for rows.",
      'PDF import has been improved: some missing charts are found and better placed, and texts are read in the right order.',
      "On a yarn's page, a heart marks it as a favourite and 5 stars let you rate it. Both show on its card in the stash.",
      'In the yarn stash, "Sort" offers "Favourites first" and "Highest rated first". "Filter" lets you keep only favourites, or yarns from a given rating up.',
      'The yarn spreadsheet export has two more columns: "Favourite" and "Rating".',
    ],
  },
  {
    version: '1.5.2',
    notes: [
      'You can pick up to 5 PDF patterns at once. They are analysed one by one, with a file-by-file summary at the end.',
      'The PDF import engine has been improved.',
      'In the editor, an "Add a diagram from the PDF" button brings in a diagram the import missed.',
      'In landscape, the reader gives the diagram the full screen width.',
      'The Photos tab adds up to 20 photos at once. You can crop a photo afterwards from the viewer, with undo.',
      "You can save a project's badge and photos to your phone, in {app}/Partage. They show up in the gallery.",
      'The main technique chosen in Settings is preselected for a new project or pattern, in the stitch memo and in the needle calculator.',
      'Availability icons for your tools have been added to the "My tools" view.',
      'The Australian dollar joins the currency list, and Australia offers it by default. The four spreadsheet export buttons are stacked.',
    ],
  },
  {
    version: '1.5.1',
    notes: [
      'Photos in your backup folder no longer show up in the phone gallery or in Google Photos. For photos that were already showing, a phone restart may be needed before they leave the gallery.',
      'If you picked a folder that already contained photos as your backup folder, those are hidden too.',
      'Nothing else changes: backup and restore work as before.',
    ],
  },
  {
    version: '1.5.0',
    notes: [
      'New “My tools” screen: your needles, hooks and interchangeable sets, with size, length, material, photos and price. A set can have cables of several lengths and fixing diameters.',
      'Link tools to a project: its page warns when a size is missing from your stash. For a set, you take one exact size and one cable, and the rest of the set stays free for another project.',
      'Pausing a project offers to free its tools for another project; resuming it offers to take back the ones that are still free.',
      'Tools you bought count in Expenses, and the tool stash exports to a spreadsheet.',
      'Finished project: a Cancel button in the skeins window, a cap at what is available, and a way to correct the skeins afterwards from the Edit screen.',
      "After an update, a window shows what's new once, and the About screen keeps the log of every version.",
    ],
  },
  {
    version: '1.4.3',
    notes: [
      'Yarn swatches: note the gauge you got with a yarn on its page in the stash (flat or in the round, needle or hook size, stitches and rows over 10 cm). Swatches follow the yarn in backups and in the stash export.',
      'Stitch memo: a new "US / UK" tab (English only) lists the crochet and knitting terms that differ between US and UK patterns, and the British abbreviations (yfwd, yrn, yon, psso and more).',
      'English sample patterns now say that they are written in US terms.',
      'Writing a pattern by hand: "Write the instructions" opens the editor right away, even without a photo.',
      'Choosing a yarn from your stash: each row now shows the brand, the model and the colorway.',
    ],
  },
  {
    version: '1.4.2',
    notes: [
      'Repeated sections: a section can be worked several times (socks, sleeves, ears or legs of an amigurumi), and each copy keeps its own progress. By default, sleeves, ears, limbs and legs are worked in pairs.',
      'Pair of socks: knit them one after the other, or both at the same time, row by row.',
      'PDFs that hold several patterns can now be imported.',
      'Pattern designer: shown on the pattern and on the shared badge.',
      'New section types for socks (toe, foot, heel, leg, gusset, cuff) and a "Generic repeatable" type.',
    ],
  },
  {
    version: '1.4.1',
    notes: [
      'Tracking notification: a button tap is kept even if Android has closed or frozen the app.',
      'Notification turned on only on request, with a background permission pop-up.',
      'Reopening a project lands on the last row you worked on: a pattern can be worked out of order.',
      'Project page: a "Keep the screen on" switch, available while you work.',
    ],
  },
  {
    version: '1.4.0',
    notes: [
      "Stitch techniques memo: basic and common knitting and crochet techniques (cast-ons, bind-offs, stitches), in the Tools and in the reader's cheat sheet; pick the stitches to keep at hand for each pattern.",
      'Current row in a notification while you follow a pattern: check off the row, count repeats (minus and plus), chart reminder, visible on the lock screen. Turn it on in Settings, with the background permission that makes the button reliable.',
      'The screen stays on while you follow a pattern. On by default; adjustable in Settings and from the tracking memo panel.',
      'Reader: the current step also stops on repeat counters, and tapping the left third of a step card checks it off.',
      "Badge: each yarn's colorway, the project's fibres above the calendar, sharper image.",
      'Yarn stash: each card shows the total yardage of the lot.',
      "Project page: gauge units are translated, and needle sizes use your language's decimal separator.",
      'Guide updated.',
    ],
  },
  {
    version: '1.3.3',
    notes: [
      'Decimal yarn quantities (e.g. 2.5 skeins): stash, purchases, reservations, per-project usage, CSV export and sharing.',
      "PDF import: the pattern's pictures are better preserved, and patterns are read more accurately, German ones in particular.",
      'Pattern viewer: large step images, PDF cover at the top, improved preview.',
      'Various UI improvements and fixes.',
    ],
  },
  {
    version: '1.3.2',
    notes: [
      'Import your yarn stash from a Ravelry export (.xlsx): status, colour, purchases, notes, storage location, and "bought at" on each purchase.',
      'Various display fixes.',
    ],
  },
  {
    version: '1.3.1',
    notes: [
      'HEIC/HEIF photos supported (Android 9 or later).',
      'Improved yarn stash menu.',
    ],
  },
  {
    version: '1.3.0',
    notes: [
      'New Stats tab on every project: total time, sessions, skeins used, timespan, longest daily streak and a calendar view.',
      'Share a badge of your work (photo, numbers, colors, four layouts, free text, choice of language).',
      'Share a project photo from the gallery.',
      'Yarn stash: price now accepts a comma.',
      'Photo access permission removed (system picker).',
    ],
  },
  {
    version: '1.1 to 1.2.3',
    notes: ['Store compliance updates (F-Droid, Google Play), no functional changes.'],
  },
  {
    version: '1.0',
    notes: ['First version of {app}.'],
  },
]
