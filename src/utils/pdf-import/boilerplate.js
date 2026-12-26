// Filtrage du bruit d'édition AVANT segmentation : pieds/têtes de page répétés,
// mentions légales, numéros de page, SKU, liens boutique. Deux mécanismes :
// 1) motifs connus (multilingues), 2) lignes quasi identiques répétées sur
// plusieurs pages (en-tête/pied de page structurel).

import { execAbbrLine } from './reference'
import { ROW_START_RE, isTocPage, TOC_PAGE_TITLE_RE, kindForTitle } from './segment'
import { isGridToken } from './lines'
import { findFigureLabels } from './figure-labels'

// Ligne réduite à un lien boutique/réseau connu — extrait pour être réutilisé par le
// garde-fou de fragment d'URL enroulée sur deux lignes (cf. plus bas, isUrlFragment).
const SHOP_URL_RE =
  /^(?:https?:\/\/|www\.)\S*(?:hobbii\.(?:de|com|dk|fr|es|it|nl|se|no|fi|pl)|garnstudio\.com|instagram\.com|facebook\.com)\S*$/i

const SOCIAL_TAGS_RE = /^[@#]\w+(?:\s+[@#]\w+)*$/ // réseaux sociaux / hashtags
const SHOP_DOMAIN_RE = /\bhobbii\.(?:de|com|dk|fr|es|it|nl|se|no|fi|pl)\b/i
const isShopLine = (t) => [SHOP_URL_RE, SOCIAL_TAGS_RE, SHOP_DOMAIN_RE].some((re) => re.test(String(t).trim()))

// Titre d'un bloc boutique ou réseaux (« HASHTAGS POUR LES RÉSEAUX SOCIAUX », « Achetez votre fil
// ici ») : la ligne posée juste au-dessus d'un lien ou d'un hashtag retiré, et la ligne d'avant quand
// le titre tient sur deux. Marqué, pas retiré : l'assemblage ne garde un titre resté vide que s'il
// n'est pas marqué.
const SHOP_HEAD_GAP = 5
function shopHeadings(page) {
  const heads = new Set()
  const sameBlock = (a, b) =>
    Math.abs((a.size || 0) - (b.size || 0)) < 0.5 && !!a.bold === !!b.bold && Math.abs((a.y ?? 0) - (b.y ?? 0)) <= 2 * (b.size || 10)
  page.forEach((l, j) => {
    if (!isShopLine(l.text) || j === 0 || isShopLine(page[j - 1].text)) return
    // Un pied de page loin sous la dernière consigne de la page n'en fait pas un titre de vente.
    if (Math.abs((page[j - 1].y ?? 0) - (l.y ?? 0)) > SHOP_HEAD_GAP * (page[j - 1].size || 10)) return
    heads.add(page[j - 1])
    if (j > 1 && sameBlock(page[j - 2], page[j - 1])) heads.add(page[j - 2])
  })
  return heads
}

// Plafond de longueur des lignes soumises au balayage NOISE_RES ci-dessous — cf. le
// commentaire au point d'appel, qui porte la mesure et le raisonnement sur le repli.
const NOISE_MAX_LEN = 4000

// Motif d'une ligne écartée, pour la trace de l'import : vente et réseaux sauf mention contraire.
const NOISE_KINDS = new Map()
const kindTag = (kind) => (re) => (NOISE_KINDS.set(re, kind), re)
const legal = kindTag('legal')
const pageNumber = kindTag('pageNumber')
const contact = kindTag('contact')
const NOISE_RES = [
  /^hobbii-pattern-sku:/i,
  /powered by tcpdf/i,
  // Mention de l'application Rowtine (« Suivez ce patron... dans l'application Rowtine : rowtine.app ») : parle de l'outil, pas du patron.
  /\browtine\b/i,
  legal(/copyright\s*©|©\s*\d{4}|all rights reserved|alle rechte vorbehalten|alle rettigheder|tutti i diritti|todos los derechos|wszelkie prawa|kaikki oikeudet|med ensamrätt|alle rechten voorbehouden|\bdroits d['’]auteur\b/i),
  // Idiome copyright FR sans © (alias « droits d'auteur » ci-dessus) — cas réel R0398
  // p.1 : « MEZ GmbH, 2019. Nos modèles sont protégés par les droits d'auteur. », qui
  // fuyait en lignes libres d'intro (bug #6 journalisé 2026-07-23, jamais livré).
  // Bandeau « fil recommandé » + domaine éditeur en lignes libres (même PDF p.1 :
  // « fil recommandé fil recommandé » puis « schachenmayr.com » seules sur leur ligne).
  // Ancrés ^…$ : une mention du domaine EN MILIEU de phrase (« …sur le site
  // www.schachenmayr.com. », conservée par l'idéal R0398) ne matche pas.
  /^fil recommandé(?:\s+fil recommandé)*\s*$/i,
  /^(?:https?:\/\/|www\.)?schachenmayr\.com\s*$/i,
  // « Follow us » isolé, sans réseau nommé (cas réel R0398 p.1) : la formule existante
  // plus bas exige hobbii/instagram/facebook dans la ligne.
  /^follow us\s*$/i,
  // En-tête/pied courant Schachenmayr « Titre • R0398 • V.1 4 » (cas réel R0398 p.3 :
  // la ligne fuyait dans la section CONSEIL). Discriminant : deux puces « • » encadrant
  // un code référence puis un numéro de version — aucune consigne réelle ne porte cette
  // forme.
  /•\s*[A-Z]{1,4}\d{2,}(?:\/[A-Z0-9]+)*\s*•\s*V\.?\d+/i,
  // Mention légale « usage personnel uniquement » — PDF réel Mia Cardigan v1.1 :
  // « Pattern and items knitted using this pattern are for personal use only. »
  // Sans © ni « rights reserved », elle échappe à la RE copyright ci-dessus ; effet
  // en cascade du correctif de titre interlettré (spaced-title.js) : une fois le
  // titre du document corrigé, la déduplication de assemble.js retire bien la
  // section fantôme, mais cette ligne (dans son intro) survivait sans ce motif.
  // Ancrée sur la formule complète (pas juste « personal use ») : trop générique,
  // « personal » collisionnerait avec une vraie instruction (mesures personnalisées).
  legal(/\bfor personal use only\b/i),
  // « side » (page, da/no) exige le total : « Side 1 » seul est aussi un intertitre anglais
  // (face d'un coussin) ; un folio danois répété en bande reste retiré par `repeated`.
  pageNumber(/^(?:seite|page|pagina|página|sida|sivu|strona|pag\.?)\s*\d+(?:\s*(?:\/|af|of|de|di|van|av|z|sur|von|su)\s*\d+)?$/i),
  pageNumber(/^side\s*\d+\s*(?:\/|af|av|of)\s*\d+$/i),
  pageNumber(/^\d+\s*\/\s*\d+$/), // « 3 / 7 »
  pageNumber(/^-?\s*\d{1,3}\s*-?$/), // numéro de page nu
  /^No\.?\s*\d{3,}[-\d]*$/i, // numéro de patron Hobbii « No. 2004-184-5508 »
  /^[-–—_](?:\s*[-–—_]){3,}$/, // bannière/séparateur « ------ » (DROPS entre filets) ; ≥4 tirets
  // Ligne réduite à un lien : bruit SEULEMENT si le domaine est une boutique/réseau
  // connu — jamais un domaine générique. Un lien de tuto (youtu.be, youtube.com)
  // référencé dans le corps du patron est du VRAI contenu qui doit survivre : vérifié
  // sur le PDF réel « Hilma - Manta de bebé » (es), où un lien tuto i-Cord seul sur sa
  // ligne disparaissait en entier ; confirmé aussi dans le corpus mesuré
  // (potholder-in-waffle-pattern-8-4, en : la référence garde le lien youtu.be du tuto).
  SHOP_URL_RE,
  SOCIAL_TAGS_RE,
  SHOP_DOMAIN_RE,
  /^(?:das garn erh[äa]ltst du hier|garnet finder du her|find the yarn here|encuentra (?:el hilo|los hilos) aqu[íi]|trova il filato qui|hier vind je het garen|znajdziesz w[łl][óo]czk[ęe] tutaj|garnet finner du her|garnet hittar du h[äa]r|l[öo]yd[äa]t langan t[äa][äa]lt[äa]|le fil est disponible ici)/i,
  /^o[ùu] acheter|where (?:to|you can) buy|hvor k[øo]ber|wo (?:du|sie).*kauf|d[óo]nde comprar|dove (?:comprare|acquistare)|waar (?:je .*)?koop|gdzie kupi[ćc]|mist[äa] ost|var (?:du )?k[öo]per/i,
  /^(?:suis|follow|folg|f[øo]lg|sigue|segui|volg|obserwuj|seuraa|f[öo]lj)\b.*(?:hobbii|instagram|facebook)/i,
  // « del » (partage) : préfixe NU dangereux — « del » est aussi le début très courant
  // de mots espagnols par contraction (« del » = « de + el », ex. « del i-Cord y unir…
  // el final del borde con punto colchón. », un vrai rang de patron), italiens et
  // néerlandais. Ancré à la vraie formule de partage (démonstratif dette/denne) plutôt
  // qu'un simple préfixe de ligne — les autres alternatives de cette liste restent
  // inchangées (non vérifiées comme problématiques sur le corpus mesuré).
  // « teil » (partage, de) : même piège — préfixe NU collisionnant avec « Teil »/
  // « Teile », mot allemand TRÈS courant en patron (« pièce(s) » à assembler). Détruisait
  // 3 fragments réels sur le PDF « Hilma - Babydecke » (hilma-baby-blanket-de-2adbb17d) :
  // « Teile mit dem Leiterstich zusammen. », « Teile in der KF 1, KF 3 und KF 5
  // beginnen », « Teile in KF 2 und KF 4 beginnen und ». Recherche dans le corpus DE
  // mesuré (60+ PDF hobbii/*/de) : AUCUNE ligne PDF brute ne commence par « teil »
  // comme appel au partage — la vraie formule trouvée sur ce même PDF (« Wenn du
  // magst, teile dein Werk auf Instagram mit dem Hashtag #hilmablanketbaby … ») est
  // enchâssée en milieu de phrase, jamais en tête de ligne, et la référence la GARDE
  // d'ailleurs comme contenu légitime (note personnelle de la designer, pas un CTA
  // générique). Faute d'un vrai cas ancrable en tête de ligne, motif de repli prudent :
  // exige un signal réseau social (instagram/facebook/hashtag/@mention/#hashtag) à
  // proximité immédiate, sur le modèle du fallback suggéré pour ce bug. NB : @/#
  // sont hors groupe \w — un \b juste avant eux ne matche jamais après un espace
  // (aucune transition mot/non-mot), d'où l'alternative séparée [@#]\w+ sans \b.
  // « partage/share/deel/dela/jaa » : même piège que « teil » — le verbe ouvre aussi une
  // consigne de répartition (« Partager les mailles sur 2 aiguilles », « Share the stitches
  // evenly », « Deel de steken », « Dela maskorna »). Filtré seulement suivi d'un possessif
  // (« ta création », « your project », « je werk », « ditt arbete ») ou d'un signal réseau.
  /^(?:(?:partage[rz]?|share|deel|dela|jaa)\s+(?:(?:ton|ta|tes|votre|vos|your|je|jouw|ditt|din|dina|dit)\s|.{0,60}(?:instagram|facebook|hashtag|[@#]\w+))|teil(?:e|en)?\s+.{0,30}(?:\b(?:instagram|facebook|hashtag)\b|[@#]\w+)|del\s+(?:dette|denne)|comparte|condividi|udost[ęe]pnij)/i,
  // --- Pied/CTA de clôture DROPS (Garnstudio), multilingue ---
  // Présent sur tout patron DROPS, absent des références → fuit en « > ». Motifs
  // ancrés (question fermée en fin de ligne) ou très spécifiques (mention légale),
  // pour ne JAMAIS mordre une instruction, ni la mention fabricant « … de Garnstudio »
  // (sans « .com »), ni une vraie ligne « fil DROPS ».
  // Groupes réutilisés : démonstratif + nom de « patron » selon la langue.
  // this = (?:ce|this|questo|questa|dette|deze|dit|dieses?|dieser?|este|esta|denne|t[äa]m[äa]n|tego)
  // patron = (?:mod[èe]les?|patterns?|modello|m[øo]nster\w*|patroon|patr[óo]n|anleitung|opskrift\w*|oppskrift\w*|wzór|wzor\w*|ohje\w*|kaava\w*)
  // (a) « Avete terminato questo modello? » / « Vous avez terminé ce modèle? » /
  //     « ¿Terminaste este patrón? » — verbe « fini » … démonstratif + patron + « ? » EN FIN de ligne
  /\b(?:termin\w*|finished|finito|fertig|f[æe]rdig\w*|klar\w*|klaar|zako[ńn]cz\w*|valmi\w*)\b.{0,20}?\b(?:ce|this|questo|questa|dette|deze|dit|dieses?|dieser?|este|esta|denne|t[äa]m[äa]n|tego)\s+(?:mod[èe]les?|patterns?|modello|m[øo]nster\w*|patroon|patr[óo]n|anleitung|opskrift\w*|oppskrift\w*|wzór|wzor\w*|ohje\w*|kaava\w*)\s*[?？]\s*$/i,
  // (b) « Avete bisogno di aiuto con questo modello? » / « Heeft u hulp nodig voor dit patroon? »
  /\b(?:besoin d['’]aide|need help|bisogno di aiuto|hj[æe]lp|hulp nodig|ayuda|\bhilfe\b|ajuda|apua)\b.{0,25}?\b(?:ce|this|questo|questa|dette|deze|dit|dieses?|dieser?|este|esta|denne|t[äa]m[äa]n|tego)\s+(?:mod[èe]les?|patterns?|modello|m[øo]nster\w*|patroon|patr[óo]n|anleitung|opskrift\w*|oppskrift\w*|wzór|wzor\w*|ohje\w*|kaava\w*)\s*[?？]?\s*$/i,
  // (c) lien vidéos/tutos Garnstudio — « … su garnstudio.com » (avec ou sans « www. » ;
  //     « .com » obligatoire : la mention fabricant « … de Garnstudio » DOIT survivre)
  /\bgarnstudio\.com/i,
  // (d) hashtags DROPS noyés dans une phrase (« taggate … #dropspattern #dropsfan »)
  /#drops\w+/i,
  // (e) mention légale « droit à l'aide du magasin qui a vendu le fil » : dans toutes les
  //     langues cette clause figure sur la MÊME ligne brute que la question d'achat
  //     (« … acquistato i filati DROPS … diritto a ricevere un aiuto dal negozio … »),
  //     donc ce seul motif suffit — inutile (et risqué) de filtrer « verbe + DROPS »
  //     séparément (« the yarn used is DROPS … » est du vrai contenu). Couvre aussi le
  //     fragment de fin de ligne « venduto il filato. » (reflow non encore appliqué).
  /\b(?:diritto a ricevere|aiuto dal negozio|negozio che.{0,12}vendut\w*|vendut\w+ il filato|magasin qui vous a vendu|contacter le magasin|anspruch auf hilfe|hilfe von dem (?:laden|gesch[äa]ft)|help from the (?:shop|store)|aide du magasin|hulp van de winkel|tienda que te vendi)\b/i,
  // (f) mention copyright DROPS sans symbole © (« … leggi sul copyright … », « … droits
  //     d'auteur (copyright) … », « copyright. Læs mere … ») — la RE copyright générique exige un ©
  legal(/\b(?:lois|leggi|laws|leyes|prawa|lagar|wetten|gesetz\w*|\blov\w*|lakien|d['’]auteur)\b.{0,14}?\bcopyright\b|(?:prot[ée]g\w*|protett\w*|protected|gesch[üu]tzt|protegid\w*|beschermd|beskyttet|chronion\w*)\b.{0,35}\bcopyright\b|\bcopyright[).]?\s*(?:l[æe]s mere|apprenez|potete leggere|read more|erfahren|lue lis|lees meer|l[äa]s mer|dowiedz)/i),
  // (bug3, brianza-shawl-de) « Bitte beachten Sie die Nutzungsbedingungen … » : mention
  // légale « conditions d'utilisation » qui n'apparaît qu'UNE fois dans le document (pas
  // de mécanisme de répétition à mobiliser) et ne contient ni « copyright » ni « rights
  // reserved ». « Nutzungsbedingungen » est un terme juridique allemand sans ambiguïté,
  // jamais une instruction de tricot/crochet.
  legal(/\bnutzungsbedingungen\b/i),
  // (bug3) « © Copyright MEZ GmbH, 2024. » : le symbole © précède ici le mot « Copyright »
  // (ordre inverse de « copyright © 2024 »/« © 2024 » déjà couverts plus haut) — RE dédiée
  // plutôt que réordonner l'alternative existante, pour ne rien changer aux cas déjà vérifiés.
  legal(/©\s*copyright\b/i),
  // (bug3) « MEZ GmbH · Schnewlinstraße 12 · D-79098 Freiburg, Germany · … » : ligne
  // d'adresse d'éditeur/imprimeur. Ancré sur le code postal allemand « D-NNNNN » (format
  // DIN 5008) : une combinaison lettre-tiret-5 chiffres qui n'a aucune raison d'apparaître
  // dans une instruction de tricot/crochet (les comptes de mailles n'ont jamais ce préfixe).
  contact(/\bD-\d{5}\b/),
  // (bug4, lisbon-tiles-de) « Haben Sie diese Anleitung nachgearbeitet? » : variante
  // allemande de la question de clôture DROPS (a) ci-dessus, mais à ordre des mots
  // INVERSÉ (verbe en fin de proposition) — « diese/dieses Anleitung/Muster/Modell » puis,
  // plus loin, le verbe de clôture, puis « ? » en fin de ligne. Motif dédié plutôt que
  // toucher l'alternative (a) : les langues romanes/anglaise déjà vérifiées gardent le
  // verbe EN TÊTE, ce motif ne les recouvre pas.
  /\bdiese[ns]?\s+(?:anleitung|muster|modell)\b.{0,30}?\b(?:nachgearbeitet|fertig(?:gestellt)?|abgeschlossen)\b\s*[?？]\s*$/i,
  // (bug4) « aufrufen. » et « bei dem Sie das Garn gekauft haben. » : moitiés de phrases
  // dont l'autre moitié (« … wenn sie die Anleitung bei garnstudio.com », « … Anspruch auf
  // Hilfe von dem Laden, ») est déjà filtrée par (c)/(e) ci-dessus — mais le filtrage se
  // fait ligne à ligne, AVANT le recollage des phrases coupées par la mise en page, donc le
  // second fragment survit seul. Ancrées sur la ligne ENTIÈRE (pas un simple mot-clé) pour
  // rester aussi étroites que possible : reproduisent exactement les deux fragments
  // orphelins observés sur lisbon-tiles-de-dfde7cd8, aucune généralisation plus large.
  /^aufrufen\.?$/i,
  /^bei dem sie das garn gekauft haben\.?$/i,
  // (bug4) « Urheberrechte. Mehr dazu, was Sie … » : suite de la mention copyright DROPS
  // allemande (« … hat Urheberrechte. ») coupée par la mise en page — la première moitié
  // (« © 1982-2026 DROPS Design A/S. … ») est déjà filtrée par la RE copyright générique
  // (elle contient « © 1982 »), mais « Urheberrecht(e) » (mot allemand, pas « copyright »)
  // n'est reconnu par aucun motif existant. Exige la co-présence de « mehr dazu » pour
  // rester ancré à cette formule de clôture précise, plutôt que bannir le mot seul.
  legal(/\burheberrechte?\b.{0,15}\bmehr dazu\b/i),
  // (vague 7) Satellites du bandeau CTA/clôture Hobbii qui survivent seuls en pleine
  // section Fil/Échantillon : le filtrage étant LIGNE À LIGNE avant recoll, la moitié
  // « utile » (URL boutique, hashtags eux-mêmes, copyright) est déjà filtrée mais pas
  // l'intitulé du bandeau ni la formule de clôture. Ancrés LIGNE ENTIÈRE (voie ad hoc
  // assumée, mêmes précédents que « ^aufrufen\.?$ » ci-dessus) ; formes énumérées sur
  // le corpus complet (2 972 PDF) : bang optionnel (FR : 1 PDF sans « ! »), smileys ☺
  // et «  :) » observés en DE, « ¡Pásalo bien tejiendo! ☺ » en ES ; le CTA FR existe à
  // 248 exemplaires sous 8 graphies (« …accessoires », « …accessoires: », « …accessoires
  // ici », « …accessoires ici: », avec espace avant « : », avec ZWSP final, …) — la
  // variante « ici » sur la LIGNE SUIVANTE est couverte par orphanTails plus bas.
  /^hashtags f[üu]r die sozialen medien\s*$/i,
  /^hashtags para redes sociales\s*$/i,
  /^ganz viel vergn[üu]gen(?:\s*[!☺]|\s*:\))?\s*$/i,
  /^¡p[áa]salo bien tejiendo!?\s*☺?\s*$/i,
  /^obtenez votre fil et vos accessoires(?:\s+ici)?\s*:?\s*\u200b?\s*$/i,
  /^tricotez joyeusement!?\s*$/i,
  // (vague 7) Queue du copyright DROPS anglais : « …copyrights. Read more / about what
  // you can do with our patterns… » — la 1re moitié (avec « © 1982 ») est déjà filtrée
  // par la RE copyright générique. 10/10 occurrences du corpus = DROPS, contre-test
  // inexistant (ligne hyper-spécifique). Miroir EN du « Anleitung. » couvert plus bas.
  legal(/^about what you can do with our patterns at the bottom of each pattern on our site\.?\s*$/i),
]

// (bug2, kawaii-watermelon-rattle-en / kawaii-strawberry-pram-chain-es) : le lien
// boutique wrappe parfois sur deux lignes PDF (« http://shop.hobbii.com/kawaii-water »
// puis « melon-rattle » ; « http://shop.hobbii.es/kawaii-fresa » puis
// « -cadena-para-carrito »). SHOP_URL_RE exige que la ligne ENTIÈRE soit l'URL : la
// seconde moitié, qui ne commence ni par http(s):// ni par www., lui échappe et survit
// comme un fragment de contenu isolé au milieu d'une section. Un fragment de slug
// d'URL n'a pas de forme naturelle en tricot/crochet : uniquement lettres/chiffres/
// tirets, sans espace, avec au moins un tiret (jamais un simple mot ou une abréviation
// courte comme « sc », « ch »). Volontairement scopé à la ligne qui suit IMMÉDIATEMENT
// une ligne déjà reconnue comme lien boutique (isUrlFragment n'est jamais appliqué seul).
// (vague 7, primula-bloomers-es) : la queue peut être un MOT SIMPLE à tiret INITIAL
// (« primula-pantalones / -cortos ») — le tiret interne exiger par toutes les branches
// laissait passer celle-là. Toute branche exige TOUJOURS au moins un tiret (initial ou
// interne) : un mot nu sans aucun tiret (« maschenprobe ») reste du contenu, et la
// garde contextuelle (ligne suivant un lien boutique) limite de toute façon l'exposition.
// Formes mesurées dans le corpus : « -enfant » ×4, « -couverture » ×2, « -unisexe »,
// « -sweater », « -solid », … toujours après une URL boutique pleine ligne.
const URL_FRAGMENT_RE = /^(?:[a-z][a-z0-9]*(?:-[a-z0-9]+)+|-[a-z][a-z0-9]*(?:-[a-z0-9]+)*)$/i
const isUrlFragment = (t) => URL_FRAGMENT_RE.test(t.trim())

const norm = (t) => t.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase()

// Garde-fou bug critique (campagne fidélité, vague 3, blueberry-picking-en-77762884) :
// un rang de patron n'est JAMAIS un en-tête/pied de page répété, même s'il tombe dans
// la bande haute/basse d'une page et que son gabarit — une fois les chiffres écrasés
// par norm() — coïncide avec celui d'un autre rang ailleurs dans le document. C'est
// précisément ce que norm() ne peut pas distinguer : « ROUND 4: … 2 single crochets in
// the next stitch … = 24 stitches. » et « ROUND 7: … = 42 stitches. » partagent le même
// gabarit normalisé dès que seul le mot de rang + les compteurs changent — mesuré sur ce
// PDF réel où ROUND 4 à 9 tombent en bord de page (bas p.1, haut p.2) et se font
// supprimer EN BLOC comme « en-tête structurel répété » (six tours de patron perdus,
// progression 18 -> 60 mailles sans transition). Le garde s'appuie sur ROW_START_RE
// (segment.js), IMPORTÉE depuis la source unique : ce fichier portait d'abord une copie
// locale « pour ne pas créer de couplage », mais chaque extension de l'originale (« rd »
// le 03/09, ordinaux allemands collés avant) divergeait de la copie SANS test qui l'attrape
// — le garde anti-suppression ne protégeait plus les notations les plus récentes, et des
// rangs « Rd N »/« 1.Reihe » tombés en bord de page repartaient en bloc comme le bug
// ci-dessus. Importer ne crée aucun cycle : segment.js n'importe pas boilerplate.js (le
// seul cycle du voisinage, segment↔reference, est documenté comme inoffensif dans les
// deux fichiers, et boilerplate importe déjà reference). Mot de rang multilingue +
// chiffre en tête de ligne, « R 1 » (notation Hobbii dominante du corpus — vérifiée sur
// R 23/24/25/26 du PDF réel kawaii-watermelon-rattle-en), et l'ordinal collé au chiffre
// (« 1st row », « 1.Reihe »). Sans la branche « r\.?\s+\d », un patron Hobbii dont des
// rangs « R N » de même gabarit chevauchent un saut de page resterait exposé au même
// mécanisme que le bug ci-dessus. Le garde reste VOLONTAIREMENT scopé à la seule
// détection « bord de page + répété » (repeated.has ci-dessous) : les motifs NOISE_RES
// explicites (copyright, pagination, SKU…) restent inchangés et ne visent jamais un
// texte qui commence par un mot de rang.
// Rang numéroté NU (« 1. Ch 26 », « 2) Monter 30 m ») : miroir de BARE_ITEM_RE
// (segment.js), que `sectionHasRowLine` teste EN PLUS de ROW_START_RE. Ce garde-fou
// ne reprenait que la moitié du détecteur : un patron dont les rangs sont numérotés
// SANS mot de rang — forme dominante des patrons crochet/amigurumi — n'était donc pas
// protégé du tout, et retombait mot pour mot dans le bug que ce garde existe pour
// empêcher (rangs de même gabarit normalisé tombant en bord de page, supprimés en bloc
// comme « en-tête structurel répété »). Le seuil `max(2, pageCount/2)` valant 2 pour
// tout document de 2 à 4 pages, les PDF crochet courts y étaient les plus exposés.
const BARE_ITEM_RE = /^\s*\d{1,3}[.)]\s+\S/
// Mots de rang présents dans ROW_RE (steps.js) mais absents de ROW_START_RE ci-dessus :
// danois/norvégien (« Række 4 », « Rekke 4 »), néerlandais (« Rij 12 »), polonais
// (« Okr. 3 »), finnois (« Kerros 3 »). Ajoutés ICI seulement, sans toucher à
// ROW_START_RE (partagée avec segment.js, où l'élargir déplacerait des sections).
// Élargir isRowStart est MONOTONE : ce prédicat ne sert qu'à RETIRER des lignes de
// l'ensemble supprimé (l.271), donc il ne peut que préserver davantage de contenu.
const ROW_WORD_EXTRA_RE = /^\s*(?:r[æe]kker?|rekke|rij(?:en)?|okr\.?|kerros)\s*\d/i
const isRowStart = (t) => ROW_START_RE.test(t) || BARE_ITEM_RE.test(t) || ROW_WORD_EXTRA_RE.test(t)

// En-tête/pied structurel : ligne dans la bande haute ou basse de SA page. La
// détection de répétition ne regarde que ces bandes — un rang légitime répété au
// milieu de plusieurs pages (« Rang # : … ») ne doit jamais être pris pour du bruit.
const BAND_Y_TOL = 3 // écart de hauteur admis entre deux copies d'un en-tête ou d'un pied (pt)
function edgeLines(page) {
  const ys = page.map((l) => l.y ?? 0)
  const min = Math.min(...ys)
  const max = Math.max(...ys)
  const band = (max - min) * 0.12
  return new Set(page.filter((l) => (l.y ?? 0) <= min + band || (l.y ?? 0) >= max - band))
}

// Une colonne droite est une colonne de LÉGENDES (photos) si la plupart de ses
// lignes sont courtes. Mesuré sur le PDF réel Mia Cardigan : sa colonne droite est
// une vraie colonne de TEXTE (longueur médiane ~60 caractères, seulement 7 à 22 % de
// lignes courtes selon la page) ; ses lignes courtes y sont des fins de phrase
// coupées par la mise en colonnes, pas des légendes. Sur le poncho (bug #8), mesuré
// sur le PDF réel, le profil n'est PAS net : sur les 11 pages à deux colonnes,
// seules 5 qualifient comme colonne de légendes (p1, p4, p6, p14, p15) ; 6 pages
// sont à 20–50 % de lignes courtes (isCaptionColumn=false), dont deux à exactement
// 50 %. Conséquence : la légende récurrente « #. comme ceci. » n'est apprise
// qu'avec 3 occurrences, pile le seuil (≥ 3, cf. plus bas) — la marge est NULLE,
// pas confortable ; resserrer ce seuil en pensant avoir du mou rouvrirait le bug #8.
const CAPTION_LEN = 20
// Seule une légende NUMÉROTÉE (« 12. Comme ceci. », « Image 5 », folio danois « Side 11 ») est écartée. Une ligne courte répétée sans numéro
// est du texte du patron : entrée de légende de diagramme (« = no stitch », imprimée sous chaque
// diagramme), compte de mailles (« (24) », « = 144 (160) sts »), intertitre (« Taille 6 »).
const NUMBERED_CAPTION_RE = /^\s*(?:\d{1,3}\s*[.)]\s*\p{L}\D*|(?:images?|photos?|fotos?|bild|billede|side)\s*\d{1,3})\s*$/iu
function isCaptionColumn(page) {
  const rc = page.filter((l) => l.rightCol)
  if (!rc.length) return false
  const short = rc.filter((l) => norm(l.text).length <= CAPTION_LEN).length
  return short * 2 > rc.length
}

const isCopyrightFooter = (text) => {
  const t = text.trim()
  return /^©\s?\p{L}/u.test(t) && t.split(/\s+/).length < 8
}

// Ligne reconnue comme bruit d'édition par les motifs connus (NOISE_RES) : en-tête caché
// `hobbii-pattern-sku:`, pied, numéro de page, mention légale. Sert à l'ancrage des images
// (associate.js) : ces lignes ne sont jamais la légende d'une photo.
export function isExplicitNoiseLine(text) {
  return !!noiseKind(text)
}

// Motif d'une telle ligne ('commercial', 'legal', 'contact', 'pageNumber'), null pour une autre.
export function noiseKind(text) {
  const t = String(text ?? '').trim()
  const re = t && t.length <= NOISE_MAX_LEN ? NOISE_RES.find((r) => r.test(t)) : null
  return re ? NOISE_KINDS.get(re) || 'commercial' : null
}

// Lignes de SOMMAIRE à écarter (cas réel, p2) : sur une page titrée « Table of contents »,
// « Sommaire »… (isTocPage, liste fermée de segment.js), les entrées « titre + numéro de page » et le
// titre du sommaire. Le numéro est en bout de ligne (« Back piece .... 9 ») ou seul sur sa ligne, à la
// hauteur du titre (l'extraction lit les titres en colonne, puis les numéros).
// Preuve exigée, un kit pouvant s'intituler « Contents » : au moins 3 entrées, numéros jamais
// décroissants ni supérieurs au nombre de pages, et au moins 2 titres (et le tiers des entrées)
// retrouvés seuls sur une page SUIVANTE.
// Rien ne se perd en silence :
// - une ligne SANS numéro n'est retirée que si elle est imprimée entre le titre du sommaire et sa
//   dernière entrée ET que son texte titre une page suivante (mont-blanc-socks : du contenu suit le
//   sommaire sur la même page) ;
// - après la dernière entrée retrouvée dans le patron, une ligne finie par un nombre (« Knit with
//   needles US 15 ») n'est une entrée que si son numéro est détaché (seul sur sa ligne, ou après des
//   points de conduite) et si elle suit à l'interligne du sommaire ;
// - le nombre de lignes retirées va dans `trace.tocLinesDropped` (stats de l'import).
const TOC_ENTRY_RE = /^(.*\p{L}.*?)([\s.…·_]+)(\d{1,3})$/u
const TOC_Y_TOL = 2.5
const TOC_GAP = 1.8 // blanc qui termine le sommaire, en fois son interligne
const tocKey = (t) => String(t).trim().replace(/\s*:$/, '').toLowerCase()
function tocLines(pages) {
  const out = new Set()
  ;(pages || []).forEach((page, p) => {
    if (!isTocPage(page)) return
    const later = new Set(pages.slice(p + 1).flat().map((l) => tocKey(l.text)))
    const inPages = (n) => n >= 1 && n <= pages.length
    const numbers = page.filter((l) => /^\d{1,3}$/.test(l.text.trim()))
    const heading = page.filter((l) => TOC_PAGE_TITLE_RE.test(l.text.trim()))
    const textLines = page.filter((l) => /\p{L}/u.test(l.text))
    const gapAbove = (l) => Math.min(...textLines.map((q) => (q.y ?? 0) - (l.y ?? 0)).filter((d) => d > TOC_Y_TOL))
    let entries = []
    for (const l of textLines) {
      if (heading.includes(l)) continue
      const inline = TOC_ENTRY_RE.exec(l.text.trim())
      const num = inline ? null : numbers.find((x) => Math.abs((x.y ?? 0) - (l.y ?? 0)) <= TOC_Y_TOL)
      if (!inline && !num) continue
      const title = inline ? inline[1] : l.text
      const number = Number(inline ? inline[3] : num.text)
      if (!inPages(number)) continue
      entries.push({ page: number, lines: num ? [l, num] : [l], detached: !!num || /[.…·_]/.test(inline[2]), known: later.has(tocKey(title)) })
    }
    const known = entries.filter((e) => e.known).length
    if (known < 2 || known * 3 < entries.length) return
    const gaps = entries.map((e) => gapAbove(e.lines[0])).sort((a, b) => a - b)
    const pitch = gaps[Math.floor(gaps.length / 2)]
    let end = entries.reduce((last, e, i) => (e.known ? i + 1 : last), 0)
    while (entries[end]?.detached && gapAbove(entries[end].lines[0]) <= pitch * TOC_GAP) end++
    entries = entries.slice(0, end)
    if (entries.length < 3 || entries.some((e, i) => i > 0 && e.page < entries[i - 1].page)) return
    for (const l of [...heading, ...entries.flatMap((e) => e.lines)]) out.add(l)
    const top = Math.max(...heading.map((l) => l.y ?? 0))
    const bottom = Math.min(...entries.map((e) => e.lines[0].y ?? 0))
    for (const l of textLines) {
      if ((l.y ?? 0) <= top && (l.y ?? 0) >= bottom && later.has(tocKey(l.text))) out.add(l)
    }
  })
  return out
}

// `keep` : lignes d'un tableau de mesures reconnu (size-grid.js), jamais prises pour une répétition de
// mise en page ni pour une légende de photo. `docTitle` : titre du patron, rendu ailleurs dans la fiche.
export function stripBoilerplate(pages, { keep = new Set(), trace = {}, docTitle = '' } = {}) {
  const pageCount = (pages || []).length
  const edges = (pages || []).map((p) => (p.length ? edgeLines(p) : new Set()))
  // Lignes structurelles : même texte normalisé, en bande de page, sur ≥ max(2, moitié) des pages.
  // (V2b2) Une ligne pairedRow n'APPREND jamais (exclue du comptage ci-dessous) : le
  // gabarit d'une rangée de GRILLE APPARIÉE (chart key imprimé sur plusieurs pages,
  // ex. saroyan-it p3/p4 « for reference ») ne doit pas nourrir repeated — sinon une
  // copie ORDINAIRE du même texte, ailleurs en bande, se ferait filtrer par
  // contamination. Restore-only : apprendre moins ne peut jamais supprimer plus.
  // Un en-tête ou un pied tient à la même hauteur d'une page à l'autre. Une fin de consigne qui tombe en
  // bord de page (« … = 24 mailles. », « Fasten off, weave in ends ») change de hauteur : elle reste.
  // Seul le titre du patron part à toute hauteur (mini-otter) : la fiche le porte déjà. Un slogan ou une
  // marque de hauteur variable reste : rien ne le distingue d'une légende (« = no stitch ») ou d'un
  // intertitre (« Notes ») répétés d'une page à l'autre.
  const bandLines = new Map() // texte normalisé -> [{ l, page, y }]
  pages?.forEach((page, i) => {
    for (const l of page) {
      const t = norm(l.text)
      if (!edges[i].has(l) || l.pairedRow || t.length < 4) continue
      if (!bandLines.has(t)) bandLines.set(t, [])
      bandLines.get(t).push({ l, page: i, y: l.y ?? 0 })
    }
  })
  const foldTitle = (t) => String(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const titleKey = foldTitle(docTitle)
  // Une légende, une définition ou un nom de partie reste, même identique au titre lu.
  const isTitleRepeat = (t) => !!titleKey && foldTitle(t) === titleKey && !/^\s*=|:/.test(t) && !execAbbrLine(t) && !kindForTitle(t)
  const threshold = Math.max(2, Math.ceil(pageCount / 2))
  const repeated = new Set() // les lignes elles-mêmes
  const pagesOf = (occ) => new Set(occ.map((o) => o.page)).size
  for (const occ of bandLines.values()) {
    if (pageCount < 2 || pagesOf(occ) < threshold) continue
    for (const { l, y } of occ) {
      const sameHeight = occ.filter((o) => Math.abs(o.y - y) <= BAND_Y_TOL)
      if (isTitleRepeat(l.text) || pagesOf(sameHeight) >= threshold) repeated.add(l)
    }
  }
  // Onglet de langue imprimé au bord gauche OU droit de la page (« FR », « ENG »…, PDF réel
  // Classic Sweater Soft Double) : le mécanisme `repeated` ci-dessus ne le voit jamais, pour
  // deux raisons cumulées — il n'apprend que dans les bandes haute/basse (edgeLines, 12 %)
  // alors que l'onglet est imprimé au MILIEU de la hauteur, et il ignore tout texte normalisé
  // de moins de 4 caractères (garde `t.length >= 4` de `repeated`). Détection dédiée : un
  // premier tour trop large (2-3 CAPITALES EXACTES sans restriction de vocabulaire) aurait
  // aussi supprimé de vrais contenus répétés d'une page à l'autre (étiquettes de grille/
  // tableau « RS », « WS », « CC », « MC », abréviations) — ENSEMBLE FERMÉ de codes de
  // langue (ISO 639-1) et de codes pays usuels des éditeurs de patrons, revenant au même y à
  // 1 pt près (ancré au premier point du groupe, pas de chaînage point à point) sur ≥ 2 pages
  // DIFFÉRENTES, quelle que soit la bande ; x n'entre pas en jeu (bord gauche p.2, bord droit
  // p.3 sur le PDF réel). Mesuré sur le corpus : 10/501 PDF touchés, 0 faux positif.
  const LANG_TAB_CODES = [
    'FR', 'EN', 'GB', 'UK', 'US', 'DE', 'NL', 'DA', 'DK', 'NO', 'SV', 'SE', 'FI', 'ES', 'IT',
    'PT', 'PL', 'CS', 'CZ', 'HU', 'IS', 'ET', 'LV', 'LT', 'RU', 'JA', 'JP', 'ZH', 'CN', 'KO',
  ]
  const LANG_TAB_RE = new RegExp(`^(?:${LANG_TAB_CODES.join('|')})$`)
  const langTabOccurrences = new Map() // texte exact -> [{ l, page, y }]
  pages?.forEach((page, i) => {
    for (const l of page) {
      // (V2b2, miroir de la garde `repeated` voisine) Une ligne pairedRow (grille
      // appariée) n'alimente jamais l'apprentissage : restore-only, comme ci-dessus.
      if (l.pairedRow) continue
      const t = l.text.trim()
      if (!LANG_TAB_RE.test(t)) continue
      if (!langTabOccurrences.has(t)) langTabOccurrences.set(t, [])
      langTabOccurrences.get(t).push({ l, page: i, y: l.y ?? 0 })
    }
  })
  const langTabs = new Set()
  for (const occ of langTabOccurrences.values()) {
    const sorted = [...occ].sort((a, b) => a.y - b.y)
    let anchor = sorted[0].y
    let group = [sorted[0]]
    const flushGroup = () => {
      if (new Set(group.map((o) => o.page)).size >= 2) group.forEach((o) => langTabs.add(o.l))
    }
    for (let k = 1; k < sorted.length; k++) {
      if (sorted[k].y - anchor <= 1) group.push(sorted[k])
      else { flushGroup(); group = [sorted[k]]; anchor = sorted[k].y }
    }
    flushGroup()
  }
  // Légendes photo récurrentes : une ligne COURTE de colonne droite (rightCol, posée
  // par lines.js sur les pages à deux colonnes) dont le texte normalisé se répète sur
  // plusieurs pages est une légende d'illustration (« Comme ceci », « Wie hier »),
  // jamais une instruction — routée en bruit. Contrairement à la répétition
  // structurelle (bandes de page), la garde ici est la COLONNE + la brièveté, ce qui
  // épargne un vrai rang répété au milieu de la page (« Finir avec 1 mc. »).
  // Garde ajoutée : on n'apprend une légende QUE sur une page dont la colonne droite
  // est réellement une colonne d'illustration. Sans elle, sur une page à deux colonnes
  // de TEXTE, la brièveté désignait du contenu : sur Mia Cardigan étaient détruits en
  // silence l'intertitre « All sizes. » (x5) et les fins de phrase coupées par la mise
  // en colonnes « increased) » (x7), « sts increased) » (x7) et « follows: » (x6).
  // Garde ajoutée (PDF réel ottolie-chevron-cardigan-with-pockets-fr/nl, colonne droite
  // « Diagramme X Légende ») : une entrée de glossaire (« END: maille endroit »,
  // « ENV: maille envers ») a la FORME clé/définition d'execAbbrLine — jamais une
  // légende photo. Une légende de diagramme redéfinit ses clés sur CHAQUE diagramme du
  // patron (Diagramme A/C/D/E…) : dès 3 diagrammes, la même clé franchit le seuil
  // d'occurrences ci-dessous et disparaissait en silence de TOUS les diagrammes sauf
  // le dernier lu. Retour du correctif crochet-cotton-makeup-pads-de-921e621a
  // (excludeExtremeBands, lines.js) : en corrigeant la détection bimodale 2-colonnes,
  // ce correctif fait basculer côté rightCol des pages jusque-là lues en mono-flux —
  // dont celle-ci, qui exerçait déjà ce garde-fou latent (jamais déclenché avant faute
  // de twoCols=true sur cette page précise).
  const capSeen = new Map()
  pages?.forEach((page) => {
    if (!isCaptionColumn(page)) return
    for (const l of page) {
      if (!l.rightCol || norm(l.text).length > CAPTION_LEN || !NUMBERED_CAPTION_RE.test(l.text)) continue
      if (execAbbrLine(norm(l.text))) continue
      // (V2b1, flower-child-children-s-sweater-fr p6) Un TOKEN DE GRILLE numérique
      // n'est jamais une légende photo : la colonne Manches de la table de mesures
      // (Taille | Devant-Dos | Manches) sort rightCol de la lecture 2-colonnes avec
      // des lignes courtes « 2 x 2 »/« 2 x 3 »/« 3 x 4 » dont le gabarit normalisé
      // « # x # » revenait 7 fois — appris comme légende récurrente (≥ 3), il
      // détruisait TOUTE la colonne (7 lignes de mesures perdues). Discriminant :
      // une vraie légende photo (« Comme ceci », « Wie hier ») n'est JAMAIS un token
      // numérique pur. Prédicat IMPORTÉ de lines.js (source unique, exporté en
      // préparatoire c54f7bb2) — jamais de copie locale (piège ROW_START_RE documenté
      // ci-dessus). Restore-only : n'apprendre MOINS de légendes ne peut jamais
      // supprimer davantage de contenu.
      if (isGridToken(l.text)) continue
      const k = norm(l.text)
      capSeen.set(k, (capSeen.get(k) || 0) + 1)
    }
  })
  // ≥ 3 occurrences d'une même légende courte de colonne droite = illustration
  // récurrente (« Comme ceci » revient à chaque photo de tour). Comptage par
  // occurrences (et non par page) : deux légendes sur la même page comptent double.
  const captions = new Set(
    [...capSeen.entries()].filter(([, n]) => n >= 3).map(([t]) => t),
  )
  // bug2 : fragment de lien enroulé — la ligne qui suit IMMÉDIATEMENT un lien boutique
  // reconnu (SHOP_URL_RE) et qui a la forme d'un reste de slug d'URL (isUrlFragment) est
  // elle-même du bruit, même si elle ne matche aucune NOISE_RES à elle seule.
  const urlFragments = (pages || []).map((page) => {
    const set = new Set()
    for (let j = 0; j < page.length - 1; j++) {
      if (SHOP_URL_RE.test(page[j].text.trim()) && isUrlFragment(page[j + 1].text)) {
        set.add(page[j + 1])
      }
    }
    return set
  })
  // (vague 7) Queues orphelines de pieds de page : la 1re moitié de la phrase est déjà
  // filtrée par un motif ci-dessus, mais le filtrage se fait ligne à ligne AVANT le
  // recoll des phrases coupées (bug documenté plus haut) — la queue wrappée survit
  // seule. Trois paires mesurées sur le corpus complet :
  //  - « ici » après « Obtenez votre fil et vos accessoires » (nadia + 5 PDF FR ; l'URL
  //    qui suit est déjà filtrée par SHOP_URL_RE) ;
  //  - « yarn. » après « …entitled to receive help from the store that sold you the »
  //    (lemon-heart, sunny-song + 8 PDF DROPS EN) ;
  //  - « Anleitung. » après « Urheberrechte. Mehr dazu … ganz unten auf der Seite zu
  //    jeder » (sunflower, back-to-the-beach + 8 PDF DROPS DE).
  // Volontairement CONTEXTUELLES (paire mot-orphelin + fin de ligne précédente), JAMAIS
  // globales : « ^yarn\.$ » nu détruirait du VRAI contenu — mesuré dans le corpus
  // (bow-children-s-suit « …on stitch wire/scrap / yarn. », pink-heart-sweater
  // « Remember extra / yarn. », frozen-flower/the-jack-cat « …and cut the / yarn. ») ;
  // « ^ici$ » nu détruirait le titre letter-spaced « Comm / encer / ici » (« Commencer
  // ici », butterfly-besties) ; « Anleitung. » seul serait un titre DE plausible
  // (aucune occurrence pleine ligne hors DROPS dans le corpus, mais la garde reste
  // requise par construction). Même voie ad hoc qu'urlFragments ci-dessus.
  const ORPHAN_TAIL_RE = /^(?:ici|yarn\.|anleitung\.)$/i
  const ORPHAN_TAIL_PREV_RE =
    /(?:obtenez votre fil et vos accessoires\s*:?\s*|sold you the\s*|zu jeder\s*)$/i
  const orphanTails = (pages || []).map((page) => {
    const set = new Set()
    for (let j = 1; j < page.length; j++) {
      if (ORPHAN_TAIL_RE.test(page[j].text.trim()) && ORPHAN_TAIL_PREV_RE.test(page[j - 1].text.trim())) {
        set.add(page[j])
      }
    }
    return set
  })
  // (D3, défauts DROPS vague 2, 03/09) Cascades directionnelles : le filtrage étant ligne à
  // ligne AVANT recollage, une phrase de pied de page coupée en deux par la mise en page
  // n'était filtrée qu'à moitié — la moitié « utile » part (NOISE_RES), la queue survit
  // seule en note absurde. Témoins mesurés to-the-beach-fr-c33da181.pdf.txt l.68-77 :
  // « …vous a vendu le fil pour toute » + « assistance complémentaire. » ;
  // « …en bas de chacune des pages de » + « notre site. » ;
  // « …en vous rendant sur la page du modèle » avant « sur garnstudio.com ».
  // « Bruit explicite » = retiré par NOISE_RES seul (jamais repeated/captions, qui
  // requièrent des conditions supplémentaires ; lignes complètes par construction).
  // Cascades bornées à la MÊME PAGE et à une bande de cascade PROPRE (cascadeEdges,
  // 12 % ∪ bas de page 35 % — cf. commentaire dédié) ; les satellites Hobbii mid-section
  // restent hors périmètre (orphanTails les garde). Trois configurations géométriques
  // mesurées sur le corpus complet :
  //  1. pied dans la bande 12 % haut/bas d'edgeLines → couvert dès le round 0 ;
  //  2. pied de page multi-lignes DROPS (~100-110 px) occupant jusqu'à 35 % de
  //     l'étendue y de SA page → couvert par l'extension bas de page (round 1, le
  //     gabarit fusionné « Vous trouverez N tutoriels vidéo… la page du modèle /
  //     assistance complémentaire. » sur 10 PDF FR + 8 NL) ;
  //  3. pied DÉBORDÉ sur la page suivante (blueberry-picking fr/nl, lemon-heart fr,
  //     sunflower-slip-top fr/nl) → résiduel documenté HORS périmètre : le trancher
  //     exigerait une règle « page majoritairement bruit », non tentée dans ce lot.
  const explicitNoise = (pages || []).map((page) => {
    const set = new Set()
    for (const l of page) {
      const t = l.text.trim()
      if (t && t.length <= NOISE_MAX_LEN && NOISE_RES.some((re) => re.test(t))) set.add(l)
    }
    return set
  })
  const LOWER_START_RE = /^[a-zà-öø-ÿæœ]/
  // (round 1) Bande de cascade PROPRE, distincte d'edgeLines : edgeLines reste INTACT
  // (répétition structurelle et légendes continuent de consulter la bande 12 %), les
  // cascades voient l'union avec une extension BAS DE PAGE UNIQUEMENT à 35 % de
  // l'étendue y (coords PDF, y vers le haut : bas de page = y FAIBLE, soit
  // y ≤ min + 0,35 × étendue — mesuré sur to-the-beach p3, le bloc pied de page DROPS
  // occupe les positions 0-28 % de l'étendue). Jamais le côté HAUT : mesuré, une bande
  // symétrique élargie (40 %) détruirait « uA » (légende allemande de diagramme,
  // stanley-the-knitting-bear p8) que la bande 12 % haute protège.
  const cascadeEdges = (pages || []).map((p, i) => {
    if (!p.length) return edges[i]
    const ys = p.map((l) => l.y ?? 0)
    const min = Math.min(...ys)
    const ext = (Math.max(...ys) - min) * 0.35
    return new Set([...edges[i], ...p.filter((l) => (l.y ?? 0) <= min + ext)])
  })
  // (round 1) Garde « déclencheur = prose » : la ligne de bruit qui DÉCLENCHE la
  // cascade doit être de la prose (pied de page DROPS : « sur garnstudio.com »,
  // « …contacter le magasin qui vous a vendu… », copyright), pas un bloc contact/CTA
  // compacté. Hors prose = ligne commençant par une URL ou un @/#, email entier, ou
  // contenant un domaine boutique Hobbii. Mesuré sur le corpus : la bande 35 % seule
  // détruirait 15 lignes Hobbii (« If you have any questions… email us at »,
  // « Buy the yarn here », « Bestelle Garn und Zubehör hier »…) dont les voisins ne
  // sont PAS des queues de phrase. Substituée au simple !SHOP_URL_RE.test(prev) du
  // round 0 (elle le subsume) et appliquée AUSSI à la cascade arrière.
  const NON_PROSE_START_RE = /^(?:https?:\/\/|www\.|[@#]\w+)/
  const EMAIL_LINE_RE = /^\S+@\S+\.\S+$/
  const isProseTrigger = (t) =>
    !NON_PROSE_START_RE.test(t) && !EMAIL_LINE_RE.test(t) && !SHOP_DOMAIN_RE.test(t)
  const shopHeads = (pages || []).map(shopHeadings)
  const noiseCascades = (pages || []).map((page, i) => {
    const set = new Set()
    for (let j = 1; j < page.length; j++) {
      const prev = page[j - 1]
      const cur = page[j]
      const t = cur.text.trim()
      // Cascade AVANT : queue minuscule courte juste après une ligne de bruit explicite
      // en bande (« …vous a vendu le fil pour toute » + « assistance complémentaire. » ;
      // « …en bas de chacune des pages de » + « notre site. »). Borne 26 = longueur
      // normalisée du plus long témoin, « assistance complémentaire. », point final
      // compris. Gardes : pas un rang (isRowStart), pas une entrée de glossaire
      // (execAbbrLine), DÉCLENCHEUR = prose (isProseTrigger — sans elle, « maschenprobe »,
      // vrai titre de section, après un lien boutique disparaissait), et la QUEUE
      // elle-même en bande + MINUSCULE en tête : le pied de page structurel Hobbii (SKU,
      // « Powered by TCPDF ») précède dans l'ordre de lecture le titre de section qui
      // suit (« Abréviations: », « Anleitung », « ACABADO », « Amusez-vous! »,
      // « Abb. 7 » — mesuré, 40 lignes de titres/légendes détruites sur 25 PDF du
      // corpus sans ces deux gardes ; « uA », légende allemande, même sort depuis un
      // SKU). Les trois témoins ci-dessus sont tous minuscules et en bande — aucune
      // vraie queue ne commence par une majuscule. Un chiffre signe une consigne (« end) 12 fois; 60 m »).
      if (
        explicitNoise[i].has(prev) && cascadeEdges[i].has(prev) && isProseTrigger(prev.text.trim()) &&
        cascadeEdges[i].has(cur) && LOWER_START_RE.test(t) && norm(t).length <= 26 && !/\d/.test(t) &&
        !isRowStart(t) && !execAbbrLine(norm(t))
      ) { set.add(cur); continue }
      // Cascade ARRIÈRE : la précédente finit SANS ponctuation sur un mot minuscule et la
      // retirée est un fragment court minuscule en bande (« …sur la page du modèle » +
      // « sur garnstudio.com »). La garde « fin sans ponctuation + mot minuscule » est la
      // signature d'une phrase coupée, pas d'un titre ni d'un rang ; déclencheur =
      // prose (même garde que la cascade avant).
      if (
        explicitNoise[i].has(cur) && cascadeEdges[i].has(cur) && isProseTrigger(t) &&
        cascadeEdges[i].has(prev) &&
        t.length <= 40 && LOWER_START_RE.test(t) &&
        /[a-zà-öø-ÿæœ]$/.test(prev.text.trim())
      ) set.add(prev)
    }
    return set
  })
  // Croissant Sweater (07/12) : bandeau de couverture « KUTOVAKIKA | KNIT PATTERN » (12 pt), posé
  // AVANT le titre sur la page 0, qui ouvrait une section du même nom. Retire seulement une ligne
  // « <1 à 6 mots> | KNIT/CROCHET PATTERN » de la page 0, en capitales, de taille inférieure à la
  // plus grande de la page et placée avant elle (le titre). Ne retire pas la même ligne ailleurs,
  // ni après le titre, ni sur une autre page.
  const COVER_BANNER_RE = /^(?:\S+\s+){0,5}\S+\s*\|\s*(?:KNIT|CROCHET)\s+PATTERN$/
  const coverBanners = new Set()
  const p0 = (pages || [])[0] || []
  const titleSize = Math.max(0, ...p0.map((l) => l.size || 0))
  const titleIdx = p0.findIndex((l) => (l.size || 0) === titleSize)
  p0.forEach((l, j) => {
    if (j < titleIdx && (l.size || 0) < titleSize && COVER_BANNER_RE.test(l.text.trim())) coverBanners.add(l)
  })
  // Croissant Sweater (07/12) : pied « ©Veronika Lindberg Kutovakika NN » sur chaque page. Cause : norm()
  // écrase le numéro en « # », donc les pages numérotées partagent une clé (retirées par `repeated`),
  // mais les pages SANS numéro (1, 2) et la couverture (« @Kutovakika ») ont chacune une autre clé,
  // comptée 1 ou 2 fois, sous le seuil : ces lignes survivaient. Règle dédiée : ligne courte (< 8 mots)
  // « © » + lettre, dans la bande basse de sa page, dont la clé (sans « @», sans numéro final) revient
  // sur au moins 2 pages. Ne retire pas une mention « © » au milieu d'une page, ni vue sur une seule page.
  const copyrightKey = (t) => norm(t).replace(/@/g, '').replace(/\s*#$/, '')
  const copyrightSeen = new Map()
  pages?.forEach((page) => {
    const ys = page.map((l) => l.y ?? 0)
    const bottom = Math.min(...ys) + (Math.max(...ys) - Math.min(...ys)) * 0.12
    const keys = new Set(page.filter((l) => !l.pairedRow && (l.y ?? 0) <= bottom && isCopyrightFooter(l.text)).map((l) => copyrightKey(l.text)))
    for (const k of keys) copyrightSeen.set(k, (copyrightSeen.get(k) || 0) + 1)
  })
  const copyrightFooters = new Set()
  pages?.forEach((page) => {
    const ys = page.map((l) => l.y ?? 0)
    const bottom = Math.min(...ys) + (Math.max(...ys) - Math.min(...ys)) * 0.12
    for (const l of page) {
      if (!l.pairedRow && (l.y ?? 0) <= bottom && isCopyrightFooter(l.text) && copyrightSeen.get(copyrightKey(l.text)) >= 2) copyrightFooters.add(l)
    }
  })
  // Creamohne (09/12) : mention « Copyright … Creative Commons … » répétée sur les pages 4 à 7, imprimée
  // au MILIEU des pages 5 à 7 (sous les diagrammes), donc hors des bandes de `repeated` : elle sortait
  // trois fois. Règle dédiée : même texte normalisé, contenant « copyright », « © » ou « Creative
  // Commons », sur au moins 3 pages ; on garde la PREMIÈRE occurrence, on retire les suivantes. Jamais un pied de page
  // numéroté (fini par « | » ou un numéro de page : « … | © Hobbii 2025 | 3 », mesuré, laissé aux règles
  // de pied de page), jamais une rangée de patron (isRowStart) ni une ligne pairedRow, jamais une ligne sans mot de licence.
  const LICENSE_RE = /copyright|©|creative commons/i
  const PAGE_FOOTER_END_RE = /(?:\||\s\d{1,3})\s*$/
  const isLicenseLine = (l) => !l.pairedRow && LICENSE_RE.test(l.text) && !isRowStart(l.text.trim()) && !PAGE_FOOTER_END_RE.test(l.text)
  const licensePages = new Map()
  pages?.forEach((page, i) => {
    for (const l of page) {
      if (!isLicenseLine(l)) continue
      const k = norm(l.text)
      if (!licensePages.has(k)) licensePages.set(k, new Set())
      licensePages.get(k).add(i)
    }
  })
  const repeatedLicense = new Set()
  const licenseKept = new Set()
  pages?.forEach((page) => {
    for (const l of page) {
      if (!isLicenseLine(l)) continue
      const k = norm(l.text)
      if ((licensePages.get(k)?.size || 0) < 3) continue
      if (licenseKept.has(k)) repeatedLicense.add(l)
      else licenseKept.add(k)
    }
  })
  // La mention tient sur plusieurs lignes (Creamohne : la dernière, « license, please go to: … », ne
  // contient aucun mot de licence). Une ligne retirée entraîne les lignes qui la suivent tant qu'elles
  // sont identiques (texte normalisé), rang pour rang, à celles qui suivent la première occurrence
  // gardée, commencent par une minuscule et ne finissent pas par un numéro de page (Meris Tee : « … 21 » suit une ligne de tirets qui ouvre un titre, le retirer le viderait et le ferait tomber) (suite de phrase ; un titre « Chart-C » suivant la mention reste) : le bloc entier est une copie, jamais une ligne seule jugée sur son contenu.
  const licenseFirst = new Map()
  pages?.forEach((page, i) => {
    page.forEach((l, j) => {
      if (!isLicenseLine(l) || repeatedLicense.has(l)) return
      const k = norm(l.text)
      if (licensePages.get(k)?.size >= 3 && !licenseFirst.has(k)) licenseFirst.set(k, { page, j })
    })
  })
  pages?.forEach((page, pi) => {
    page.forEach((l, j) => {
      if (!repeatedLicense.has(l)) return
      const first = licenseFirst.get(norm(l.text))
      if (!first) return
      for (let m = 1; j + m < page.length && first.j + m < first.page.length; m++) {
        const cur = page[j + m]
        const ref = first.page[first.j + m]
        if (cur.pairedRow || isRowStart(cur.text.trim()) || isLicenseLine(cur) || PAGE_FOOTER_END_RE.test(cur.text) || !LOWER_START_RE.test(cur.text.trim()) || norm(cur.text) !== norm(ref.text)) break
        repeatedLicense.add(cur)
      }
    })
  })
  const toc = tocLines(pages)
  trace.tocLinesDropped = toc.size
  // Étiquettes posées sur un schéma (figure-labels.js) : écartées, et comptées.
  const figureLabels = (pages || []).map((page) => findFigureLabels(page))
  trace.figureLabelsDropped = figureLabels.reduce((n, set) => n + set.size, 0)
  // Combien de lignes partent ici, par motif : rien ne disparaît sans trace.
  const dropped = { commercial: 0, legal: 0, contact: 0, pageNumber: 0, caption: 0, repeated: 0 }
  trace.noiseLinesDropped = dropped
  const drop = (kind) => {
    dropped[kind] += 1
    return false
  }
  return (pages || []).map((page, i) =>
    page
      .filter((l) => {
        const t = l.text.trim()
        if (!t) return false
        if (toc.has(l)) return false
        if (keep.has(l)) return true
        if (figureLabels[i].has(l)) return false
        if (coverBanners.has(l)) return drop('repeated')
        if (copyrightFooters.has(l)) return drop('legal')
        if (repeatedLicense.has(l)) return drop('legal')
        // Borne de longueur AVANT le balayage NOISE_RES — c'est la boucle la plus chaude du
        // module (chaque ligne de chaque page y passe). Deux motifs de la liste sont
        // quadratiques : `^o[ùu] acheter|…|wo (?:du|sie).*kauf|…|waar (?:je .*)?koop|…` ne
        // porte son `^` que sur SA PREMIÈRE alternative, si bien que les suivantes sont
        // relancées depuis chaque position de la ligne, `.*` compris (mesuré : 731 ms sur
        // 96 000 caractères, 196 ms sur 48 000). Ancrer les autres alternatives changerait
        // la reconnaissance (elles matchent aujourd'hui en milieu de ligne) : on borne donc,
        // sans toucher aux motifs. Une ligne de bruit d'édition — numéro de page, mention
        // légale, lien boutique — est courte par nature ; à 4 000 caractères le pire cas
        // tombe à ~1,4 ms et le repli va dans le bon sens : la ligne est CONSERVÉE, jamais
        // supprimée à tort (règle du dépôt : ne jamais perdre d'information).
        const kind = noiseKind(t)
        // Un filet de tirets n'est pas du texte : il n'est pas compté.
        if (kind) return /[\p{L}\p{N}]/u.test(t) ? drop(kind) : false
        // (V2b2) Exemption pairedRow : une rangée de GRILLE APPARIÉE (readPairedGrid,
        // lines.js — chart key saroyan-it, défaut PRÉEXISTANT : 6/10 entrées déjà
        // perdues avant V1 par ces mêmes filtres) n'est jamais un en-tête/pied
        // structurel, même courte et répétée en bande de page sur plusieurs pages.
        // Une garde TEXTE seule est insuffisante : execAbbrLine exige un séparateur
        // (« = », « : ») et un libellé de diagramme comme « knit thru back loop » n'en
        // a pas — seul le FLAG posé par lines.js (et voyagé par les spreads {...l} de
        // toLines/reflow) porte le contexte « rangée de grille ». Restore-only.
        const nt = norm(t)
        if (repeated.has(l) && !isRowStart(t)) return drop('repeated')
        if (langTabs.has(l)) return drop('commercial')
        if (urlFragments[i].has(l)) return drop('commercial')
        if (orphanTails[i].has(l)) return drop('commercial')
        if (noiseCascades[i].has(l)) return drop('commercial')
        // Légende APPRISE de la colonne droite : une fois identifiée, on l'écarte
        // partout où elle forme une ligne à elle seule — y compris les grilles photo
        // où certaines légendes tombent côté gauche (rc=false), sans toucher aux
        // instructions (dont le texte normalisé ne coïncide jamais avec la légende).
        // (V2b1) Miroir de la garde d'apprentissage : un token de grille numérique
        // (isGridToken) n'est jamais une légende, même si son gabarit normalisé
        // coïncide avec une clé apprise — une clé « # x # » ne peut plus être apprise
        // depuis un token court, mais peut encore l'être depuis une ligne LONGUE de
        // chiffres (> 12 chars, hors isGridToken) dont le gabarit écrasé
        // collisionnerait avec un token court d'une autre page. Restore-only par
        // construction.
        if (captions.has(nt) && NUMBERED_CAPTION_RE.test(t)) return drop('caption')
        return true
      })
      // BB4 : une bannière de tirets peut se coller à du texte via le reflow
      // (« Garngrupp C eller A + A ------------------------ »). La ligne n'est plus
      // PUREMENT une bannière (elle a du texte) donc NOISE_RES ne l'enlève pas :
      // on NETTOIE (sans supprimer la ligne) un run terminal de ≥ 6 tirets/underscore.
      // Seuil ≥ 6 pour ne pas toucher « 8-10 » ni un tiret cadratin isolé ; fin de ligne seule.
      .map((l) => (shopHeads[i].has(l) && !keep.has(l) ? { ...l, shopHead: true } : l))
      .map((l) => {
        const cleaned = l.text.replace(/\s*[-–—_]{6,}\s*$/, '')
        // Le texte change ici (bannière de tirets retirée) : parts pointerait vers
        // l'ancien découpage et mentirait sur le texte réellement produit — invalidée.
        return cleaned === l.text ? l : { ...l, text: cleaned, parts: undefined }
      }),
  )
}
