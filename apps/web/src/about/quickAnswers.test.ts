import { describe, expect, it } from 'vitest';
import { ENDLESS_TITLE } from '../endless/card';
import { GRAPHICS_SWITCH } from '../graphicsSwitch';
import { APP_NAME, WEBSITE_NAME } from './appInfo';
import { QUICK_ANSWERS } from './quickAnswers';
import { PAGES } from './shown';

const words = QUICK_ANSWERS.map((a) => `${a.question} ${a.answer}`).join('\n');

describe("the support page's quick answers", () => {
  it('are few and short: each question once, two or three sentences an answer', () => {
    expect(QUICK_ANSWERS.length).toBeLessThanOrEqual(6);
    expect(new Set(QUICK_ANSWERS.map((a) => a.question)).size).toBe(QUICK_ANSWERS.length);
    for (const { question, answer } of QUICK_ANSWERS) {
      const sentences = answer.match(/[.!?](?= |$)/g) ?? [];
      expect(sentences.length, question).toBeGreaterThanOrEqual(2);
      expect(sentences.length, question).toBeLessThanOrEqual(3);
    }
  });

  it('call HD, Endless Jugs and Settings what the game calls them', () => {
    expect(words).toContain(`the ${GRAPHICS_SWITCH.shown} switch`);
    expect(words).toContain(ENDLESS_TITLE);
    expect(words).toContain(`tap the cog at the top of the level map, then ${PAGES[0].label}.`);
  });

  it('stay true from version to version: no version, no update, no name of the game', () => {
    expect(words).not.toMatch(/\d|\b(version|update|fix|bug)/i);
    for (const name of [APP_NAME, WEBSITE_NAME]) expect(words).not.toContain(name);
  });
});
