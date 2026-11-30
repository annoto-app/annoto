import { describe, it, expect } from 'vitest';
import { REFRESH_HOME_RULES } from './rules';

describe('REFRESH_HOME_RULES', () => {
  // Slack's "concise" results carry no Permalink: asks came back without a link to reply.
  it("asks for Slack's detailed results and the message permalink as the url", () => {
    expect(REFRESH_HOME_RULES).toMatch(/response_format "detailed"/);
    expect(REFRESH_HOME_RULES).toMatch(/never "concise"/);
    expect(REFRESH_HOME_RULES).toMatch(/Permalink/);
  });

  // The person picks the connectors: the rules used to accept asks only from Slack and email, tasks only from ClickUp.
  it('takes items from whatever sources the person connected, named after their connector', () => {
    expect(REFRESH_HOME_RULES).not.toMatch(/Only from Slack/);
    expect(REFRESH_HOME_RULES).not.toMatch(/ClickUp tasks \(kind/);
    expect(REFRESH_HOME_RULES).toMatch(/task tracker/);
    expect(REFRESH_HOME_RULES).toMatch(/"linear"/);
  });
});
