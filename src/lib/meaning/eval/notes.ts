// Fictional notes in Italian and English, and questions worded unlike them, for measuring search by meaning
// (quality.eval.test.ts). `# ` starts a heading. Each question names the notes that answer it; `ask` is what a right
// answer from Ask your notes holds.

export interface EvalNote { key: string; type: string; title: string; lines: string[] }
/** exact: a name, a code or a figure. words: the note's own words. synonym: other words, same language. cross: the other language. */
export type Kind = 'exact' | 'words' | 'synonym' | 'cross';
export interface EvalQuery { q: string; kind: Kind; keys: string[]; ask?: string }

const n = (key: string, type: string, title: string, ...lines: string[]): EvalNote => ({ key, type, title, lines });

export const NOTES: EvalNote[] = [
  n('offsite', 'Meeting', 'Budget call', '# Offsite', 'The offsite budget is €5,400 for twelve people.', 'Maya books the venue in Lucca by 20 February.', '# Other', 'If it rains we stay in and use the big room.'),
  n('car', 'Page', 'Renault', 'The car needs new brake pads before the summer.', 'The garage on Mill Lane quoted €240, parts included.'),
  n('sleep', 'Daily Note', '2026-11-18', 'Slept badly again, four hours at most. Woke at 3 and could not fall back.', 'No coffee after lunch from tomorrow.'),
  n('salary', 'Meeting', 'One to one with Priya', '# Pay', 'Priya wants a pay rise at the spring review; she is at 41k now.', '# Growth', 'She would like to lead the next project.'),
  n('landlord', 'Page', 'Flat in Via Verdi', 'The landlord wants the rent by the 5th of each month.', 'Deposit: three months, given back when we leave.'),
  n('churn', 'Page', 'Why people leave', 'Most customers who cancelled in October said the setup took too long.', 'Only two of thirty named the price.'),
  n('layoff', 'Meeting', 'Company update', 'The Leeds office closes in June. Eleven people lose their jobs.', 'Severance is two weeks for each year.'),
  n('hiring', 'Project', 'Second designer', 'We offered the job to Noor on Tuesday. She answers by Friday.', 'If she says no, Tomas is next.'),
  n('laptop', 'Page', 'Work computer', 'The laptop battery lasts under two hours. IT swaps it if I bring it in on a Monday.'),
  n('allergy', 'Page', 'Leo at school', 'Leo cannot eat peanuts or cashews: his throat swells.', 'The pen is in the blue pouch of his backpack.'),
  n('flight', 'Page', 'Lisbon trip', 'We land at 21:40, so the hotel has to hold the room.', 'The way back is on Sunday at noon, from terminal 2.'),
  n('gym', 'Daily Note', '2026-10-06', 'Back to lifting after the summer. Squat 60 kg, knee fine.', 'Next time warm up longer.'),
  n('garden', 'Page', 'Garden plan', 'Tomatoes go along the south wall, beans behind them.', 'The shed roof leaks near the door.'),
  n('book', 'Page', 'The Long Harbour', 'A novel about a lighthouse keeper who stops talking.', 'Ada lent it to me; give it back before Christmas.'),
  n('outage', 'Meeting', 'Incident review', '# What happened', 'The site was down for 47 minutes on Black Friday.', 'An expired certificate stopped every payment.', '# Next', 'Yusuf sets an alert thirty days before expiry.'),
  n('newsletter', 'Page', 'Welcome email test', 'Retention went from 38% to 41% with the shorter email.', 'Ines thinks half of it is the holiday effect.'),
  n('print', 'Page', 'Harbor Print', 'Brochure: 24 pages, 3,000 copies. €1,870 if we confirm by Friday, €2,050 after.', 'Tobias needs the files in CMYK.'),
  n('wedding', 'Page', 'Sara and Milo', 'They get married on 12 September in the hills near Asolo.', 'Gift: we all put in fifty euros, Clara collects.'),
  n('dentist', 'Daily Note', '2026-12-02', 'Dentist: the filling on the left side came out, it hurts with cold water.', 'New appointment on the 14th at 9:15.'),
  n('mortgage', 'Page', 'Buying a house', 'The bank lends up to 80% of the price at 3.1% for the first ten years.', 'They want the last three payslips.'),
  n('demo', 'Meeting', 'Team sync', 'Decided to drop the mobile app until spring.', 'The demo runs on staging, not on production.'),
  n('podcast', 'Page', 'Episode ideas', 'Interview the woman who repairs clocks in Trieste.', 'Record outdoors only if there is no wind.'),
  n('kids', 'Page', 'After-school plan', 'On Wednesdays Grandma picks up the kids at 16:30.', 'Swimming starts again in January.'),
  n('recipe', 'Page', 'Sunday lunch', 'Lentil soup: soak nothing, start from cold water, salt at the end.', 'Serves six, takes forty minutes.'),
  n('visa', 'Page', 'Working in Canada', 'The work permit takes about nine weeks. The passport must be valid for a year.', 'Fingerprints are taken in Rome.'),
  n('noise', 'Daily Note', '2026-11-25', 'The neighbours had music on until two. Talked to them, they said sorry.', 'If it happens again I write to the building manager.'),
  n('strategy', 'Meeting', 'Board notes', 'We stop selling to schools and focus on small clinics.', 'The clinics pay on time and stay for years.'),
  n('backup', 'Page', 'Photos', 'All pictures are copied every night to the disk in the cupboard, and once a month to the one at my parents\' place.'),
  n('feedback', 'Meeting', 'Review with Elena', 'She says my presentations are clear but too long, and that I interrupt people.'),
  n('cat', 'Page', 'Miso', 'Miso weighs 4.8 kg. The vet, Dr Halloran, wants a blood test in three months.', 'Half a tablet every evening with food.'),

  n('ritiro', 'Meeting', 'Riunione di gruppo', '# Ritiro di primavera', 'Il ritiro del team è dal 9 all\'11 aprile in un agriturismo vicino a Siena.', 'Portare scarpe comode, si cammina.', '# Varie', 'Marta prenota il pulmino.'),
  n('trasloco', 'Project', 'Trasloco', 'I traslocatori arrivano sabato alle 7:30. Il furgone costa 280 euro.', 'Il divano non passa dalla porta: va smontato.'),
  n('caldaia', 'Page', 'Casa', 'La caldaia perde acqua. Il tecnico viene giovedì mattina.', 'La garanzia è scaduta a marzo.'),
  n('dieta', 'Page', 'Visita dal dottor Neri', 'Colesterolo alto: meno formaggio e salumi, camminare mezz\'ora al giorno.', 'Controllo del sangue tra sei mesi.'),
  n('sciopero', 'Daily Note', '2026-11-27', 'Treni fermi per tutto il giorno, sono tornato a casa in autobus.', 'Domani lavoro da casa.'),
  n('preventivo', 'Meeting', 'Chiamata con Ferro Studio', 'Il preventivo per il sito è di 7.200 euro, IVA esclusa.', 'Chiedono metà subito e metà alla consegna.'),
  n('fornitore', 'Page', 'Magazzino', 'Le scatole arrivano sempre in ritardo: cambiamo fornitore da febbraio.', 'Il nuovo è di Modena e consegna in due giorni.'),
  n('esame', 'Page', 'Università', 'L\'esame di statistica è il 22 gennaio, aula 4. Si può portare un foglio di formule.'),
  n('regalo', 'Page', 'Compleanno di papà', 'Vuole un paio di guanti da giardino e un libro sui funghi.', 'Si festeggia domenica a pranzo da Giulia.'),
  n('ansia', 'Daily Note', '2026-10-21', 'Giornata pesante, il cuore che batteva forte prima della presentazione.', 'Respirare lentamente per cinque minuti ha aiutato.'),
  n('ferie', 'Meeting', 'Piano di agosto', 'Dario è via dal 3 al 21 agosto. Le urgenze le segue Lucia.'),
  n('multa', 'Page', 'Comune', 'Multa di 87 euro per la zona a traffico limitato, da pagare entro cinque giorni con lo sconto.'),
  n('nonna', 'Page', 'Ricette di famiglia', 'La torta di mele della nonna: tre uova, niente burro, quaranta minuti a 180 gradi.'),
  n('lancio', 'Project', 'Orion', 'L\'uscita passa dal 12 al 19 gennaio: i pagamenti non sono pronti.', 'Noor sistema la cassa entro mercoledì.'),
  n('intervista', 'Page', 'Utenti', 'Cinque persone su otto non hanno trovato il pulsante per esportare.', 'Due cercavano nel menu File.'),
  n('assicurazione', 'Page', 'Polizza', 'La polizza della casa copre i danni dell\'acqua ma non il furto delle bici.', 'Si rinnova a maggio.'),
  n('pediatra', 'Daily Note', '2026-12-09', 'La piccola ha 38 e mezzo di febbre da ieri sera. La dottoressa dice di aspettare tre giorni.'),
  n('vino', 'Page', 'Cena di sabato', 'Bianco secco con il pesce. Paola non beve alcolici, prendere anche acqua tonica.'),
  n('coro', 'Page', 'Prove', 'Si canta il martedì sera in parrocchia. Il concerto è il 20 dicembre.'),
  n('contratto', 'Meeting', 'Nuovo contratto', 'Il periodo di prova dura tre mesi. Si lavora da casa due giorni a settimana.'),
  n('computer', 'Page', 'Ufficio', 'Lo schermo del portatile di Andrea è rotto, quello nuovo arriva lunedì.'),
  n('zaino', 'Page', 'Dolomiti', 'Due notti in rifugio, sacco lenzuolo obbligatorio. Partenza alle sei dal casello.'),
  n('banca', 'Page', 'Conto', 'Il canone sale a 8 euro al mese da gennaio. Passare a un conto online.'),
  n('inglese', 'Page', 'Corso', 'La lezione di inglese si sposta al giovedì. Ripassare i verbi irregolari.'),
  n('cane', 'Page', 'Bruno', 'Bruno ha paura dei botti: a Capodanno restiamo in casa con lui.'),
  n('orto', 'Page', 'Balcone', 'Il basilico va dentro quando scende sotto i dieci gradi. Annaffiare la mattina.'),
  n('tasse', 'Page', 'Commercialista', 'Consegnare le ricevute entro il 15 febbraio. Le spese mediche si scaricano.'),
  n('riunioni', 'Meeting', 'Retrospettiva', 'Troppe riunioni: da lunedì niente incontri il mercoledì.', 'Gli aggiornamenti si scrivono.'),
  n('museo', 'Daily Note', '2026-11-08', 'Mostra di fotografie in bianco e nero al vecchio mercato, bellissima. Chiude a fine mese.'),
  n('prestito', 'Page', 'Soldi', 'Ho dato 300 euro a Enrico, me li ridà a marzo.'),
];

const q = (kind: Kind, text: string, keys: string, ask?: string): EvalQuery => ({ kind, q: text, keys: keys.split(' '), ...(ask ? { ask } : {}) });

export const QUERIES: EvalQuery[] = [
  // A name, a code or a figure.
  q('exact', 'Halloran', 'cat'),
  q('exact', 'Mill Lane', 'car'),
  q('exact', 'terminal 2', 'flight'),
  q('exact', 'Enrico', 'prestito'),
  q('exact', 'Asolo', 'wedding'),
  q('exact', 'CMYK', 'print'),
  q('exact', '41k', 'salary'),
  q('exact', 'IVA', 'preventivo'),
  q('exact', 'Squat 60', 'gym'),
  q('exact', 'aula 4', 'esame'),
  // The note's own words.
  q('words', 'offsite budget', 'offsite'),
  q('words', 'Who books the venue in Lucca?', 'offsite', 'Maya'),
  q('words', 'brake pads', 'car'),
  q('words', 'How much is the brochure?', 'print', '1,870|2,050'),
  q('words', 'lentil soup', 'recipe'),
  q('words', 'work permit Canada', 'visa'),
  q('words', 'When is the statistics exam?', 'esame', '22'),
  q('words', 'preventivo del sito', 'preventivo'),
  q('words', 'Quando arrivano i traslocatori?', 'trasloco', 'sabato|7[:.]30'),
  q('words', 'torta di mele', 'nonna'),
  q('words', 'esame di statistica', 'esame'),
  q('words', 'Quanto costa la multa?', 'multa', '87'),
  // Other words, same language.
  q('synonym', 'How much can we spend on the team retreat?', 'offsite', '5,400'),
  q('synonym', 'vehicle repair cost', 'car'),
  q('synonym', 'What will fixing the vehicle cost?', 'car', '240'),
  q('synonym', 'insomnia', 'sleep'),
  q('synonym', 'Who asked for a higher salary?', 'salary', 'Priya'),
  q('synonym', 'When do I have to pay for the apartment?', 'landlord', '5'),
  q('synonym', 'reasons clients quit', 'churn'),
  q('synonym', 'What is the main reason clients quit?', 'churn', 'setup|long'),
  q('synonym', 'redundancies', 'layoff'),
  q('synonym', 'candidate we want to recruit', 'hiring'),
  q('synonym', 'What nuts is the child allergic to?', 'allergy', 'peanut|cashew'),
  q('synonym', 'What time does the plane arrive?', 'flight', '21[:.]40|9[:.]40'),
  q('synonym', 'strength training', 'gym'),
  q('synonym', 'vegetables to plant', 'garden'),
  q('synonym', 'fiction I borrowed', 'book'),
  q('synonym', 'How long was the website unavailable?', 'outage', '47'),
  q('synonym', 'toothache', 'dentist'),
  q('synonym', 'home loan interest', 'mortgage'),
  q('synonym', 'What interest does the home loan have?', 'mortgage', '3[.,]1'),
  q('synonym', 'smartphone version postponed', 'demo'),
  q('synonym', 'Who collects the children from school?', 'kids', '[Gg]rand'),
  q('synonym', 'loud party next door', 'noise'),
  q('synonym', 'Which market are we targeting now?', 'strategy', 'clinic'),
  q('synonym', 'safe copies of my images', 'backup'),
  q('synonym', 'What does my manager criticise about my talks?', 'feedback', 'long|interrupt'),
  q('synonym', 'medicine for the pet', 'cat'),
  q('synonym', 'date delle vacanze di Dario', 'ferie'),
  q('synonym', 'Quando andiamo via con i colleghi?', 'ritiro', '9|aprile'),
  q('synonym', 'riscaldamento guasto', 'caldaia'),
  q('synonym', 'Quando passa l\'idraulico per il riscaldamento?', 'caldaia', 'gioved'),
  q('synonym', 'alimentazione più sana', 'dieta'),
  q('synonym', 'problemi con i mezzi pubblici', 'sciopero'),
  q('synonym', 'offerta della web agency', 'preventivo'),
  q('synonym', 'Quanto chiede l\'agenzia per rifare le pagine web?', 'preventivo', '7[.,]?200'),
  q('synonym', 'consegne lente degli imballaggi', 'fornitore'),
  q('synonym', 'Cosa compriamo a mio padre?', 'regalo', 'guanti|libro|funghi'),
  q('synonym', 'nervosismo prima di parlare in pubblico', 'ansia'),
  q('synonym', 'Di quanto slitta il rilascio di Orion?', 'lancio', '19|settimana|sette'),
  q('synonym', 'usabilità: funzione che nessuno vede', 'intervista'),
  q('synonym', 'Se mi rubano la bicicletta sono coperto?', 'assicurazione', '[Nn]o|non'),
  q('synonym', 'bambina malata', 'pediatra'),
  q('synonym', 'ospite astemia', 'vino'),
  q('synonym', 'smart working', 'contratto'),
  q('synonym', 'Quanti giorni di telelavoro ho?', 'contratto', 'due|2'),
  q('synonym', 'monitor danneggiato', 'computer'),
  q('synonym', 'escursione in montagna', 'zaino'),
  q('synonym', 'aumento delle spese bancarie', 'banca'),
  q('synonym', 'fuochi d\'artificio', 'cane'),
  q('synonym', 'dichiarazione dei redditi', 'tasse'),
  q('synonym', 'giorno senza meeting', 'riunioni'),
  q('synonym', 'Chi mi deve dei soldi?', 'prestito', 'Enrico'),
  // The question in one language, the note in the other.
  q('cross', 'Quanto possiamo spendere per il ritiro aziendale?', 'offsite', '5[.,]400'),
  q('cross', 'riparazione dell\'auto', 'car'),
  q('cross', 'Chi ha chiesto un aumento di stipendio?', 'salary', 'Priya'),
  q('cross', 'allergia alle noccioline', 'allergy'),
  q('cross', 'Perché il sito non funzionava?', 'outage', 'certificat'),
  q('cross', 'matrimonio di Sara', 'wedding'),
  q('cross', 'mutuo per la casa', 'mortgage'),
  q('cross', 'chi prende i bambini a scuola', 'kids'),
  q('cross', 'permesso di lavoro', 'visa'),
  q('cross', 'mal di denti', 'dentist'),
  q('cross', 'Quanto pesa il gatto?', 'cat', '4[.,]8'),
  q('cross', 'vicini rumorosi', 'noise'),
  q('cross', 'team retreat in Tuscany', 'ritiro offsite'),
  q('cross', 'When do the movers come?', 'trasloco', '7[:.]30|Saturday'),
  q('cross', 'broken boiler', 'caldaia'),
  q('cross', 'high cholesterol', 'dieta'),
  q('cross', 'train strike', 'sciopero'),
  q('cross', 'How much is the parking or traffic fine?', 'multa', '87'),
  q('cross', 'apple cake', 'nonna'),
  q('cross', 'When does Orion come out?', 'lancio', '19'),
  q('cross', 'home insurance', 'assicurazione'),
  q('cross', 'the child has a fever', 'pediatra'),
  q('cross', 'choir rehearsal', 'coro'),
  q('cross', 'mountain hut', 'zaino'),
  q('cross', 'photography exhibition', 'museo'),
];

/** A second note on the subject of one above, in other words or the other language: what Related should list under it. */
export const TWINS: (EvalNote & { of: string })[] = [
  { of: 'caldaia', ...n('t-caldaia', 'Page', 'Heating', 'No hot water since Monday. Asked two plumbers for a price.', 'The radiator in the hall stays cold.') },
  { of: 'offsite', ...n('t-offsite', 'Page', 'Away days with the team', 'Two nights in the countryside, one long walk, one workshop each morning.', 'Ask who needs a single room.') },
  { of: 'sleep', ...n('t-sleep', 'Page', 'Dormire meglio', 'Niente schermi dopo le dieci, camera più fresca.', 'Se mi sveglio di notte, alzarmi e leggere.') },
  { of: 'salary', ...n('t-salary', 'Page', 'Stipendi 2027', 'Budget per gli aumenti: 4% in media.', 'Decidere chi viene promosso entro marzo.') },
  { of: 'outage', ...n('t-outage', 'Page', 'Monitoraggio del sito', 'Un controllo ogni minuto e una telefonata a chi è di turno quando i pagamenti si bloccano.') },
  { of: 'dentist', ...n('t-dentist', 'Page', 'Mal di denti', 'La gengiva è gonfia, sciacqui con acqua e sale.', 'Chiedere una radiografia.') },
  { of: 'mortgage', ...n('t-mortgage', 'Page', 'Prima casa', 'Confrontare il tasso fisso e quello variabile. Servono 60.000 euro di anticipo.') },
  { of: 'dieta', ...n('t-dieta', 'Page', 'Eating better', 'Oats in the morning, fish twice a week, less salt.', 'Weigh myself on Sundays only.') },
  { of: 'zaino', ...n('t-zaino', 'Page', 'Hiking list', 'Boots, rain jacket, map, two litres of water.', 'Check the weather the evening before.') },
  { of: 'cane', ...n('t-cane', 'Page', 'Dog trainer', 'Reward him when he stays calm near loud sounds.', 'Ten minutes a day are enough.') },
  { of: 'churn', ...n('t-churn', 'Page', 'Primo accesso', 'La configurazione iniziale richiede venti minuti: portarla a cinque.', 'Molti clienti si fermano al terzo passo.') },
  { of: 'riunioni', ...n('t-riunioni', 'Page', 'Calendar rules', 'No calls before ten, thirty minutes at most, always with an agenda.') },
  { of: 'orto', ...n('t-orto', 'Page', 'Herbs on the windowsill', 'Mint and parsley survive the winter inside. Water them little.') },
  { of: 'tasse', ...n('t-tasse', 'Page', 'Tax papers', 'Gather the invoices and the doctor\'s bills for the accountant.') },
];

/** Subjects these notes never mention. */
export const ABSENT: string[] = [
  'quantum physics', 'football results', 'carbonara', 'guitar chords', 'electric scooter', 'tattoo', 'chess opening', 'volcano', 'crypto prices', 'yoga retreat in India',
  'how to knit a scarf', 'space telescope', 'sourdough starter', 'tax in Japan', 'horse riding', 'campionato di calcio', 'chitarra elettrica', 'ricetta del pesto', 'tatuaggio', 'monopattino',
  'scacchi', 'vulcano attivo', 'corso di ceramica', 'barca a vela', 'telescopio', 'piscina gonfiabile', 'What is the capital of Peru?', 'Chi ha vinto le elezioni?', 'When is the next eclipse?', 'Come si cambia una gomma?',
];

/** Questions these notes come close to and do not answer. */
export const SILENT: string[] = [
  'What is the venue of the team retreat called?', 'Who pays for the brochure?', 'Which insurance covers the car?', 'Why did Sara and Milo choose Asolo?',
  'What does the Lisbon hotel cost?', 'When was the Leeds office opened?', 'How old is Leo?', 'Who wrote The Long Harbour?', 'What is Dr Halloran\'s phone number?',
  'What is the name of the new school market lead?', 'Which bank gives the home loan?', 'How many people watched the demo?',
  'Come si chiama l\'agriturismo del ritiro?', 'Dove ci trasferiamo?', 'Quanto costa il tecnico della caldaia?', 'Chi canta da solista al concerto?', 'Perché Dario va in ferie ad agosto?',
  'Qual è il telefono di Marta?', 'Quanti anni compie papà?', 'Chi ha rotto lo schermo di Andrea?', 'Come si chiama il nuovo fornitore di scatole?', 'Quanto guadagna Lucia?', 'Che voto ho preso in statistica?', 'Quanto è costato il biglietto della mostra?',
];

// ── Filler: the rest of a real set of notes. Its subjects stay clear of the questions above. ──
const pick = <T,>(list: readonly T[], seed: number): T => list[Math.abs(seed) % list.length];
/** A small seeded generator, so every run measures the same notes. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
}
const PEOPLE = ['Karim', 'Bianca', 'Oskar', 'Lena', 'Tariq', 'Wanda', 'Giorgio', 'Fatima', 'Ruben', 'Chloe', 'Stefano', 'Agata', 'Henrik', 'Ximena', 'Paolo', 'Nadia', 'Viktor', 'Rosa', 'Emil', 'Teresa'];
const PLACES = ['Aldgate', 'Parma', 'Genova', 'Bristol', 'Udine', 'Ghent', 'Bari', 'Malmö', 'Cork', 'Trento', 'Porto', 'Graz'];
const PROJECTS = ['Atlas', 'Beacon', 'Cobalt', 'Delta', 'Ember', 'Fjord', 'Granite', 'Helix', 'Indigo', 'Juniper', 'Kestrel', 'Lumen', 'Mosaic', 'Nimbus', 'Opal', 'Prism'];
const EN: ((r: () => number, s: Slots) => string)[] = [
  (_, s) => `${s.who} shares the ${s.project} roadmap with the partners on the ${s.n}th.`,
  (_, s) => `The ${s.project} dashboard loads in ${s.n} seconds; the chart on top is the slow part.`,
  (_, s) => `Ask ${s.who} for the logo in vector format before the ${s.project} page goes to translation.`,
  (_, s) => `Sketched three layouts for the ${s.project} settings screen. The second one keeps the filters on the left.`,
  (_, s) => `${s.who} moved the ${s.project} files to the shared folder and renamed them by date.`,
  (_, s) => `Read ${s.n} pages about the history of canals in ${s.place}. The locks were built by hand.`,
  (_, s) => `The printer on the second floor in ${s.place} is out of toner again; ${s.who} has the spare key.`,
  (_, s) => `Agreed with ${s.who} to test ${s.project} with ${s.n} volunteers and write down every question they ask.`,
  (_, s) => `The unit tests for ${s.project} take ${s.n} minutes; split them in two jobs.`,
  (_, s) => `${s.who} prefers the grey background for the ${s.project} slides, with one idea on each.`,
  (_, s) => `Bought ${s.n} metres of oak board for the shelves; sand them before the oil.`,
  (_, s) => `The river path in ${s.place} was foggy and quiet, saw a heron near the lock.`,
  (_, s) => `Order ${s.n} more folders and a box of black pens for the ${s.place} office.`,
  (_, s) => `${s.project}: the search field ignores accents, ${s.who} opens a ticket.`,
  (_, s) => `Watched a talk on how maps lie. ${s.who} says the projection changes everything.`,
  (_, s) => `The ${s.project} glossary now has ${s.n} terms; ${s.who} checks the definitions.`,
  (_, s) => `Wrote to ${s.who} about the violin strings: the A is too bright.`,
  (_, s) => `The ${s.project} survey closes with ${s.n} answers, most from ${s.place}.`,
  // Close to what the questions are about, and not an answer to any.
  (_, s) => `Lunch with ${s.who} in ${s.place} was €${s.n}, we split it.`,
  (_, s) => `${s.who} goes to ${s.place} for work in week ${s.n} and takes the early bus.`,
  (_, s) => `${s.who} painted the kitchen in ${s.place} yellow; it took ${s.n} hours.`,
  (_, s) => `${s.who} starts evening school in ${s.place}, ${s.n} lessons in all.`,
  (_, s) => `${s.who} had a cold for ${s.n} days and is back at work.`,
  (_, s) => `The ${s.project} licence costs €${s.n} a seat; ${s.who} asks for a discount.`,
  (_, s) => `New chairs for the ${s.place} office: ${s.n}, delivered in two rounds.`,
  (_, s) => `${s.who} ran ${s.n} km along the sea and wants a new pair of shoes.`,
  (_, s) => `${s.who} joins the ${s.project} team from ${s.place}; lunch together on the first day.`,
  (_, s) => `${s.project} sign-ups grew by ${s.n} after the talk in ${s.place}.`,
];
const IT: typeof EN = [
  (_, s) => `${s.who} presenta la tabella di marcia di ${s.project} ai partner il ${s.n}.`,
  (_, s) => `La pagina di ${s.project} si apre in ${s.n} secondi, il grafico in alto è la parte lenta.`,
  (_, s) => `Chiedere a ${s.who} il logo vettoriale prima di tradurre la pagina di ${s.project}.`,
  (_, s) => `Tre bozze per la schermata delle impostazioni di ${s.project}. La seconda tiene i filtri a sinistra.`,
  (_, s) => `${s.who} ha spostato i file di ${s.project} nella cartella condivisa e li ha rinominati per data.`,
  (_, s) => `Lette ${s.n} pagine sulla storia dei canali di ${s.place}. Le chiuse furono costruite a mano.`,
  (_, s) => `La stampante al secondo piano di ${s.place} ha finito il toner; la chiave di scorta ce l'ha ${s.who}.`,
  (_, s) => `D'accordo con ${s.who}: proviamo ${s.project} con ${s.n} volontari e scriviamo ogni domanda che fanno.`,
  (_, s) => `I test di ${s.project} durano ${s.n} minuti, dividerli in due.`,
  (_, s) => `${s.who} preferisce lo sfondo grigio per le slide di ${s.project}, una sola idea per pagina.`,
  (_, s) => `Presi ${s.n} metri di rovere per le mensole; carteggiare prima di dare l'olio.`,
  (_, s) => `Il sentiero lungo il fiume a ${s.place} era nella nebbia, visto un airone vicino alla chiusa.`,
  (_, s) => `Ordinare altre ${s.n} cartelline e una scatola di penne nere per la sede di ${s.place}.`,
  (_, s) => `${s.project}: il campo di ricerca ignora gli accenti, ${s.who} apre una segnalazione.`,
  (_, s) => `Vista una conferenza su come mentono le mappe. ${s.who} dice che la proiezione cambia tutto.`,
  (_, s) => `Il glossario di ${s.project} ha ${s.n} voci; ${s.who} controlla le definizioni.`,
  (_, s) => `Scritto a ${s.who} per le corde del violino: il la è troppo squillante.`,
  (_, s) => `Il questionario di ${s.project} chiude con ${s.n} risposte, quasi tutte da ${s.place}.`,
  (_, s) => `Pranzo con ${s.who} a ${s.place}: ${s.n} euro, diviso a metà.`,
  (_, s) => `${s.who} va a ${s.place} per lavoro nella settimana ${s.n}, prende la corriera presto.`,
  (_, s) => `${s.who} ha dipinto di giallo la cucina di ${s.place}, ${s.n} ore di lavoro.`,
  (_, s) => `${s.who} comincia la scuola serale a ${s.place}, ${s.n} lezioni in tutto.`,
  (_, s) => `${s.who} ha avuto il raffreddore per ${s.n} giorni, ora è di nuovo al lavoro.`,
  (_, s) => `La licenza di ${s.project} costa ${s.n} euro a persona, ${s.who} chiede uno sconto.`,
  (_, s) => `Sedie nuove per la sede di ${s.place}: ${s.n}, arrivano in due volte.`,
  (_, s) => `${s.who} ha corso ${s.n} km lungo il mare e vuole scarpe nuove.`,
  (_, s) => `${s.who} entra nel gruppo di ${s.project} da ${s.place}, il primo giorno si pranza insieme.`,
  (_, s) => `Le iscrizioni a ${s.project} sono salite di ${s.n} dopo la conferenza a ${s.place}.`,
];
interface Slots { who: string; place: string; project: string; n: number }
const HEADINGS = { en: ['Notes', 'Next', 'Decisions', 'Open questions', 'Ideas'], it: ['Appunti', 'Prossimi passi', 'Decisioni', 'Domande aperte', 'Idee'] };

/** `count` filler notes: 2 to 14 lines, half of them with headings, one in 40 a long meeting. */
export function filler(count: number, seed = 7): EvalNote[] {
  const r = random(seed);
  return Array.from({ length: count }, (_, i) => {
    const it = r() < 0.5;
    const bank = it ? IT : EN;
    const slots = (): Slots => ({ who: pick(PEOPLE, r() * 1e6 | 0), place: pick(PLACES, r() * 1e6 | 0), project: pick(PROJECTS, r() * 1e6 | 0), n: 2 + (r() * 58 | 0) });
    const long = i % 40 === 39;
    const count = long ? 120 + (r() * 120 | 0) : 2 + (r() * 12 | 0);
    const headed = r() < 0.5;
    const lines = Array.from({ length: count }, (_, k) => {
      const line = pick(bank, r() * 1e6 | 0)(r, slots());
      return headed && k % 4 === 0 ? [`# ${pick(it ? HEADINGS.it : HEADINGS.en, r() * 1e6 | 0)}`, line] : [line];
    }).flat();
    const s = slots();
    const title = long ? `${s.project} weekly` : pick([`${s.project} ${it ? 'appunti' : 'notes'} ${i}`, `${s.who} ${i}`, `${s.place} ${i}`, `2026-0${1 + i % 9}-${10 + i % 19}`], r() * 1e6 | 0);
    return { key: `f${i}`, type: long ? 'Meeting' : pick(['Page', 'Page', 'Daily Note', 'Project'], r() * 1e6 | 0), title, lines };
  });
}
