// To-dos typed in a Daily note and the note each belongs to, set by hand before anything was measured. One set to choose
// the cut-offs on, one never looked at while choosing.

export interface FilingSet {
  /** Title, type, text. */
  places: [title: string, type: string, text: string][];
  /** Text, and its place counted from 1; 0 belongs to none. */
  todos: [text: string, place: number][];
}

export const TUNE: FilingSet = { places: [
  ['Website relaunch','Project','Ship the new marketing site before the spring campaign. Cut the homepage load time in half, move the blog off the old CMS.'],
  ['Kitchen renovation','Project','Budget is fixed; timeline is not. Before demolition: window, tiles for the backsplash.'],
  ['Q1 planning','Project','Goals and headcount for the first quarter.'],
  ['Newsletter redesign','Project','On hold since October. New template, fewer sections.'],
  ['Brochure','Project','With Harbor Print. Proofs, paper, print run.'],
  ['Reading list','Page','Books to read this winter, roughly in order.'],
  ['Garden plan','Page','Spring: seeds, fence by the shed, tomatoes in the south bed.'],
  ['Ideas for the offsite','Page','Two days away for the whole team, by train, one big room. Agenda, budget, facilitator.'],
  ['House','Page','Heating, gutters, smoke alarm.'],
  ['Hiring a designer','Project','Job post, portfolio review, interviews in January.'],
], todos: [
  ['Reply to Noor about the contract',0],['Book the dentist',0],['Outline the talk for March',0],['Call the bank about the card',0],['Order a new desk lamp',0],
  ['Sort the photos from the trip',0],['Fix the broken link in the footer',1],['Renew the library card',0],['Finish the pricing comparison',0],['Back up the old laptop',0],
  ['Test the checkout on a phone',1],['Draft the quarterly goals',3],['Look at the heating bill',9],['Take the bike to the shop',0],['Read chapter four',6],
  ['Prepare questions for the interview',10],['Measure the kitchen window again',2],['Collect customer logos for the front page',1],['Draft the launch announcement',1],
  ['Check the tiles in daylight',2],['Send Harbor the final PDF',5],['Prepare the budget table for the two days away',8],['Look for a facilitator',8],
  ['Return the borrowed drill',0],['Translate the homepage hero',1],['Choose the cover photo for print',5],['Email the landlord',0],['Book train tickets for the team',8],
  ['Compare worktop prices',2],['Sharpen the knives',0],['Migrate the last blog posts',1],['Find someone to move the sink',2],['Buy stamps',0],['Call the insurance',0],
  ['Cancel the unused trial',0],['Buy compost',7],['Shortlist five portfolios',10],['Rewrite the job ad',10],['Cut the template to three sections',4],['Clear the gutters before the rain',9],
] };
export const HELD: FilingSet = { places: [
  ['Trasloco','Project','Nuova casa in via Verdi da febbraio. Disdetta affitto, utenze, scatoloni, ditta di traslochi.'],
  ['Orion API v2','Project','New public API: pagination, rate limits, webhooks, migration guide for customers.'],
  ['Mobile app','Project','iOS first. Onboarding, push notifications, App Store review.'],
  ['Matrimonio di Giulia','Page','Settembre, in campagna. Regalo, vestito, hotel per due notti.'],
  ['Series A','Project','Deck, data room, investor calls, legal due diligence.'],
  ['Maratona di primavera','Page','Tabella di allenamento, scarpe, certificato medico, iscrizione.'],
  ['Customer interviews','Project','Ten calls with teams that churned. Script, recruiting, notes, themes.'],
  ['Security audit','Project','External pen test in January. Access review, secrets, incident plan.'],
  ['Corso di spagnolo','Page','Livello B1, martedì sera. Compiti, verbi irregolari.'],
  ['Tasse 2026','Page','Commercialista, fatture, spese mediche, F24.'],
  ['Office move','Project','New lease from April: desks, network, badge system.'],
  ['Ricette','Page','Lasagne, risotto, pane fatto in casa.'],
], todos: [
  ['Chiamare la ditta per il preventivo del camion',1],['Document cursor-based pagination',2],['Fix the crash on the welcome screen',3],['Prenotare le due notti in agriturismo',4],
  ['Update the churn slide in the deck',5],['Comprare le scarpe nuove da corsa',6],['Schedule the call with the team that left in May',7],['Rotate the old deploy keys',8],
  ['Fare i compiti sul congiuntivo',9],['Mandare le ricevute del dentista al commercialista',10],['Measure the meeting rooms for the new desks',11],['Lievito madre: rinfrescare',12],
  ['Portare l’auto dal meccanico',0],['Reply to Tom',0],['Comprare il latte',0],['Read the article on sleep',0],['Rinnovare il passaporto',0],['Backup del portatile',0],
  ['Write the 429 error examples',2],['Disdire il contratto della luce',1],['Prepare screenshots for the store listing',3],['Send the cap table to the lawyers',5],
  ['Prenotare la visita medico-sportiva',6],['Tag the transcripts by theme',7],['Remove access for people who left',8],['Pagare l’F24',10],['Ask the provider about the fiber line at the new place',11],
  ['Chiamare la nonna',0],['Water the plants',0],['Annullare l’abbonamento alla palestra',0],['Fix the printer',0],['Buy a birthday card for Leo',0],['Pulire il filtro dell’aspirapolvere',0],
  ['Warn customers before v1 is switched off',2],['Decide when to ask for push permission',3],['Imballare i libri',1],['Trovare un abito per la cerimonia',4],['Restituire le chiavi al proprietario',1],
  ['Rehearse the pitch with Marta',5],['Uscita lunga di domenica: 24 km',6],['Find two more people to interview',7],['Test the restore from backup drill',8],['Ripassare i verbi',9],
  ['Plan Q3 vacation',0],['Look into a standing desk for home',0],['Answer the survey from HR',0],['Prendere le medicine in farmacia',0],['Scan old family photos',0],
] };
