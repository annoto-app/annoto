//! The language of a text, told by its common words: for the models that write (a small one told
//! "the transcript's language" drifts into English; told "Italian" it writes Italian) and for the
//! speech engine's context (`primer.rs`).

/// Common words of the languages most meetings are in, about as many for each: a longer list would
/// win by its length. Words two languages share are in both, so they decide nothing.
/// ponytail: a word count, not a language detector — other languages get the generic instruction.
const LANGUAGES: [(&str, &str); 7] = [
  ("Italian", "il lo la i gli le un uno una di a da in con su per tra e o ma se che chi non è c'è sono sei ho hai ha abbiamo hanno sto stai mi ti ci si me questo questa quello qui anche perché quindi allora però bene sì no cosa come quando dove poi già molto più al alla alle del della dei nel nella sul anzi cioè domani oggi ora adesso va dai fare fatto tutto io tu lui lei noi so po'"),
  ("English", "the a an and or but if is are was were be been to of in on at for from with as that this these it it's i i'm i'd i'll we you he she they me my our your have has had do does did don't not no yes yeah okay will would can could should what which when where who how there here just about so then let's need know them us one all by up out great thanks good see sure right your"),
  ("German", "der die das den dem des ein eine einen einem und oder aber wenn dass ist sind war hat haben habe hast wird werden ich du er sie es wir ihr mich mir dich uns nicht kein keine ja nein zu zum zur mit auf für von vom im in an am bei nach über wie was wer wo auch noch schon nur so also jetzt heute morgen dann muss müssen kann können gut mach mache"),
  ("French", "le la les un une des du de et ou mais si est sont c'est il elle on je tu nous vous ils elles me te se ce cette ces ça ai as a avons avez ont j'ai ne pas non oui que qui quoi dans en pour avec sur par au aux son sa ses mon ma notre plus très bien aussi alors donc quand comment y va fait faire d'accord après tout"),
  ("Spanish", "el la los las lo un una unos de del al a y o pero si sí no que qué quién es son está están estoy hay he ha has hemos han yo tú él ella nosotros usted ustedes me te se nos le mi su este esta esto eso esa en con por para como cuando donde más muy también ya porque entonces bien ahora hoy mañana después todo hacer ser"),
  ("Portuguese", "o a os as um uma de do da dos das no na nos ao à e ou mas se que quem é são está estão estou há tem temos têm eu você vocês ele ela nós me meu minha seu sua este esta isto isso esse essa em com por para como quando onde mais muito também já porque então bem agora hoje amanhã depois não sim tudo fazer vai"),
  ("Dutch", "de het een en of maar als is zijn was heb hebt heeft hebben ik jij je u hij zij ze wij we jullie mij niet geen ja nee van voor met op in aan om te dat die deze dit er naar bij uit ook nog al dus wat wie waar hoe dan wel mijn kan kunnen moet moeten gaan doe doen goed nu morgen vandaag wordt na"),
];

/// At least one word in this many is a common one, or the text is in a language without a list: other
/// languages share a few short words with these ("to", "do", "na").
const COMMON_ONE_IN: usize = 4;

/// The words of `text`, in lower case. The speaker labels of a transcript's lines ("mm:ss Who: text")
/// are left out: "You" and "Others" are English in every meeting.
fn words_of(text: &str) -> Vec<String> {
  let said = text.lines().map(|l| l.split_once(": ").map_or(l, |(_, t)| t)).collect::<Vec<_>>().join(" ").to_lowercase();
  said.split(|c: char| !(c.is_alphabetic() || c == '\'')).filter(|w| !w.is_empty()).map(str::to_string).collect()
}

/// The language of a transcript or of plain text, when its common words say it clearly.
pub(super) fn language_of(text: &str) -> Option<&'static str> {
  let words = words_of(text);
  let count = |common: &str| words.iter().filter(|w| common.split(' ').any(|c| c == w.as_str())).count();
  let mut scores: Vec<(usize, &str)> = LANGUAGES.iter().map(|(name, common)| (count(common), *name)).collect();
  scores.sort_by_key(|s| std::cmp::Reverse(s.0));
  let (best, name) = scores[0];
  (best >= 2 && best > scores[1].0 && best * COMMON_ONE_IN >= words.len()).then_some(name)
}

/// Words with letters English does not have, from which a text is surely not English: one may be a name.
const FOREIGN_WORDS: usize = 2;

/// Whether `text` is English; None when it does not say. A hurried English sentence may have no
/// common word at all ("Marketing approved twenty thousand euros"), so that alone proves nothing; but
/// every language the speech engine knows and that has no list above is written with letters of its own.
pub(super) fn is_english(text: &str) -> Option<bool> {
  let has_foreign_letter = |w: &String| w.chars().any(|c| !c.is_ascii());
  match language_of(text) {
    Some(language) => Some(language == "English"),
    None => (words_of(text).iter().filter(|w| has_foreign_letter(w)).count() >= FOREIGN_WORDS).then_some(false),
  }
}

pub(super) fn write_in(language: Option<&str>) -> String {
  language.map_or_else(|| "Write in the language of the transcript.".to_string(), |l| format!("Write in {l}."))
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_transcripts_language_is_named() {
    assert_eq!(language_of("00:01 You: Prova, prova. Sto provando la registrazione.\n00:12 Others: Sì, ti sento bene."), Some("Italian"));
    assert_eq!(language_of("00:03 Others: Okay, let's look at the launch date.\n00:20 You: The payment flow still fails, so I'd move it a week."), Some("English"));
    assert_eq!(language_of("00:15 You: Ich schlage vor, das Projekt um einen Monat zu verschieben.\n00:30 Others: Einverstanden, Thomas schreibt die Mail."), Some("German"));
    assert_eq!(language_of(""), None);
  }

  #[test]
  fn everyday_talk_is_enough() {
    let cases = [
      ("Italian", "Ciao, mi senti? Ok, facciamo un test. Hai visto la mail? No, la guardo dopo pranzo."),
      ("Italian", "Lo faccio io. Ma dai, una settimana? E con lei come va?"),
      ("English", "Can you hear me? Yeah, just a quick test. Did he send it? No, I'll check after lunch."),
      ("German", "Hörst du mich? Ja, gut. Hast du es gesehen? Nein, mache ich nach dem Essen."),
      ("French", "Tu m'entends ? Oui, ça va. Tu as vu le message ? Non, je regarde après."),
      ("Spanish", "¿Me oyes? Sí, bien. ¿Has visto el correo? No, lo miro después de comer."),
      ("Portuguese", "Você me ouve? Sim, tudo bem. Já viu a mensagem? Não, vejo depois do almoço."),
      ("Dutch", "Hoor je mij? Ja, goed. Heb je de mail gezien? Nee, dat doe ik na de lunch."),
    ];
    for (language, text) in cases {
      assert_eq!(language_of(text), Some(language), "{text}");
    }
  }

  #[test]
  fn a_few_english_words_do_not_make_a_meeting_english() {
    let text = "00:01 You: So, the call.\n00:09 You: Ciao, mi senti?\n00:14 Others: Forte e chiaro, la connessione regge.\n00:20 You: Ok, facciamo il demo to go.";
    assert_eq!(language_of(text), Some("Italian"));
  }

  #[test]
  fn a_language_without_a_list_is_not_taken_for_one_that_has_it() {
    assert_eq!(language_of("Dzień dobry, to jest krótkie spotkanie i musimy dzisiaj wybrać datę premiery, a potem wrócimy do budżetu, bo koszty rosną."), None);
    assert_eq!(language_of("Dobrý den, dnes musíme vybrat datum vydání nové verze a potom se podíváme na rozpočet, protože náklady rostou."), None);
  }

  #[test]
  fn too_few_words_do_not_say_whether_they_are_english() {
    assert_eq!(is_english("Okay."), None);
    assert_eq!(is_english("Let's look at the plan for the next release."), Some(true));
    assert_eq!(is_english("Guardiamo il piano per il prossimo rilascio."), Some(false));
  }

  #[test]
  fn a_language_without_a_list_is_told_by_its_letters() {
    let said = [
      "Musimy dzisiaj wybrać datę premiery i omówić koszty projektu.",
      "Dnes musíme vybrat datum vydání nové verze a potom se podíváme na rozpočet.",
      "Idag måste vi välja datum för den nya versionen och prata om budgeten.",
      "Tänään meidän täytyy valita uuden version julkaisupäivä.",
      "Сегодня нам нужно выбрать дату выхода новой версии.",
      "Σήμερα πρέπει να επιλέξουμε την ημερομηνία κυκλοφορίας.",
    ];
    for text in said {
      assert_eq!(is_english(text), Some(false), "{text}");
    }
  }

  #[test]
  fn english_without_its_common_words_is_not_another_language() {
    let said = [
      "Great, thanks everyone, see everybody Monday morning, bye bye.",
      "Sounds good, looks great, sending Marco updated budget figures tomorrow.",
      "Marketing approved twenty thousand euros, Sarah confirmed Friday, shipping Monday.",
      "Yeah. Okay. Mm hmm. Right. Sure. Sounds good. Perfect. Cool. Thanks. Bye.",
      "Five, six, seven, eight, nine, ten, eleven, twelve.",
      "Perfect, Zoë, sending budget figures tomorrow morning, bye bye.",
      "Marketing approved twenty thousand euros, Sarah confirmed Friday, shipping Monday, design reviews Tuesday, legal still needs final contract numbers before signing anything.",
      "Quick update: payments working, gift cards failing, roughly one order in twenty, support tickets doubled last week, engineering investigating, fix expected Thursday.",
    ];
    for text in said {
      assert_ne!(is_english(text), Some(false), "{text}");
    }
  }
}
