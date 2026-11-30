//! Dictation's sure fixes, without a model: they run before the writing pass, and alone when it
//! can't (engine missing or busy, answer refused), so even text put in as heard is clean.

/// Sounds that are never words in the languages Annoto's speech model hears most.
/// ponytail: "cioè", "tipo", "like" can carry meaning, so they are left to the writing pass.
const FILLERS: &[&str] = &["um", "umm", "uh", "uhh", "uhm", "er", "erm", "ah", "ahm", "eh", "ehm", "em", "emm", "mm", "mmm", "hmm"];

fn core(token: &str) -> String {
  token.trim_matches(|c: char| !c.is_alphanumeric()).to_lowercase()
}

fn capitalize(text: &str) -> String {
  let mut chars = text.chars();
  chars.next().map_or_else(String::new, |c| c.to_uppercase().chain(chars).collect())
}

fn lowercase_first(text: &str) -> String {
  let mut chars = text.chars();
  chars.next().map_or_else(String::new, |c| c.to_lowercase().chain(chars).collect())
}

/// `text` without filler sounds; a sentence that began with one starts with a capital again.
pub fn strip_fillers(text: &str) -> String {
  let mut kept: Vec<String> = Vec::new();
  let mut dropped_first = false;
  for token in text.split_whitespace() {
    if !FILLERS.contains(&core(token).as_str()) {
      kept.push(token.to_string());
      continue;
    }
    dropped_first |= kept.is_empty();
    // A filler that ended the sentence hands its full stop to the word before it.
    let end: String = token.chars().rev().take_while(|c| matches!(c, '.' | '?' | '!')).collect();
    if let (false, Some(last)) = (end.is_empty(), kept.last_mut()) {
      *last = format!("{}{}", last.trim_end_matches(','), end.chars().rev().collect::<String>());
    }
  }
  let joined = kept.join(" ");
  if dropped_first { capitalize(&joined) } else { joined }
}

/// Edits (insert, delete, change one letter) between `a` and `b`.
fn distance(a: &str, b: &str) -> usize {
  let b: Vec<char> = b.chars().collect();
  let mut row: Vec<usize> = (0..=b.len()).collect();
  for (i, ca) in a.chars().enumerate() {
    let mut prev = row[0];
    row[0] = i + 1;
    for (j, cb) in b.iter().enumerate() {
      let next = (row[j + 1] + 1).min(row[j] + 1).min(prev + usize::from(ca != *cb));
      prev = row[j + 1];
      row[j + 1] = next;
    }
  }
  row[b.len()]
}

/// Whether `heard` is close enough to `listed` to be it misheard: same letters, or one edit away
/// in a word of six letters or more (two from nine). Shorter names are too alike ("Karin", "Karen").
pub fn sounds_like(heard: &str, listed: &str) -> bool {
  let (h, l) = (heard.to_lowercase(), listed.to_lowercase());
  let n = l.chars().count();
  h == l || (n >= 6 && distance(&h, &l) <= 1 + usize::from(n >= 9))
}

fn split_words(terms: &[String]) -> Vec<&str> {
  terms.iter().flat_map(|t| t.split_whitespace()).map(|w| w.trim_matches(|c: char| !c.is_alphanumeric())).filter(|w| w.chars().count() >= 3).collect()
}

/// Words spelled as the person lists them. `words` (their dictionary) also fixes case ("annoto" →
/// "Annoto"); `names` (the workspace's titles) only fixes a capitalized word one letter off, so a
/// title like "New York" never capitalizes every "new".
pub fn spell_as_listed(text: &str, words: &[String], names: &[String]) -> String {
  let (strong, weak) = (split_words(words), split_words(names));
  let mut out = String::with_capacity(text.len());
  let mut word = String::new();
  let flush = |word: &mut String, out: &mut String| {
    let capitalized = word.chars().next().is_some_and(char::is_uppercase);
    let fixed = strong
      .iter()
      .find(|l| l.to_lowercase() == word.to_lowercase())
      .or_else(|| capitalized.then(|| strong.iter().chain(weak.iter()).find(|l| sounds_like(word, l))).flatten());
    out.push_str(fixed.copied().unwrap_or(word.as_str()));
    word.clear();
  };
  for c in text.chars() {
    if c.is_alphanumeric() || c == '\'' {
      word.push(c);
    } else {
      flush(&mut word, &mut out);
      out.push(c);
    }
  }
  flush(&mut word, &mut out);
  out
}

/// `text` fitted to the caret: after a full stop (or at the start) it opens with a capital; in the
/// middle of a sentence it goes on in lowercase, unless it opens with a name, "I" or an acronym.
pub fn fit_caret(text: &str, before: &str, listed: &[String]) -> String {
  let before = before.trim_end();
  let starts_block = before.is_empty() || before.ends_with(['.', '!', '?', '…', '\n']);
  let first = text.split(|c: char| !(c.is_alphanumeric() || c == '\'')).next().unwrap_or_default();
  if starts_block || text.starts_with(['-', '*']) || text.chars().next().is_some_and(|c| c.is_ascii_digit()) {
    return if starts_block { capitalize(text) } else { text.to_string() };
  }
  let keeps_case = first == "I"
    || first.starts_with("I'")
    || first.chars().skip(1).any(char::is_uppercase)
    || split_words(listed).contains(&first);
  if keeps_case { text.to_string() } else { lowercase_first(text) }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn s(v: &[&str]) -> Vec<String> {
    v.iter().map(|w| w.to_string()).collect()
  }

  #[test]
  fn filler_sounds_go_and_the_sentence_still_reads() {
    assert_eq!(strip_fillers("Em allora domani, cioè ci vediamo alle 4."), "Allora domani, cioè ci vediamo alle 4.");
    assert_eq!(strip_fillers("il budget del trimestre e, em, la lista dei fornitori."), "il budget del trimestre e, la lista dei fornitori.");
    assert_eq!(strip_fillers("a hat, ah, a new charger"), "a hat, a new charger");
    assert_eq!(strip_fillers("and that's it, um."), "and that's it.");
    assert_eq!(strip_fillers("Uhm."), "");
    // Words that only contain a filler's letters stay.
    assert_eq!(strip_fillers("Emma ate the umbrella."), "Emma ate the umbrella.");
  }

  #[test]
  fn misheard_names_are_spelled_as_listed() {
    let words = s(&["Annoto"]);
    let names = s(&["Tobias Quellmann", "New York"]);
    assert_eq!(spell_as_listed("Ho sentito Tobias Quelmann, il preventivo di annoto è ok.", &words, &names), "Ho sentito Tobias Quellmann, il preventivo di Annoto è ok.");
    // A workspace title never changes a lowercase word.
    assert_eq!(spell_as_listed("a new plan for york", &words, &names), "a new plan for york");
    // Short or far words are left alone.
    assert_eq!(spell_as_listed("Karin and Karim", &[], &s(&["Karen"])), "Karin and Karim");
    assert_eq!(spell_as_listed("Quentin called", &[], &s(&["Quellmann"])), "Quentin called");
  }

  #[test]
  fn sounds_like_allows_one_slip_in_a_long_word() {
    assert!(sounds_like("Quelmann", "Quellmann"));
    assert!(sounds_like("oyelaren", "Oyelaran"));
    assert!(!sounds_like("Karin", "Karen"));
    assert!(!sounds_like("Quentin", "Quellmann"));
    assert!(!sounds_like("Tom", "Tim"));
  }

  #[test]
  fn the_text_fits_the_caret() {
    // Mid-sentence: lowercase, except names, I and acronyms.
    assert_eq!(fit_caret("E poi bisogna sentire il commercialista.", "Cose da fare: chiamare la banca,", &[]), "e poi bisogna sentire il commercialista.");
    assert_eq!(fit_caret("Tobias says yes.", "and then", &s(&["Tobias Quellmann"])), "Tobias says yes.");
    assert_eq!(fit_caret("I think so.", "and", &[]), "I think so.");
    assert_eq!(fit_caret("NASA called.", "and", &[]), "NASA called.");
    assert_eq!(fit_caret("I'm in.", "ok so", &[]), "I'm in.");
    // After a full stop, at the start, or as a list: as it is, with a capital to open a sentence.
    assert_eq!(fit_caret("then we left.", "It rained.", &[]), "Then we left.");
    assert_eq!(fit_caret("then we left.", "", &[]), "Then we left.");
    assert_eq!(fit_caret("- milk\n- eggs", "Buy", &[]), "- milk\n- eggs");
  }
}
