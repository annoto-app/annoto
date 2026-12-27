import { describe, expect, it } from 'vitest';
import { factChanges } from './rewriteFacts';

const none = { leftOut: [], added: [] };

describe('factChanges', () => {
  it('names a dose that went missing', () => {
    expect(factChanges('Riprendere la cura, 2 compresse da 250 mg al giorno.', 'Riprendere la cura, 2 compresse al giorno.', true)).toEqual({ leftOut: ['250 mg'], added: [] });
  });

  it('names numbers replaced by one the text never had, though a plain 3 was there', () => {
    expect(factChanges('It went from 38% to 41%. Run it for 3 more weeks.', 'It rose 3%. Run it for 3 more weeks.', true)).toEqual({ leftOut: ['38%', '41%'], added: ['3%'] });
  });

  it('is quiet about a small number written as a word, the other way round, and a number written in another form', () => {
    expect(factChanges('Test it for 3 weeks with twelve people.', 'Test it for three weeks with 12 people.', true)).toEqual(none);
    expect(factChanges('It costs €5,400 or 15%.', 'Costa 5.400 euro o il 15 percento.', false)).toEqual(none);
  });

  it('names a person or place left out or brought in, neighbours as one name', () => {
    expect(factChanges('We take the room at Casa Verde if Maya agrees.', 'We take the small room if Noor agrees.', true)).toEqual({ leftOut: ['Casa Verde', 'Maya'], added: ['Noor'] });
  });

  it('takes a short form or an ending for the same name', () => {
    expect(factChanges('She books it by 20 February with Sam.', 'She books it by 20 Feb, on Sam’s advice.', true)).toEqual(none);
  });

  it('does not take the first word of a sentence or a list line for a name', () => {
    expect(factChanges('We need milk. Bread is out.', '- Milk\n- Bread', true)).toEqual(none);
  });

  it('leaves names alone in a translation, and in a text full of capitals', () => {
    expect(factChanges('We meet in Lisbon in March.', 'Ci vediamo a Lisbona a marzo.', false)).toEqual(none);
    expect(factChanges('Wir haben im Büro den Vertrag mit der Firma und die Rechnung.', 'Wir haben alles.', true)).toEqual(none);
  });
});
