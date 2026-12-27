const words = (list: string): string[] => list.trim().split(/\s+/);

/**
 * Words that say nothing about a subject, English and Italian, three letters or more. How rare a word is in the notes
 * can't tell: with notes in two languages "che" is in a third of them, as a real subject may be.
 * ponytail: two languages; for another one rarity alone decides, until its list is added here.
 */
export const COMMON_WORDS: ReadonlySet<string> = new Set([
  ...words(`
    the and for with about from that this these those have has had any all can could would should will shall may might must
    our your you yours his her hers him she they them their theirs its who whom whose which what when where why how
    did does doing done was were are been being not nor but yet into onto than then also some much many more most less least few
    there here out off over under again once only very too just even still ever never always often both each every either
    neither other another such same own because while until before after above below between through during against without
    within upon per via now today tomorrow yesterday get gets got make makes made take takes took let lets
    one two three four five six seven eight nine ten first second third last next new old good bad
    don doesn didn isn aren wasn weren won wouldn couldn shouldn say says said see seen want wants need needs
    ask asks asked tell tells told give gives gave given`),
  ...words(`
    che chi cosa come quando dove quale quali quanto quanta quanti quante perché perche
    del dello della dei degli delle dal dallo dalla dai dagli dalle nel nello nella nei negli nelle sul sullo sulla sui sugli
    sulle col coi alla allo alle agli per con tra fra una uno gli non più piu meno anche ancora già gia solo sempre mai poi
    dopo prima ora adesso oggi domani ieri qui qua però pero oppure anzi quindi così cosi mentre finché finche senza sotto
    sopra dentro fuori verso contro circa entro oltre fino
    sono sei siamo siete era erano ero essere stato stata stati state sia siano fosse sarà sara saranno
    abbiamo avete hanno avere aveva avevano avuto abbia fare fatto fatta fatti fate fanno facciamo faccio
    può puo possono posso possiamo potrebbe deve devono devo dobbiamo vuole vogliono voglio vanno andare andato
    mio mia miei mie tuo tua tuoi tue suo sua suoi sue nostro nostra nostri nostre vostro vostra loro lui lei noi voi
    questo questa questi queste quello quella quelli quelle quel quei ogni ognuno qualche qualcuno alcuni alcune tutto tutta
    tutti tutte altro altra altri altre stesso stessa molto molta molti molte poco poca pochi poche troppo troppe tanto tanti
    due tre quattro cinque sette otto nove dieci primo secondo terzo ultimo ultima prossimo prossima nuovo nuova nuovi
    nuove bene male meglio cose volta volte
    chiedere chiede chiedi chiesto dire dice detto dare dato`),
]);

/** Days and months: they put a note in time. Two notes are not related because both say "Friday". */
export const CALENDAR_WORDS: ReadonlySet<string> = new Set(words(`
  monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october
  november december day days week weeks weekend month months year years hour hours minute minutes morning afternoon evening
  lunedì lunedi martedì martedi mercoledì mercoledi giovedì giovedi venerdì venerdi sabato domenica gennaio febbraio marzo
  aprile maggio giugno luglio agosto settembre ottobre novembre dicembre giorno giorni settimana settimane mese mesi anno anni
  ore minuti mattina pomeriggio sera`));
