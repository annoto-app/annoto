//! Keeps the speech engine on the meeting's language. Parakeet tells the language from the audio of
//! each line alone, and cannot be told it: a few Italian words come out as English ones. A few seconds
//! of earlier speech put before a short line (the primer) keep it on the language; the primer's own
//! words are then left out. Only speech that is not English helps: English is what the engine falls
//! back to anyway, and an English primer turns the next line of any other language into English.
//!
//! Measured on short Italian lines with a room's noise: half the words were wrong alone, about one in
//! ten after a primer, all of them after an English one.

use super::audio::RATE;
use super::language::is_english;
use super::transcribe::Source;

/// Speech this long tells its language by itself (4 s); shorter gets a primer.
const SURE: usize = 4 * RATE as usize;
/// How much earlier speech goes before a short line: 2 s do as well as 8 s, and cost less.
const PRIMER: usize = 3 * RATE as usize;
/// The silence between the primer and the line.
const GAP: usize = 4_800;
/// The line's words start this long after the primer's end at the earliest: the engine's times are
/// up to 0.1 s off, and the gap leaves room for it.
const CUT_S: f32 = 0.1;

/// Short lines together tell the language from this much speech on: joined to 6 s they came out in
/// the right one, or one close to it, every time; to 4 s, not always.
const TOGETHER: usize = 6 * RATE as usize;
/// Lines that still do not tell it are given up before they are longer than this together (the
/// engine reads 30 s at once).
const TOGETHER_MAX: usize = 30 * RATE as usize;
/// The latest long lines of each side that say which language the meeting is in.
const REMEMBERED: usize = 5;
/// From this many long lines on, one misheard does not decide: a side is judged by its own.
const A_FEW: usize = 3;

/// Decodes samples and gives the words said from that many seconds on.
pub(super) type Decode<'a> = &'a dyn Fn(&[f32], f32) -> String;

/// A finished line's audio, and where it belongs.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Said {
  pub source: Source,
  pub at: f64,
  pub samples: Vec<f32>,
}

/// Speech long enough to tell its language.
struct Heard {
  source: Source,
  is_english: bool,
  /// Its last `PRIMER` samples.
  end: Vec<f32>,
}

/// What the meeting has shown of its language so far.
#[derive(Default)]
pub(super) struct Primer {
  /// Oldest first, `REMEMBERED` for each side.
  heard: Vec<Heard>,
  /// Short lines read with no primer, until the language is known.
  unsure: Vec<Said>,
  /// How much speech `unsure` had when it was last read together.
  tried: usize,
}

impl Primer {
  /// The words of `samples`: after earlier speech in the meeting's language, when they are too few to tell it.
  pub fn read(&self, source: Source, samples: &[f32], decode: Decode) -> String {
    let Some(primer) = self.primer(source).filter(|_| samples.len() < SURE) else { return decode(samples, 0.0) };
    let after = [primer, &[0.0; GAP], samples].concat();
    let text = decode(&after, primer.len() as f32 / RATE as f32 + CUT_S);
    // No words: the engine took the line for part of the primer. Alone it still says something.
    if text.is_empty() { decode(samples, 0.0) } else { text }
  }

  /// Learns from a finished line and its `text`. Once the language is known, gives the earlier lines
  /// read without it again, with their new text.
  pub fn learn(&mut self, line: Said, text: &str, decode: Decode) -> Vec<(Said, String)> {
    if line.samples.is_empty() {
      return Vec::new();
    }
    if line.samples.len() >= SURE {
      self.hear(line.source, &line.samples, text);
      return self.settle(decode);
    }
    if self.primer(line.source).is_some() || self.is_english(line.source) {
      return Vec::new();
    }
    self.unsure.push(line);
    if self.unsure_len() < self.tried + TOGETHER {
      return Vec::new();
    }
    self.read_together(decode);
    self.settle(decode)
  }

  /// At the end: what the short lines still without a language say together.
  pub fn last(&mut self, decode: Decode) -> Vec<(Said, String)> {
    if self.unsure.len() < 2 || self.unsure_len() <= self.tried {
      return Vec::new();
    }
    self.read_together(decode);
    self.settle(decode)
  }

  /// The long lines that tell what `source` speaks: its own once they are a few, both sides' until
  /// then. In a call each side may keep to its own language.
  fn telling(&self, source: Source) -> Vec<&Heard> {
    let own: Vec<&Heard> = self.heard.iter().filter(|h| h.source == source).collect();
    if own.len() >= A_FEW { own } else { self.heard.iter().collect() }
  }

  /// Whether `source` surely speaks English: its short lines are right as the engine reads them.
  fn is_english(&self, source: Source) -> bool {
    let telling = self.telling(source);
    telling.len() >= A_FEW && telling.iter().all(|h| h.is_english)
  }

  /// The end of the latest speech that is not English, the same voice's first; None while `source`
  /// seems to speak English, or nothing tells.
  fn primer(&self, source: Source) -> Option<&[f32]> {
    let telling = self.telling(source);
    let english = telling.iter().filter(|h| h.is_english).count();
    let others = telling.len() - english;
    if english > others || (english == others && telling.last().is_none_or(|h| h.is_english)) {
      return None;
    }
    telling.into_iter().filter(|h| !h.is_english).max_by_key(|h| h.source == source).map(|h| h.end.as_slice())
  }

  /// Notes the language of speech long enough to tell it.
  fn hear(&mut self, source: Source, samples: &[f32], text: &str) {
    let Some(is_english) = is_english(text) else { return };
    let end = samples[samples.len().saturating_sub(PRIMER)..].to_vec();
    self.heard.push(Heard { source, is_english, end });
    if self.heard.iter().filter(|h| h.source == source).count() > REMEMBERED {
      let oldest = self.heard.iter().position(|h| h.source == source).unwrap_or(0);
      self.heard.remove(oldest);
    }
  }

  fn unsure_len(&self) -> usize {
    self.unsure.iter().map(|l| l.samples.len()).sum()
  }

  /// Reads the unsure lines as one long one, which may tell the language.
  fn read_together(&mut self, decode: Decode) {
    let Some(source) = self.unsure.last().map(|l| l.source) else { return };
    let joined: Vec<f32> = self.unsure.iter().flat_map(|l| l.samples.iter().copied()).collect();
    self.tried = joined.len();
    self.hear(source, &joined, &decode(&joined, 0.0));
  }

  /// Reads again the unsure lines that now have a primer. The others wait, unless they are in
  /// English after all, or too many.
  fn settle(&mut self, decode: Decode) -> Vec<(Said, String)> {
    let (known, rest): (Vec<Said>, Vec<Said>) = std::mem::take(&mut self.unsure).into_iter().partition(|l| self.primer(l.source).is_some());
    self.unsure = rest.into_iter().filter(|l| !self.is_english(l.source)).collect();
    if self.unsure_len() + SURE > TOGETHER_MAX {
      self.unsure.clear();
    }
    self.tried = self.tried.min(self.unsure_len());
    let again = |line: Said| {
      let text = self.read(line.source, &line.samples, decode);
      (line, text)
    };
    known.into_iter().map(again).collect()
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::cell::RefCell;

  /// Audio as (seconds, marker): the marker stands for what is said in it.
  fn audio(seconds: f32, marker: f32) -> Vec<f32> {
    vec![marker; (seconds * RATE as f32) as usize]
  }

  const ENGLISH: f32 = 0.1;
  const ITALIAN: f32 = 0.2;
  /// A line the engine takes for part of the primer: after one it gives no words.
  const SWALLOWED: f32 = 0.3;

  fn line(source: Source, at: f64, seconds: f32, marker: f32) -> Said {
    Said { source, at, samples: audio(seconds, marker) }
  }

  /// A decoder as the real one behaves: long audio is heard in its own language, short audio only
  /// after a primer; every call's (seconds, first sample, cut) is noted.
  #[derive(Default)]
  struct Fake {
    calls: RefCell<Vec<(f32, f32, f32)>>,
  }

  impl Fake {
    fn decode(&self, samples: &[f32], from: f32) -> String {
      let seconds = samples.len() as f32 / RATE as f32;
      self.calls.borrow_mut().push((seconds, samples[0], from));
      let italian = samples[0] == ITALIAN && samples.len() >= SURE.min(PRIMER);
      if from > 0.0 && samples.last() == Some(&SWALLOWED) {
        String::new()
      } else if from > 0.0 && italian {
        "va bene.".into()
      } else if italian {
        "Allora, oggi dobbiamo decidere la data di uscita.".into()
      } else if samples.len() >= SURE {
        "So today we have to decide the release date.".into()
      } else {
        "Bub any.".into()
      }
    }

    fn say(&self, primer: &mut Primer, line: Said) -> (String, Vec<(f64, String)>) {
      let decode = |s: &[f32], from: f32| self.decode(s, from);
      let text = primer.read(line.source, &line.samples, &decode);
      let again = primer.learn(line, &text, &decode);
      (text, again.into_iter().map(|(l, t)| (l.at, t)).collect())
    }
  }

  #[test]
  fn a_short_line_is_read_after_earlier_speech_in_its_language() {
    let (fake, mut primer) = (Fake::default(), Primer::default());
    fake.say(&mut primer, line(Source::Mic, 0.0, 6.0, ITALIAN));
    let (text, again) = fake.say(&mut primer, line(Source::Mic, 8.0, 1.0, ITALIAN));
    assert_eq!((text.as_str(), again.len()), ("va bene.", 0));
    // 3 s of the long line, 0.3 s of silence, the line; words count from just after the primer.
    let (seconds, _, from) = *fake.calls.borrow().last().unwrap();
    assert!((seconds - 4.3).abs() < 0.01 && (from - 3.1).abs() < 0.01, "{seconds} {from}");
  }

  #[test]
  fn a_long_line_is_read_alone() {
    let (fake, mut primer) = (Fake::default(), Primer::default());
    fake.say(&mut primer, line(Source::Mic, 0.0, 6.0, ITALIAN));
    fake.say(&mut primer, line(Source::Mic, 8.0, 5.0, ITALIAN));
    assert_eq!(*fake.calls.borrow().last().unwrap(), (5.0, ITALIAN, 0.0));
  }

  #[test]
  fn english_is_never_a_primer() {
    let (fake, mut primer) = (Fake::default(), Primer::default());
    fake.say(&mut primer, line(Source::System, 0.0, 6.0, ENGLISH));
    fake.say(&mut primer, line(Source::Mic, 8.0, 1.0, ENGLISH));
    assert_eq!(*fake.calls.borrow().last().unwrap(), (1.0, ENGLISH, 0.0));
  }

  #[test]
  fn one_misheard_line_does_not_change_the_language() {
    let (fake, mut primer) = (Fake::default(), Primer::default());
    for at in 0..3 {
      fake.say(&mut primer, line(Source::Mic, f64::from(at) * 10.0, 6.0, ITALIAN));
    }
    fake.say(&mut primer, line(Source::System, 40.0, 6.0, ENGLISH));
    assert_eq!(fake.say(&mut primer, line(Source::System, 50.0, 1.0, ITALIAN)).0, "va bene.");
  }

  #[test]
  fn a_meeting_that_moves_to_english_is_followed() {
    let (fake, mut primer) = (Fake::default(), Primer::default());
    fake.say(&mut primer, line(Source::Mic, 0.0, 6.0, ITALIAN));
    fake.say(&mut primer, line(Source::Mic, 10.0, 6.0, ENGLISH));
    fake.say(&mut primer, line(Source::Mic, 20.0, 1.0, ENGLISH));
    assert_eq!(*fake.calls.borrow().last().unwrap(), (1.0, ENGLISH, 0.0));
  }

  #[test]
  fn the_same_voice_is_the_better_primer() {
    let (fake, mut primer) = (Fake::default(), Primer::default());
    let mut mine = line(Source::Mic, 0.0, 6.0, ITALIAN);
    mine.samples[3 * RATE as usize..].fill(ITALIAN + 0.01);
    fake.say(&mut primer, mine);
    fake.say(&mut primer, line(Source::System, 10.0, 6.0, ITALIAN));
    fake.say(&mut primer, line(Source::Mic, 20.0, 1.0, ITALIAN));
    assert_eq!(fake.calls.borrow().last().unwrap().1, ITALIAN + 0.01);
  }

  #[test]
  fn lines_said_before_the_language_was_known_are_read_again() {
    let (fake, mut primer) = (Fake::default(), Primer::default());
    assert_eq!(fake.say(&mut primer, line(Source::Mic, 1.0, 1.0, ITALIAN)), ("Bub any.".into(), vec![]));
    fake.say(&mut primer, line(Source::System, 3.0, 1.0, ITALIAN));
    let (_, again) = fake.say(&mut primer, line(Source::Mic, 5.0, 6.0, ITALIAN));
    assert_eq!(again, [(1.0, "va bene.".to_string()), (3.0, "va bene.".to_string())]);
    // Once is enough.
    assert!(fake.say(&mut primer, line(Source::Mic, 15.0, 6.0, ITALIAN)).1.is_empty());
  }

  #[test]
  fn in_an_english_meeting_nothing_is_read_twice() {
    let (fake, mut primer) = (Fake::default(), Primer::default());
    fake.say(&mut primer, line(Source::Mic, 1.0, 1.0, ENGLISH));
    for n in 0..3 {
      assert!(fake.say(&mut primer, line(Source::Mic, 5.0 + f64::from(n) * 10.0, 6.0, ENGLISH)).1.is_empty());
    }
    let before = fake.calls.borrow().len();
    for n in 0..20 {
      fake.say(&mut primer, line(Source::System, 40.0 + f64::from(n) * 3.0, 2.0, ENGLISH));
    }
    assert_eq!(fake.calls.borrow().len() - before, 20);
    // What came before is settled: a later language does not touch it.
    let again: usize = (0..5).map(|n| fake.say(&mut primer, line(Source::Mic, 200.0 + f64::from(n) * 10.0, 6.0, ITALIAN)).1.len()).sum();
    assert_eq!(again, 0);
  }

  #[test]
  fn one_english_line_does_not_settle_the_lines_before_it() {
    let (fake, mut primer) = (Fake::default(), Primer::default());
    fake.say(&mut primer, line(Source::Mic, 1.0, 1.0, ITALIAN));
    assert!(fake.say(&mut primer, line(Source::Mic, 5.0, 6.0, ENGLISH)).1.is_empty());
    let (_, again) = fake.say(&mut primer, line(Source::Mic, 15.0, 6.0, ITALIAN));
    assert_eq!(again, [(1.0, "va bene.".to_string())]);
  }

  #[test]
  fn a_side_that_speaks_english_gets_no_primer_from_the_other() {
    let (fake, mut primer) = (Fake::default(), Primer::default());
    for n in 0..4 {
      fake.say(&mut primer, line(Source::System, f64::from(n) * 20.0, 6.0, ENGLISH));
      fake.say(&mut primer, line(Source::Mic, 10.0 + f64::from(n) * 20.0, 6.0, ITALIAN));
    }
    fake.say(&mut primer, line(Source::System, 90.0, 1.0, ENGLISH));
    assert_eq!(*fake.calls.borrow().last().unwrap(), (1.0, ENGLISH, 0.0));
    assert_eq!(fake.say(&mut primer, line(Source::Mic, 95.0, 1.0, ITALIAN)).0, "va bene.");
  }

  #[test]
  fn a_line_lost_after_the_primer_is_read_alone() {
    let (fake, mut primer) = (Fake::default(), Primer::default());
    fake.say(&mut primer, line(Source::Mic, 0.0, 6.0, ITALIAN));
    assert_eq!(fake.say(&mut primer, line(Source::Mic, 8.0, 1.0, SWALLOWED)).0, "Bub any.");
  }

  #[test]
  fn lines_that_never_tell_their_language_are_given_up() {
    let mut primer = Primer::default();
    let decode = |_: &[f32], _: f32| "Hm.".to_string();
    for n in 0..40 {
      assert!(primer.learn(line(Source::Mic, f64::from(n), 3.0, ITALIAN), "Hm.", &decode).is_empty());
      assert!(primer.unsure_len() <= TOGETHER_MAX);
    }
  }

  #[test]
  fn short_lines_together_tell_the_language() {
    let (fake, mut primer) = (Fake::default(), Primer::default());
    let again: Vec<Vec<(f64, String)>> = (0..5).map(|n| fake.say(&mut primer, line(Source::Mic, f64::from(n), 1.5, ITALIAN)).1).collect();
    assert_eq!(again.iter().map(Vec::len).collect::<Vec<_>>(), [0, 0, 0, 4, 0], "{again:?}");
  }

  #[test]
  fn a_recording_of_two_short_lines_is_settled_at_the_end() {
    let (fake, mut primer) = (Fake::default(), Primer::default());
    fake.say(&mut primer, line(Source::Mic, 1.0, 2.0, ITALIAN));
    let decode = |s: &[f32], from: f32| fake.decode(s, from);
    assert!(primer.last(&decode).is_empty(), "one line alone has nothing to add");
    fake.say(&mut primer, line(Source::Mic, 4.0, 2.0, ITALIAN));
    assert_eq!(primer.last(&decode).len(), 2);
  }

  #[test]
  fn lines_not_worth_decoding_teach_nothing() {
    let (fake, mut primer) = (Fake::default(), Primer::default());
    let again = primer.learn(Said { source: Source::Mic, at: 0.0, samples: Vec::new() }, "", &|s, from| fake.decode(s, from));
    assert!(again.is_empty() && fake.calls.borrow().is_empty());
  }
}
