// A fictional set of notes shaped like a used one, for measuring Related (vault.eval.test.ts): several
// meetings about the same project, dates and people in properties, to-dos, daily notes from a template, long pages and
// near-empty ones. notes.ts has one short note to a subject, which hides what goes wrong with these.
//
// Lines: `# ` a heading, `- ` a list item, `[ ] ` and `[x] ` a to-do (`@2026-12-20` its date), `REC ` a recording's
// summary and `T ` its turns; the rest are paragraphs.

/** `about`: every subject a note's text names, a day's plan for tomorrow included. Two notes sharing one are related; none:
 *  nothing is related to it. */
export interface VaultNote {
  key: string;
  type: 'Page' | 'Meeting' | 'Project' | 'Person' | 'Daily';
  title: string;
  about: string[];
  props?: { Date?: string; People?: string[]; Status?: string; Due?: string; Owner?: string; Role?: string; Email?: string; Birthday?: string; Project?: string };
  lines: string[];
}

/** The day it is for these notes: a Friday. */
export const VAULT_TODAY = '2026-12-18';

const meeting = (key: string, title: string, about: string, Date: string, People: string[], agenda: string[], notes: string[], decisions: string[], next: string[], it = true): VaultNote => ({
  key, type: 'Meeting', title, about: about.split(' '), props: { Date, People },
  lines: [
    it ? '# Ordine del giorno' : '# Agenda', ...agenda.map((l) => `- ${l}`),
    it ? '# Appunti' : '# Notes', ...notes,
    it ? '# Decisioni' : '# Decisions', ...decisions.map((l) => `- ${l}`),
    it ? '# Prossimi passi' : '# Next steps', ...next,
  ],
});

const daily = (day: string, about: string, focus: string[], notes: string[], win: string, tomorrow: string): VaultNote => ({
  key: day, type: 'Daily', title: day, about: about ? about.split(' ') : [],
  lines: ['# Focus', 'The three things that make today a win.', ...focus, '# Notes', 'Anything goes — links, captures, half-thoughts.', ...notes,
    '# End of day', 'Two lines before you close the laptop.', `Win: ${win}`, `Tomorrow: ${tomorrow}`],
});

const page = (key: string, title: string, about: string, ...lines: string[]): VaultNote => ({ key, type: 'Page', title, about: about ? about.split(' ') : [], lines });
/** The two whose one-to-ones are here are the subject of those. */
const person = (key: string, title: string, props: VaultNote['props'], ...lines: string[]): VaultNote => ({ key, type: 'Person', title, about: ['p-marta', 'p-dario'].includes(key) ? [key.slice(2)] : [], props, lines });

export const VAULT: VaultNote[] = [
  // ── Orion: a payments release, in Italian. ──
  { key: 'orion', type: 'Project', title: 'Orion', about: ['orion'], props: { Status: 'In corso', Due: '2027-01-26', Owner: 'Marta Gallo' }, lines: [
    'Il nuovo flusso di pagamento per i negozi: carta salvata, rate e rimborso dal telefono.', '# Perché', 'Oggi un cliente su quattro abbandona la cassa al secondo passo.', '# Ambito', '- Carta salvata', '- Pagamento in tre rate', '- Rimborso parziale'] },
  meeting('orion-1105', 'Orion settimanale', 'orion', '2026-11-05', ['Marta Gallo', 'Noor Haddad'], ['Stato della cassa', 'Data di uscita'],
    ['La schermata della carta salvata è pronta, manca il caso della carta scaduta.', 'Noor dice che le rate dipendono dal contratto con la banca.'], ['Uscita fissata al 12 gennaio.'], ['[x] Noor chiede alla banca i tempi del contratto', '[x] Marta prepara i testi della cassa']),
  meeting('orion-1119', 'Orion settimanale', 'orion', '2026-11-19', ['Marta Gallo', 'Noor Haddad', 'Dario Conti'], ['Contratto con la banca', 'Prove con i negozi'],
    ['La banca firma solo a metà dicembre: le rate non possono partire prima.', 'Dario ha trovato sei negozi disposti a provare la nuova cassa.'], ['Uscita spostata dal 12 al 19 gennaio.', 'Il rimborso parziale resta nella prima versione.'], ['[x] Dario manda il calendario delle prove ai sei negozi']),
  meeting('orion-1203', 'Orion settimanale', 'orion', '2026-12-03', ['Marta Gallo', 'Noor Haddad', 'Dario Conti'], ['Esito delle prove'],
    ['Due negozi su sei non vedono il pulsante del rimborso.', 'I pagamenti con carta estera falliscono una volta su venti.'], ['Il pulsante del rimborso va in alto, accanto al totale.'], ['[x] Noor corregge gli errori con le carte estere', '[ ] Marta riscrive la guida per i negozianti @2026-12-21']),
  meeting('orion-1210', 'Orion settimanale', 'orion', '2026-12-10', ['Marta Gallo', 'Noor Haddad'], ['Data di uscita', 'Assistenza'],
    ['Il contratto con la banca è firmato, ma il collaudo dura due settimane.'], ['Uscita spostata al 26 gennaio.', 'Nessun rilascio tra il 23 dicembre e il 6 gennaio.'], ['[ ] Noor prenota il collaudo con la banca @2026-12-22']),
  meeting('orion-1217', 'Orion settimanale', 'orion', '2026-12-17', ['Marta Gallo', 'Noor Haddad', 'Dario Conti'], ['Collaudo', 'Assistenza ai negozi'],
    ['Il collaudo parte il 7 gennaio. Le carte estere ora passano tutte.', 'Dario teme troppe chiamate nella prima settimana.'], ['Due persone in più al telefono dal 26 al 30 gennaio.', 'Si parte con venti negozi, gli altri a febbraio.'], ['[ ] Dario sceglie i venti negozi @2026-12-23', '[ ] Io preparo la pagina di stato @2027-01-08']),
  page('orion-guida', 'Guida per i negozianti', 'orion', 'Bozza della guida alla nuova cassa.', '# Rimborso', 'Il rimborso si fa dal dettaglio dell\'ordine: si sceglie l\'importo e si conferma con il codice del negozio.', '# Rate', 'Il cliente paga in tre rate senza interessi, il negozio riceve subito tutto l\'importo.'),
  page('orion-rischi', 'Rischi del lancio', 'orion', 'Cosa può andare storto con la nuova cassa.', '- La banca non chiude il collaudo in tempo', '- Troppe chiamate dai negozi nei primi giorni', '- Le carte estere tornano a fallire con molti pagamenti insieme'),

  // ── A portal for clinics, in English. ──
  { key: 'portal', type: 'Project', title: 'Clinic portal', about: ['portal'], props: { Status: 'In progress', Due: '2027-03-15', Owner: 'Priya Nair' }, lines: [
    'Patients book visits and read their results online, without calling the front desk.', '# Goal', 'Cut calls to the clinics by a third in six months.', '# First clinics', '- Riverside', '- Oakfield', '- St Anne'] },
  meeting('portal-1112', 'Clinic portal kickoff', 'portal', '2026-11-12', ['Priya Nair', 'Tobias Lund'], ['Who we build for', 'Sign-in'],
    ['Front desks answer about ninety calls a day, most to move a booking.', 'Many patients are over seventy and forget passwords.'], ['Patients sign in with a link sent by email, no passwords.', 'Riverside goes first.'], ['[x] Tobias draws the booking screen'], false),
  meeting('portal-1126', 'Clinic portal review', 'portal', '2026-11-26', ['Priya Nair', 'Tobias Lund', 'Noor Haddad'], ['Booking screen', 'Test results'],
    ['The booking screen works with one hand and with large text.', 'Doctors want to call the patient before a bad result shows online.'], ['A result shows online two days after the doctor has seen it.'], ['[x] Priya asks Riverside for ten test patients', '[ ] Tobias adds the reminder by text message @2026-12-22'], false),
  meeting('portal-1209', 'Clinic portal review', 'portal', '2026-12-09', ['Priya Nair', 'Tobias Lund'], ['Test with patients'],
    ['Eight of ten test patients moved a booking without help.', 'Two did not find the email with the link: it went to spam.'], ['The sign-in link also goes by text message.', 'Oakfield joins in February, St Anne in March.'], ['[ ] Priya signs the data agreement with Oakfield @2027-01-12'], false),
  page('portal-research', 'Front desk interviews', 'portal', 'Five front desks, half an hour each.', '- Most calls come between eight and ten in the morning', '- Patients call to move a booking, rarely to cancel', '- Nobody reads the leaflet with the opening hours', '# In their words', '“If they could move it themselves I would have my mornings back.”'),
  page('portal-privacy', 'Health data rules', 'portal', 'What we have to respect with patient data.', '- Results stay in the country', '- A clinic can delete a patient within thirty days', '- Every access is written in a log the clinic can read'),

  // ── Moving the office, in Italian. ──
  { key: 'ufficio', type: 'Project', title: 'Trasloco ufficio', about: ['ufficio'], props: { Status: 'In corso', Due: '2027-02-27', Owner: 'Elif Demir' }, lines: ['Da via Manin a corso Trieste, secondo piano. Disdetta mandata a ottobre.', '# Spazi', 'Quaranta postazioni, tre sale riunioni e una cucina.'] },
  meeting('ufficio-1118', 'Trasloco: sopralluogo', 'ufficio', '2026-11-18', ['Elif Demir'], ['Misure', 'Lavori'],
    ['Le prese della sala grande sono solo su un lato.', 'Il montacarichi porta 300 chili: il tavolo lungo va smontato.'], ['L\'elettricista aggiunge otto prese a pavimento.'], ['[x] Elif chiede tre preventivi per i traslocatori']),
  meeting('ufficio-1208', 'Trasloco: preventivi', 'ufficio', '2026-12-08', ['Elif Demir', 'Dario Conti'], ['Confronto dei preventivi'],
    ['Rossi Traslochi chiede 4.200 euro, imballaggi compresi.', 'Veloce chiede 3.600 euro ma gli scatoloni li mettiamo noi.'], ['Scelto Rossi Traslochi.', 'Si trasloca sabato 27 febbraio.'], ['[ ] Elif firma il contratto con Rossi @2026-12-19', '[ ] Avvisare la portineria di corso Trieste']),
  page('ufficio-pianta', 'Pianta di corso Trieste', 'ufficio', 'La sala grande guarda sul cortile, le due piccole sulla strada.', 'Le postazioni vicino alla cucina sono rumorose: metterci gli armadi.', 'Il wi-fi non arriva nell\'ultima stanza.'),

  // ── A new look for the brand, in English. ──
  { key: 'brand', type: 'Project', title: 'Rebrand', about: ['brand'], props: { Status: 'Planned', Due: '2027-04-30', Owner: 'Tobias Lund' }, lines: ['A calmer look: fewer colours, one typeface, real photos.', 'Budget: €18,000, photographer included.'] },
  meeting('brand-1124', 'Rebrand: first directions', 'brand', '2026-11-24', ['Tobias Lund', 'Marta Gallo'], ['Three directions'],
    ['The green one looks like a bank. The warm grey one feels like us.', 'Marta wants to keep the old symbol, only thinner.'], ['We go on with warm grey and the thinner symbol.'], ['[x] Tobias tries three typefaces'], false),
  meeting('brand-1215', 'Rebrand: typeface and photos', 'brand', '2026-12-15', ['Tobias Lund', 'Marta Gallo'], ['Typeface', 'Photographer'],
    ['The narrow typeface breaks on small screens.', 'Two photographers answered: Lindqvist asks €3,200 for two days, Okafor €2,700.'], ['Okafor takes the photos in the second week of February.'], ['[ ] Tobias books Okafor @2026-12-21', '[ ] Write the list of photos we need'], false),
  page('brand-voice', 'Tone of voice', 'brand', 'Short sentences. We say “you”, never “the user”.', 'No exclamation marks, no jokes about money.', 'When something breaks we say what happened and what to do.'),

  // ── One-to-ones. ──
  meeting('marta-1113', '1:1 Marta', 'marta newsletter', '2026-11-13', ['Marta Gallo'], ['Come va', 'Crescita'],
    ['Marta è stanca: segue due progetti e la sera risponde ancora ai messaggi.', 'Vorrebbe imparare a gestire le persone.'], ['Da dicembre Marta lascia la newsletter a Ines.'], ['[x] Trovare un corso per Marta']),
  meeting('marta-1211', '1:1 Marta', 'marta newsletter', '2026-12-11', ['Marta Gallo'], ['Corso', 'Carico di lavoro'],
    ['Il corso per responsabili inizia il 14 gennaio, sei lezioni.', 'Senza la newsletter va molto meglio.', 'Chiede di lavorare da Lecce per tutto luglio.'], ['Per luglio da Lecce va bene, ne riparliamo con le ferie.'], ['[ ] Chiedere il rimborso del corso per Marta @2026-12-19']),
  meeting('dario-1202', '1:1 Dario', 'dario', '2026-12-02', ['Dario Conti'], ['Come va'],
    ['Dario si trova bene con i negozi, meno con i rapporti scritti.', 'Vuole passare a quattro giorni da marzo.'], ['Prova di tre mesi con il venerdì libero, da marzo.'], ['[ ] Parlare con le risorse umane del part-time di Dario']),

  // ── Calls recorded and turned into text. ──
  { key: 'pricing-call', type: 'Meeting', title: 'Pricing call', about: ['pricing'], props: { Date: '2026-12-04', People: ['Priya Nair', 'Ines Duarte'] }, lines: [
    'REC Priya and Ines compared a flat price with a price per seat. Small shops prefer the flat one. They will test €29 a month with new customers from 11 January.',
    'T Priya: so the thing is the shops with two people they hate counting seats they told us in every single interview', 'T Ines: yes and the big ones do not care they just want one invoice',
    'T Priya: then flat for the small ones twenty nine a month and we look at the numbers after six weeks', 'T Ines: fine but not the ones we already have I do not want angry emails before Christmas', 'T Priya: agreed only new customers from the eleventh of January'] },
  page('pricing-page', 'How others price', 'pricing', 'Notes from reading about pricing.', 'A price per seat grows with the customer but punishes small teams that share an account.', 'A flat price is easy to explain and leaves money on the table with large customers.', 'Three plans are enough; the one in the middle sells most.',
    'People compare with what they pay today, not with what it costs to make.', 'A yearly plan with two months free keeps customers longer than a discount.', 'Do not change the price of people who are already paying without a long notice.', 'Free trials of fourteen days convert as well as those of thirty.'),

  // ── Home and the rest of life. ──
  page('casa-caldaia', 'Caldaia', 'caldaia', 'Perde acqua dal basso quando la pressione supera 1,8.', 'Il tecnico è Sandro, 0432 555 018. Uscita 60 euro, il pezzo ne costa 140.', 'Manutenzione ogni due anni, la prossima a ottobre 2028.'),
  page('casa-bolletta', 'Riscaldamento e bollette', 'caldaia', 'A novembre il gas è costato 118 euro, l\'anno scorso 96.', 'Abbassare la caldaia a 19 gradi di giorno e a 17 di notte.'),
  page('viaggio-pt', 'Portogallo a maggio', 'portogallo', 'Dal 9 al 17 maggio, io e Giulia.', '# Tappe', '- Porto, tre notti', '- Coimbra, una notte', '- Lisbona, quattro notti', '# Voli', 'Andata da Venezia alle 6:50, ritorno da Lisbona alle 19:15. Pagati 312 euro in due.'),
  page('viaggio-pt-mangiare', 'Dove mangiare a Porto e Lisbona', 'portogallo', 'La trattoria dietro il mercato, solo a pranzo.', 'Per i pasticcini andare presto, dopo le dieci c\'è fila.', 'A Lisbona cena in Alfama, prenotare due giorni prima.'),
  page('corsa', 'Mezza maratona', 'corsa', 'Il 28 marzo a Treviso. Obiettivo: sotto 1 ora e 55.', '# Piano', 'Tre uscite a settimana: martedì ripetute, giovedì lento, domenica lungo.', 'Il lungo cresce di un chilometro ogni settimana: 12 il 20 dicembre, 13 il 27, 14 il 3 gennaio.'),
  page('corsa-ginocchio', 'Ginocchio', 'corsa', 'Fa male dopo i lunghi in discesa. Il fisioterapista dice di rinforzare i quadricipiti.', 'Esercizi tre volte a settimana, dieci minuti prima di correre.'),
  page('libro-fiume', 'Il fiume lento', '', 'Romanzo di una traghettatrice che non ha mai visto il mare.', 'Bello il capitolo della piena, lento il finale. Me l\'ha prestato Ines.'),
  page('ricetta-zucca', 'Risotto alla zucca', 'ricette', 'Zucca al forno prima, mezz\'ora a 200 gradi, poi frullata metà.', 'Brodo leggero, burro solo alla fine. Per quattro: 320 grammi di riso.'),
  page('ricetta-ceci', 'Zuppa di ceci', 'ricette', 'Ceci in ammollo dalla sera, rosmarino, un cucchiaio di concentrato.', 'Frullarne un terzo per farla densa. Regge due giorni in frigo.'),
  page('regali', 'Regali di Natale', 'natale', '- Giulia: corso di ceramica', '- Mamma: sciarpa blu', '- Elif: il libro sui ponti', 'Tetto: 200 euro in tutto. Comprare entro il 20.'),
  page('garage', 'Auto', '', 'Gomme invernali montate il 14 novembre a 31.400 km.', 'Revisione entro il 30 aprile. Assicurazione: 486 euro a giugno.'),
  page('password-router', 'Router', '', 'Il modello è in salotto dietro la libreria. Riavviarlo se la luce lampeggia arancione.'),
  page('newsletter', 'Newsletter', 'newsletter', 'Esce il primo martedì del mese, la scrive Ines da dicembre.', 'A novembre l\'hanno aperta 1.840 persone su 4.100.', 'Il pezzo più letto: come scegliere una cassa.'),
  page('newsletter-gennaio', 'Newsletter di gennaio', 'newsletter', 'Tema: ripartire piano.', '- Una storia dal negozio di Udine', '- Tre consigli per l\'inventario', 'Ines la vuole pronta il 2 gennaio.'),
  page('hiring', 'Support hire', 'hiring', 'We need one more person on the phones from February.', '- Lena: warm, ten years in a hotel, asks 29k', '- Oskar: quick, first job, asks 24k', 'Second interviews on 8 January.'),
  page('hiring-questions', 'Interview questions for support', 'hiring', 'Ask about a time a customer was wrong and angry.', 'Give them a real email to answer in ten minutes.', 'Leave five minutes for their questions.'),
  // A long page: what is asked is far from its start.
  page('handbook', 'Team handbook', 'handbook', '# Working hours', 'We work eight hours between eight and seven. Core hours are ten to four, when everyone can be reached.', 'If you start late, write it in the team channel the evening before.', '# Holidays',
    'Everyone has twenty-six days a year. Ask at least three weeks ahead for more than five days in a row.', 'Days left at the end of the year can be used until the end of March.', '# Equipment', 'A new laptop every four years. If it breaks, Elif has two spare ones in the cupboard.',
    'You can spend up to €250 on a chair or a lamp for home, with a receipt.', '# Travel', 'Trains before planes when the trip takes under five hours. Book the second class.', 'Meals while travelling are paid back up to €45 a day. Send the receipts within ten days.', '# Being ill', 'Write to your lead before nine. From the fourth day a doctor\'s note is needed.',
    '# Learning', 'Each person has €600 a year for courses and books. Tell the others what you learned in a short talk.', '# Leaving', 'Notice is two months. We pay the days you did not use.'),

  // ── People: mostly properties. ──
  person('p-marta', 'Marta Gallo', { Role: 'Product manager', Email: 'marta@example.com', Birthday: '1991-02-08' }),
  person('p-noor', 'Noor Haddad', { Role: 'Backend developer', Email: 'noor@example.com', Birthday: '1994-06-30' }, 'Preferisce i messaggi scritti alle chiamate.'),
  person('p-dario', 'Dario Conti', { Role: 'Shop relations', Email: 'dario@example.com' }),
  person('p-priya', 'Priya Nair', { Role: 'Head of product', Email: 'priya@example.com' }, 'Knows everybody at Riverside.'),
  person('p-tobias', 'Tobias Lund', { Role: 'Designer', Email: 'tobias@example.com' }),
  person('p-elif', 'Elif Demir', { Role: 'Office manager', Email: 'elif@example.com', Birthday: '1988-12-29' }, 'Allergica alle noci.'),
  person('p-ines', 'Ines Duarte', { Role: 'Marketing', Email: 'ines@example.com' }),

  // ── Near-empty notes. ──
  page('e-untitled', '', ''), page('e-idee', 'Idee', ''), page('e-leggere', 'Da leggere', ''), page('e-test', 'Test', '', 'prova'), page('e-todo', 'Varie', '', '[ ] '),
  { key: 'e-meeting', type: 'Meeting', title: 'Riunione', about: [], props: { Date: '2026-12-16' }, lines: ['# Ordine del giorno', '# Appunti', '# Decisioni', '# Prossimi passi'] },

  // ── Days. ──
  daily('2026-11-30', '', ['[x] Pagare la mensa', '[x] Rispondere al commercialista'], ['Mattina lenta, poi due ore buone.', 'Il gatto dei vicini è di nuovo sul balcone.'], 'posta a zero', 'chiamare la banca'),
  daily('2026-12-01', 'newsletter dario', ['[x] Rivedere la newsletter con Ines', '[x] Spesa'], ['La newsletter è uscita con un link rotto, corretto dopo dieci minuti.'], 'newsletter fuori', 'preparare il 1:1 con Dario'),
  daily('2026-12-02', 'dario orion', ['[x] 1:1 con Dario', '[ ] Ordinare i toner'], ['Pranzo con Elif, parlato di ponti.'], 'bella chiacchierata con Dario', 'riunione di Orion'),
  daily('2026-12-03', 'orion pricing', ['[x] Riunione di Orion', '[x] Guardare le prove dei negozi'], ['Il pulsante del rimborso non lo vede nessuno: era chiaro già dal disegno.'], 'deciso dove va il rimborso', 'pricing call'),
  daily('2026-12-04', 'pricing corsa', ['[x] Pricing call with Priya', '[x] Correre 6 km'], ['Flat price for small shops makes sense.'], 'price decided', 'weekend'),
  daily('2026-12-07', 'ufficio', ['[x] Dentista alle 8:30', '[x] Mandare le fatture di novembre'], ['Il dentista ha trovato una carie, torno il 21 dicembre alle 9.'], 'fatture mandate', 'preventivi del trasloco'),
  daily('2026-12-08', 'ufficio portal', ['[x] Confrontare i preventivi con Elif'], ['Rossi sembra più serio. Elif è sollevata.'], 'scelti i traslocatori', 'portal review'),
  daily('2026-12-09', 'portal orion', ['[x] Clinic portal review', '[ ] Leggere il contratto del telefono'], ['Watching a seventy-eight-year-old move her booking alone made my day.'], 'test with patients went well', 'Orion'),
  daily('2026-12-10', 'orion marta corsa', ['[x] Riunione di Orion', '[x] Comprare le scarpe da corsa'], ['Altra settimana di ritardo, ma ora il contratto c\'è.'], 'contratto firmato', '1:1 con Marta'),
  daily('2026-12-11', 'marta', ['[x] 1:1 con Marta', '[x] Cena da mamma'], ['Marta sta meglio, si vede.'], 'Marta serena', 'riposo'),
  daily('2026-12-14', 'brand', ['[x] Rivedere il budget del 2027', '[ ] Chiamare l\'idraulico'], ['Budget 2027: meno eventi, più assistenza.'], 'budget chiuso', 'rebrand con Tobias'),
  daily('2026-12-15', 'brand corsa', ['[x] Rebrand with Tobias', '[x] Ripetute al parco'], ['Okafor sent lovely pictures of a bakery.'], 'photographer chosen', 'giornata senza riunioni'),
  daily('2026-12-16', 'hiring orion', ['[x] Leggere le candidature per l\'assistenza', '[ ] Prenotare il ristorante per il 23'], ['Lena e Oskar sono i due migliori.'], 'due candidati buoni', 'Orion'),
  daily('2026-12-17', 'orion caldaia natale', ['[x] Riunione di Orion', '[x] Comprare la sciarpa per mamma'], ['Venti negozi per cominciare mi fa dormire meglio.', 'Sentito Sandro per la caldaia: passa lunedì alle 11.'], 'piano di uscita chiaro', 'chiudere le cose aperte'),
  daily('2026-12-18', '', ['[ ] Firmare i rimborsi', '[ ] Scrivere gli auguri ai clienti'], ['Nevica.'], '', ''),
];
