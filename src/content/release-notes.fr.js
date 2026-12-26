// Journal des nouveautés affiché à l'écran À propos. Contenu
// écrit pour Alexia, pas le CHANGELOG.md du dépôt (voix développeur, détails de tests/APK —
// cf. CHANGELOG.md racine) : ce fichier ne le remplace pas, il en tire un résumé lisible par
// version, une entrée à la fois. Rédigé en français, la source de vérité — traduit dans les
// trois autres langues (release-notes.en.js, .de.js, .es.js), résolues par
// src/content/release-notes.js. Même mécanisme que privacy-policy.js/.fr.js/.en.js/… (revue
// du 02/08 : ce fichier était le seul contenu long du chantier sans
// résolveur ni traduction, rendu tel quel aux quatre langues).
//
// La plus RÉCENTE d'abord (ordre d'affichage).
//
// Nom de l'app : marqueur `{app}` (pas en clair), substitué à l'affichage
// par AboutView.vue (src/utils/app-name-token.js) — même mécanisme que
// privacy-policy.fr.js.
export const RELEASE_NOTES_FR = [
  {
    version: '1.6.1',
    // La fenêtre « Nouveautés » ajoute les points de cette version (jamais sortie sur F-Droid).
    with: '1.6.0',
    notes: [
      "Correctif technique pour F-Droid.",
    ],
  },
  {
    version: '1.6.0',
    notes: [
      "Nouveau sous-onglet « Fournisseurs » dans Dépenses : tes boutiques avec adresse, téléphone, site, e-mail et notes. Les formulaires de laine et d'outil les proposent dans une liste.",
      "Tu peux marquer des événements sur le calendrier des Statistiques (vacances, déménagement, maladie, salon), sur un jour ou une période. Ils apparaissent aussi dans les stats des projets concernés.",
      "Le stock de laines retient l'ordre de tri choisi.",
      "Câbles : tu peux cocher le câble d'un kit sans prendre de taille d'aiguille, et noter le diamètre de fixation (Mini, S, L) d'un câble saisi seul.",
      "L'import des PDF a été beaucoup amélioré : mise en page à deux colonnes, diagrammes retrouvés et mieux placés, parties propres à certaines tailles, images de couverture qui restaient blanches.",
    ],
  },
  {
    version: '1.5.3',
    notes: [
      "Les gants, moufles et mitaines sont reconnus à l'import : poignet, main, pouce et doigts démarrent à deux exemplaires, et le lecteur enchaîne toute la main 1, puis toute la main 2. Ces types se choisissent aussi à la main dans l'éditeur.",
      "Une partie réservée à d'autres tailles que la tienne est grisée, sans case à cocher, et ne compte pas dans ton avancement. Une flèche sur son titre permet de la replier.",
      "Le total de répétitions d'un diagramme est conservé, et sa barre ressemble à celle des rangs.",
      "L'import des PDF a été amélioré : des diagrammes retrouvés et mieux placés, et des textes lus dans le bon ordre.",
      "Sur la fiche d'une laine, un cœur la marque comme favorite et 5 étoiles permettent de la noter. Les deux s'affichent sur sa carte dans le stock.",
      "Dans le stock de laines, « Trier » propose « Favorites d'abord » et « Mieux notées d'abord ». Avec « Filtrer », tu peux ne garder que les favorites ou les laines à partir d'une note.",
      "L'export tableur des laines a deux colonnes de plus : « Favorite » et « Note ».",
    ],
  },
  {
    version: '1.5.2',
    notes: [
      "Tu peux choisir jusqu'à 5 patrons PDF d'un coup. Ils sont analysés un par un, avec un bilan fichier par fichier à la fin.",
      "Le moteur d'import des PDF a été amélioré.",
      "Dans l'éditeur, un bouton « Ajouter un diagramme du PDF » récupère un diagramme absent de l'import.",
      'Le lecteur en paysage donne toute la largeur au diagramme.',
      "L'onglet Photos ajoute jusqu'à 20 photos d'un coup. Tu peux recadrer une photo après coup depuis la visionneuse, avec annulation possible.",
      "Tu peux enregistrer le badge et les photos d'un projet sur le téléphone, dans {app}/Partage. Ils s'affichent dans la galerie.",
      "La technique principale choisie dans les Réglages est présélectionnée pour un nouveau projet ou un nouveau patron, dans le mémo des points et dans le calculateur d'aiguilles.",
      "Des pictogrammes d'état de disponibilité des outils ont été ajoutés dans la vue « Mes outils ».",
      "Le dollar australien rejoint la liste des devises, et l'Australie le propose par défaut. Les quatre boutons d'export tableur sont empilés.",
    ],
  },
  {
    version: '1.5.1',
    notes: [
      "Les photos de ton dossier de sauvegarde n'apparaissent plus dans la galerie du téléphone ni dans Google Photos. Pour celles qui s'affichaient déjà, un redémarrage du téléphone peut être nécessaire avant qu'elles quittent la galerie.",
      "Si tu as choisi comme dossier de sauvegarde un dossier qui contenait déjà des photos, elles sont masquées aussi.",
      "Rien d'autre ne change : la sauvegarde et la restauration fonctionnent comme avant.",
    ],
  },
  {
    version: '1.5.0',
    notes: [
      'Nouvel écran « Mes outils » : tes aiguilles, crochets et kits interchangeables, avec taille, longueur, matière, photos et prix. Un kit peut avoir des câbles de plusieurs longueurs et diamètres de fixation.',
      'Lie des outils à un projet : sa fiche signale une taille absente de ton stock. Pour un kit, tu prends une taille et un câble précis, et le reste du kit reste libre pour un autre projet.',
      'Mettre un projet en pause propose de libérer ses outils pour un autre projet ; le reprendre propose de reprendre ceux qui sont encore libres.',
      "Les outils achetés comptent dans les Dépenses, et le stock d'outils s'exporte en tableur.",
      "Projet terminé : un bouton Annuler dans la fenêtre des pelotes, un plafond au disponible, et une correction des pelotes après coup depuis l'écran Modifier.",
      "Après une mise à jour, une fenêtre te présente les nouveautés une seule fois, et l'écran À propos garde le journal de toutes les versions.",
    ],
  },
  {
    version: '1.4.3',
    notes: [
      "Échantillons de laine : note la tension obtenue avec une laine sur sa fiche du stock (à plat ou en rond, taille d'aiguille ou de crochet, mailles et rangs pour 10 cm). Les échantillons suivent la laine dans les sauvegardes et dans l'export du stock.",
      "Mémo des points : nouvel onglet « US / UK » (en anglais uniquement) qui liste les termes de crochet et de tricot différents entre patrons américains et britanniques, et les abréviations britanniques (yfwd, yrn, yon, psso et d'autres).",
      "Les patrons d'exemple en anglais indiquent maintenant qu'ils sont écrits en termes américains.",
      "Écrire un patron à la main : « Écrire les instructions » ouvre l'éditeur tout de suite, même sans photo.",
      "Choix d'une laine du stock : chaque ligne affiche la marque, le modèle et le coloris.",
    ],
  },
  {
    version: '1.4.2',
    notes: [
      "Sections répétables : une section peut se faire plusieurs fois (chaussettes, manches, oreilles ou pattes d'un amigurumi), et chaque exemplaire garde sa progression. Par défaut, les manches, oreilles, membres et jambes se font par 2.",
      "Paire de chaussettes : confection soit l'une après l'autre, soit les deux en même temps rang par rang.",
      'Import possible des PDF multi-patrons.',
      'Designer du patron : affiché sur le patron et dans le badge partagé.',
      'Nouveaux types de section pour les chaussettes (pointe, pied, talon, jambe, gousset, bord-côtes) et un type « Générique répétable ».',
    ],
  },
  {
    version: '1.4.1',
    notes: [
      "Notification du suivi : l'appui sur un bouton est retenu même si Android a fermé ou figé l'app.",
      "Notification activée uniquement sur demande, avec une pop-up d'autorisation d'arrière-plan.",
      "Reprise d'un projet sur le dernier rang travaillé : un patron peut se traiter dans le désordre.",
      "Fiche projet : interrupteur « Garder l'écran allumé » accessible pendant le travail.",
    ],
  },
  {
    version: '1.4.0',
    notes: [
      "Mémo des techniques de points : les points et techniques de base et courants, tricot et crochet (montages, rabattages, points), dans les outils et dans l'aide-mémoire du lecteur ; choix des points à garder sous la main pour chaque patron.",
      "Le rang en cours dans une notification pendant le suivi : cocher le rang, compter les répétitions (moins et plus), rappel du diagramme, visible sur l'écran de verrouillage. À activer dans les Réglages, avec l'autorisation d'arrière-plan qui rend le bouton fiable.",
      "L'écran reste allumé pendant le suivi. Actif d'office ; réglable dans les Réglages et depuis l'aide-mémoire du suivi.",
      "Lecteur : l'étape en cours s'arrête aussi sur les compteurs de répétition, et toucher le tiers gauche d'une carte d'étape la coche.",
      "Badge : coloris de chaque laine, matières de l'ouvrage au-dessus du calendrier, image plus nette.",
      'Stock de laines : chaque carte affiche le métrage total du lot.',
      "Fiche projet : unités de l'échantillon traduites, diamètre d'aiguille écrit avec le séparateur décimal de la langue.",
      'Guide mis à jour.',
    ],
  },
  {
    version: '1.3.3',
    notes: [
      'Quantités de laine décimales (ex. 2,5 pelotes) : stock, achats, réservations, consommation par projet, export CSV et partage.',
      'Import PDF : les images du patron sont mieux conservées, et les patrons mieux lus, allemands en particulier.',
      "Visu du patron : images d'étape en grand, couverture du PDF en tête, aperçu amélioré.",
      "Diverses améliorations de l'interface et divers correctifs.",
    ],
  },
  {
    version: '1.3.2',
    notes: [
      'Import du stock de laines depuis un export Ravelry (.xlsx) : statut, couleur, achats, notes, lieu de rangement et « Acheté chez » sur chaque achat.',
      "Corrections d'affichage diverses.",
    ],
  },
  {
    version: '1.3.1',
    notes: [
      'Photos HEIC/HEIF acceptées (Android 9 ou plus).',
      'Menu du stock de laines amélioré.',
    ],
  },
  {
    version: '1.3.0',
    notes: [
      "Nouvel onglet Stats sur chaque projet : temps total, sessions, pelotes utilisées, période, meilleure série de jours et carte calendaire.",
      "Partager un badge de votre ouvrage (photo, chiffres, couleurs, quatre gabarits, texte libre, langue au choix).",
      "Partage d'une photo de projet depuis la galerie.",
      "Stock de laines : le prix accepte la virgule.",
      "Permission d'accès aux photos retirée (sélecteur système).",
    ],
  },
  {
    version: '1.1 à 1.2.3',
    notes: ['Mise en conformité avec les stores (F-Droid, Google Play), sans changement de fonctionnalité.'],
  },
  {
    version: '1.0',
    notes: ['Première version de {app}.'],
  },
]
