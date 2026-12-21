// Muskelgruppen für die Muskelkarte (ab v0.22.0) und ihre Zuordnung zu den Übungen.
// P = hauptsächlich beansprucht (zählt 1), S = mitbeansprucht (zählt 0,5).
// Dehn-, Entspannungs- und Beckenbodenübungen sind bewusst nicht zugeordnet: Sie belasten die Muskeln nicht im Sinne von Training.

export const MUSCLES = {
  brust: { label: 'Brust', view: 'front' }, schulter_v: { label: 'Schulter vorne', view: 'front' }, bizeps: { label: 'Bizeps', view: 'front' },
  unterarm: { label: 'Unterarme', view: 'front' }, bauch: { label: 'Gerader Bauch', view: 'front' }, seitbauch: { label: 'Seitliche Bauchmuskeln', view: 'front' },
  hueftbeuger: { label: 'Hüftbeuger', view: 'front' }, quadrizeps: { label: 'Oberschenkel vorne', view: 'front' }, adduktoren: { label: 'Oberschenkel innen', view: 'front' },
  schienbein: { label: 'Schienbein', view: 'front' },
  nacken: { label: 'Nacken / oberer Trapez', view: 'back' }, schulter_h: { label: 'Schulter hinten', view: 'back' }, ruecken_oben: { label: 'Oberer Rücken', view: 'back' },
  lat: { label: 'Breiter Rückenmuskel', view: 'back' }, rueckenstrecker: { label: 'Unterer Rücken', view: 'back' }, trizeps: { label: 'Trizeps', view: 'back' },
  gesaess: { label: 'Gesäß', view: 'back' }, gesaess_seite: { label: 'Gesäß seitlich', view: 'back' }, beinbeuger: { label: 'Oberschenkel hinten', view: 'back' },
  waden: { label: 'Waden', view: 'back' },
};

const m = (P, S = '') => ({ P: P.split(' ').filter(Boolean), S: S.split(' ').filter(Boolean) });
export const EX_MUSCLES = {
  aufstehen: m('quadrizeps gesaess', 'beinbeuger'), kniehebensitzend: m('hueftbeuger', 'bauch'), beinstrecken: m('quadrizeps'),
  wandliegestuetz: m('brust', 'schulter_v trizeps'), fersenheben: m('waden'), seitbein: m('gesaess_seite'),
  tischliegestuetz: m('brust trizeps', 'schulter_v bauch'), tischplank: m('bauch', 'schulter_v seitbauch'),
  kniebeuge: m('quadrizeps gesaess', 'beinbeuger rueckenstrecker adduktoren'), ausfallschritt: m('quadrizeps gesaess', 'beinbeuger adduktoren waden'),
  bruecke: m('gesaess', 'beinbeuger rueckenstrecker'), vierfuessler: m('rueckenstrecker gesaess', 'schulter_h bauch'),
  marschsitzend: m('hueftbeuger', 'quadrizeps'), boxensitzend: m('schulter_v', 'trizeps bizeps seitbauch'),
  gehen: m('waden quadrizeps', 'gesaess beinbeuger'), langsamgehen: m('', 'waden quadrizeps'), marschstehend: m('hueftbeuger', 'waden quadrizeps'),
  seitschritt: m('gesaess_seite adduktoren', 'waden'), schattenboxen: m('schulter_v', 'trizeps seitbauch waden'), stepjack: m('schulter_v gesaess_seite', 'waden adduktoren'),
  treppe: m('quadrizeps gesaess', 'waden'), bergsteiger: m('bauch hueftbeuger', 'schulter_v quadrizeps'),
  einbeinstand: m('waden gesaess_seite', 'schienbein'), tandemstand: m('', 'waden gesaess_seite'),
  bodenliegestuetz: m('brust trizeps', 'schulter_v bauch'), bodenplank: m('bauch', 'seitbauch schulter_v rueckenstrecker'), seitstuetz: m('seitbauch', 'gesaess_seite schulter_v'),
  wandsitzen: m('quadrizeps', 'gesaess'), ausfallvorwaerts: m('quadrizeps gesaess', 'beinbeuger adduktoren'), superman: m('rueckenstrecker', 'gesaess ruecken_oben schulter_h'),
  kniebeugehalten: m('quadrizeps', 'gesaess'), schultertippen: m('bauch schulter_v', 'seitbauch trizeps'), stuhldips: m('trizeps', 'brust schulter_v'),
  einbeinbruecke: m('gesaess', 'beinbeuger rueckenstrecker'), diamantliegestuetz: m('trizeps brust', 'schulter_v'), pikeliegestuetz: m('schulter_v', 'trizeps nacken'),
  archerliegestuetz: m('brust', 'trizeps schulter_v'), bulgarisch: m('quadrizeps gesaess', 'beinbeuger adduktoren'), pistolstuhl: m('quadrizeps gesaess', 'waden'),
  hollowhold: m('bauch', 'hueftbeuger'), klappmesser: m('bauch hueftbeuger'), hampelmann: m('waden schulter_v', 'gesaess_seite adduktoren'),
  kniehebenlauf: m('hueftbeuger waden', 'quadrizeps'), burpee: m('quadrizeps brust', 'schulter_v trizeps bauch waden'), sprungkniebeuge: m('quadrizeps gesaess', 'waden'),
  skater: m('gesaess_seite quadrizeps', 'waden adduktoren'), sprungausfall: m('quadrizeps gesaess', 'waden'), hocksprung: m('quadrizeps waden', 'gesaess'),
  bergsteigerboden: m('bauch hueftbeuger', 'schulter_v quadrizeps'), joggen: m('waden quadrizeps', 'gesaess beinbeuger hueftbeuger'),
  einbeinkreuzheben: m('beinbeuger gesaess', 'rueckenstrecker gesaess_seite'), kh_goblet: m('quadrizeps gesaess', 'bauch rueckenstrecker adduktoren'),
  kh_kreuzheben: m('beinbeuger gesaess', 'rueckenstrecker unterarm'), kh_rudern: m('lat ruecken_oben', 'bizeps schulter_h'), kh_druecken: m('schulter_v', 'trizeps nacken bauch'),
  kb_swing: m('gesaess beinbeuger', 'rueckenstrecker schulter_v unterarm'), haengen: m('lat unterarm', 'schulter_h'), negativklimmzug: m('lat bizeps', 'ruecken_oben unterarm'),
  klimmzug: m('lat bizeps', 'ruecken_oben unterarm'), kniehebenhaengend: m('bauch hueftbeuger', 'unterarm lat'), band_pullapart: m('ruecken_oben schulter_h', 'nacken'),
  band_rudern: m('ruecken_oben lat', 'bizeps schulter_h'), band_seitgehen: m('gesaess_seite'), aussenrotation: m('schulter_h'), ytw: m('ruecken_oben schulter_h', 'nacken rueckenstrecker'),
  wandplus: m('schulter_v', 'brust'), handgelenkbeuger: m('unterarm'), unterarmdrehen: m('unterarm'), fingerspreizen: m('unterarm'), wurfstand: m('', 'waden gesaess_seite bauch'),
  rolle: m('quadrizeps gesaess', 'beinbeuger waden'), zuegiggehen: m('waden quadrizeps', 'gesaess beinbeuger'),
  wadenhalten: m('waden'), wadeneinbein: m('waden'), wadenexzentrisch: m('waden'), soleussitzend: m('waden'),
  deadbug: m('bauch', 'hueftbeuger'), mcgillcurlup: m('bauch'), seitstuetzknie: m('seitbauch', 'gesaess_seite'), pogo: m('waden', 'schienbein'),
  stepup: m('quadrizeps gesaess', 'waden'), band_pallof: m('seitbauch bauch', 'schulter_v'), koffertragen: m('seitbauch unterarm', 'nacken gesaess_seite'),
};
/** Importierte Aktivitäten ohne Übungsliste: grobe Zuordnung je Sportart. */
export const SPORT_MUSCLES = { rad: EX_MUSCLES.rolle, rolle: EX_MUSCLES.rolle, lauf: EX_MUSCLES.joggen, gehen: EX_MUSCLES.gehen };
