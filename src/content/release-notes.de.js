// Journal des nouveautés, traduction allemande (revue du 02/08 — ce fichier
// n'existait pas : la section se rendait en français aux quatre langues). Traduite depuis
// release-notes.fr.js, la source de vérité — voir le commentaire de tête de ce fichier pour
// le mécanisme (une entrée par version, marqueur `{app}` substitué à l'affichage).
//
// Registre : tutoiement informel (« du »), comme le guide (guide/de.md) et la politique de
// confidentialité (privacy-policy.de.js) — même écran, à un clic de là, ne doit pas sonner
// différemment.
//
// ⚠️ Cette version allemande n'a PAS été relue par une personne de langue maternelle
// allemande, même réserve que les traductions d'interface des 29/07 et 31/07.
export const RELEASE_NOTES_DE = [
  {
    version: '1.6.1',
    // La fenêtre « Nouveautés » ajoute les points de cette version (jamais sortie sur F-Droid).
    with: '1.6.0',
    notes: [
      "Technische Korrektur für F-Droid.",
    ],
  },
  {
    version: '1.6.0',
    notes: [
      "Neuer Reiter „Lieferanten“ unter Ausgaben: deine Läden mit Adresse, Telefon, Website, E-Mail und Notizen. Die Formulare für Garn und Werkzeug bieten sie in einer Liste an.",
      "Du kannst im Kalender der Statistik Ereignisse eintragen (Urlaub, Umzug, Krankheit, Messe), für einen Tag oder einen Zeitraum. Sie erscheinen auch in der Statistik der betroffenen Projekte.",
      "Der Garnvorrat merkt sich die gewählte Sortierung.",
      "Kabel: Du kannst ein Kabel aus einem Set abhaken, ohne eine Nadelgröße zu nehmen, und bei einem einzeln erfassten Kabel den Anschlussdurchmesser (Mini, S, L) notieren.",
      "Der PDF-Import ist deutlich besser: zweispaltige Seiten, gefundene und besser eingeordnete Diagramme, Teile nur für bestimmte Größen und Titelbilder, die weiß blieben.",
    ],
  },
  {
    version: '1.5.3',
    notes: [
      'Handschuhe und Fäustlinge werden beim Import erkannt: Bündchen, Hand, Daumen und Finger starten doppelt, und im Lesemodus kommt erst die ganze Hand 1, dann die ganze Hand 2. Diese Teiltypen kannst du auch selbst im Editor wählen.',
      'Ein Teil für andere Größen als deine ist ausgegraut, hat kein Kästchen zum Abhaken und zählt nicht zu deinem Fortschritt. Mit einem Pfeil am Titel kannst du ihn einklappen.',
      'Die Gesamtzahl der Wiederholungen eines Diagramms bleibt jetzt erhalten, und seine Leiste sieht aus wie die der Reihen.',
      'Der PDF-Import wurde verbessert: Einige fehlende Diagramme werden gefunden und besser eingeordnet, und Texte werden in der richtigen Reihenfolge gelesen.',
      'Auf der Seite eines Garns markiert ein Herz es als Favorit, und mit 5 Sternen kannst du es bewerten. Beides erscheint auf seiner Karte im Vorrat.',
      'Im Garnvorrat bietet „Sortieren“ die Optionen „Favoriten zuerst“ und „Beste Bewertung zuerst“. Mit „Filtern“ behältst du nur die Favoriten oder die Garne ab einer bestimmten Bewertung.',
      'Der Tabellenexport der Garne hat zwei neue Spalten: „Favorit“ und „Bewertung“.',
    ],
  },
  {
    version: '1.5.2',
    notes: [
      'Du kannst bis zu 5 PDF-Anleitungen auf einmal auswählen. Sie werden nacheinander analysiert, am Ende gibt es eine Übersicht pro Datei.',
      'Der PDF-Import wurde verbessert.',
      'Im Editor holt die Schaltfläche „Diagramm aus dem PDF hinzufügen“ ein Diagramm nach, das der Import verpasst hat.',
      'Im Querformat nimmt das Diagramm im Reader die ganze Bildschirmbreite ein.',
      'Der Tab Fotos fügt bis zu 20 Fotos auf einmal hinzu. Ein Foto kannst du nachträglich in der Ansicht zuschneiden, mit Rückgängig.',
      'Du kannst das Badge und die Fotos eines Projekts auf dem Telefon speichern, in {app}/Partage. Sie erscheinen in der Galerie.',
      'Die in den Einstellungen gewählte Haupttechnik ist für ein neues Projekt oder eine neue Anleitung vorausgewählt, im Maschenmemo und im Nadelrechner.',
      'In der Ansicht „Meine Nadeln“ zeigen jetzt Piktogramme, ob ein Werkzeug verfügbar ist.',
      'Der Australische Dollar kommt zur Währungsliste, und Australien schlägt ihn standardmäßig vor. Die vier Schaltflächen für den Tabellenexport sind untereinander angeordnet.',
    ],
  },
  {
    version: '1.5.1',
    notes: [
      'Die Fotos in deinem Sicherungsordner erscheinen nicht mehr in der Galerie des Telefons und nicht mehr in Google Fotos. Bei Fotos, die schon angezeigt wurden, kann ein Neustart des Telefons nötig sein, bevor sie aus der Galerie verschwinden.',
      'Wenn du als Sicherungsordner einen Ordner gewählt hast, der schon Fotos enthielt, werden auch diese ausgeblendet.',
      'Sonst ändert sich nichts: Sichern und Wiederherstellen funktionieren wie bisher.',
    ],
  },
  {
    version: '1.5.0',
    notes: [
      'Neu „Meine Nadeln“: deine Nadeln, Häkelnadeln und Wechselsets mit Größe, Länge, Material, Fotos und Preis. Ein Set kann Seile in mehreren Längen und Anschlussdurchmessern haben.',
      'Werkzeuge einem Projekt zuordnen: Die Karte warnt, wenn eine Größe im Vorrat fehlt. Bei einem Set nimmst du eine bestimmte Größe und ein Seil, der Rest des Sets bleibt für ein anderes Projekt frei.',
      'Wenn du ein Projekt pausierst, schlägt die App vor, seine Werkzeuge für ein anderes Projekt freizugeben; wenn du es wieder aufnimmst, schlägt sie vor, die noch freien zurückzunehmen.',
      'Gekaufte Werkzeuge zählen in den Ausgaben, und der Werkzeugvorrat lässt sich als Tabelle exportieren.',
      'Fertiges Projekt: ein Abbrechen-Knopf im Knäuel-Fenster, eine Obergrenze beim Verfügbaren und eine nachträgliche Korrektur der Knäuel im Bildschirm Bearbeiten.',
      'Nach einem Update zeigt ein Fenster die Neuigkeiten einmalig, und der Bildschirm Info bewahrt das Journal aller Versionen.',
    ],
  },
  {
    version: '1.4.3',
    notes: [
      'Maschenproben für Wolle: Halte die mit einer Wolle erzielte Maschenprobe auf ihrer Karte im Vorrat fest (glatt oder in Runden, Nadel- oder Häkelnadelstärke, Maschen und Reihen auf 10 cm). Die Maschenproben bleiben bei der Wolle, auch in Sicherungen und im Export des Vorrats.',
      'Maschen-Memo: Neuer Reiter „US / UK“ (nur auf Englisch) mit den Häkel- und Strickbegriffen, die sich zwischen US- und UK-Anleitungen unterscheiden, sowie den britischen Abkürzungen (yfwd, yrn, yon, psso und weitere).',
      'Die englischen Beispielanleitungen weisen jetzt darauf hin, dass sie in US-Begriffen geschrieben sind.',
      'Anleitung von Hand schreiben: „Anleitung schreiben“ öffnet sofort den Editor, auch ohne Foto.',
      'Wolle aus dem Vorrat wählen: Jede Zeile zeigt jetzt Marke, Modell und Farbe.',
    ],
  },
  {
    version: '1.4.2',
    notes: [
      'Wiederholbare Abschnitte: Ein Abschnitt kann mehrmals gearbeitet werden (Socken, Ärmel, Ohren oder Beine eines Amigurumi), und jedes Exemplar behält seinen eigenen Fortschritt. Ärmel, Ohren, Gliedmaßen und Beine werden standardmäßig paarweise gearbeitet.',
      'Sockenpaar: entweder nacheinander oder beide gleichzeitig, Reihe für Reihe.',
      'PDFs mit mehreren Anleitungen lassen sich jetzt importieren.',
      'Designer der Anleitung: auf der Anleitung und im geteilten Badge angezeigt.',
      'Neue Abschnittstypen für Socken (Spitze, Fuß, Ferse, Schaft, Keil, Bündchen) und ein Typ „Generisch, wiederholbar“.',
    ],
  },
  {
    version: '1.4.1',
    notes: [
      'Benachrichtigung beim Arbeiten: Ein Tipp auf eine Schaltfläche geht nicht verloren, auch wenn Android die App geschlossen oder eingefroren hat.',
      'Die Benachrichtigung wird nur auf Wunsch aktiviert, mit einem Pop-up für die Hintergrunderlaubnis.',
      'Beim Öffnen eines Projekts geht es bei der zuletzt bearbeiteten Reihe weiter: Eine Anleitung lässt sich in beliebiger Reihenfolge abarbeiten.',
      'Projektseite: Schalter „Bildschirm anlassen“, während der Arbeit erreichbar.',
    ],
  },
  {
    version: '1.4.0',
    notes: [
      'Merkhilfe für Maschentechniken: grundlegende und gängige Techniken zum Stricken und Häkeln (Anschläge, Abketten, Maschen), in den Werkzeugen und im Merkblatt des Lesemodus; für jede Anleitung die Maschen zum Nachschlagen auswählen.',
      'Die aktuelle Reihe als Benachrichtigung beim Arbeiten nach Anleitung: Reihe abhaken, Wiederholungen zählen (Minus und Plus), Erinnerung an das Diagramm, auf dem Sperrbildschirm sichtbar. In den Einstellungen einzuschalten, mit der Hintergrunderlaubnis, die die Schaltfläche zuverlässig macht.',
      'Der Bildschirm bleibt beim Arbeiten nach Anleitung an. Standardmäßig aktiv; einstellbar in den Einstellungen und im Merkzettel-Panel des Verfolgens.',
      'Lesemodus: Der aktuelle Schritt hält auch bei Wiederholungszählern an, und ein Tippen auf das linke Drittel einer Schrittkarte hakt sie ab.',
      'Abzeichen: Farbe jedes Garns, Materialien des Projekts über dem Kalender, schärferes Bild.',
      'Wollvorrat: Jede Karte zeigt die Gesamtlauflänge der Partie.',
      'Projektseite: Einheiten der Maschenprobe übersetzt, Nadelstärke mit dem Dezimaltrennzeichen der Sprache.',
      'Anleitung der App aktualisiert.',
    ],
  },
  {
    version: '1.3.3',
    notes: [
      'Dezimale Garnmengen (z. B. 2,5 Knäuel): Vorrat, Käufe, Reservierungen, Verbrauch pro Projekt, CSV-Export und Teilen.',
      'PDF-Import: Bilder der Anleitung bleiben besser erhalten, Anleitungen werden genauer gelesen, besonders deutsche.',
      'Anleitungsansicht: große Schrittbilder, PDF-Titelseite oben, verbesserte Vorschau.',
      'Verschiedene Verbesserungen der Oberfläche und Fehlerbehebungen.',
    ],
  },
  {
    version: '1.3.2',
    notes: [
      'Wollvorrat aus einem Ravelry-Export (.xlsx) importieren: Status, Farbe, Käufe, Notizen, Aufbewahrungsort und „Gekauft bei“ für jeden Kauf.',
      'Verschiedene Anzeigekorrekturen.',
    ],
  },
  {
    version: '1.3.1',
    notes: [
      'HEIC/HEIF-Fotos werden unterstützt (ab Android 9).',
      'Verbessertes Menü des Wollvorrats.',
    ],
  },
  {
    version: '1.3.0',
    notes: [
      'Neuer Statistik-Tab für jedes Projekt: Gesamtzeit, Sitzungen, verbrauchte Knäuel, Zeitraum, längste Tagesserie und Kalenderansicht.',
      'Ein Badge deines Projekts teilen (Foto, Zahlen, Farben, vier Vorlagen, freier Text, wählbare Sprache).',
      'Ein Projektfoto direkt aus der Galerie teilen.',
      'Wollvorrat: Preis akzeptiert jetzt ein Komma.',
      'Fotozugriffsberechtigung entfernt (Systemauswahl).',
    ],
  },
  {
    version: '1.1 bis 1.2.3',
    notes: ['Anpassungen zur Store-Konformität (F-Droid, Google Play), ohne funktionale Änderungen.'],
  },
  {
    version: '1.0',
    notes: ['Erste Version von {app}.'],
  },
]
