import { describe, expect, it } from 'vitest';
import { APP_STORE_ID, appStoreIdProblem } from './appInfo';

describe("the app's number at Apple", () => {
  it('is empty or a number, as set today', () => {
    expect(appStoreIdProblem(APP_STORE_ID)).toBeNull();
  });

  it('may be empty or digits, and nothing else a hand might paste', () => {
    for (const good of [null, '640199958', '1234567890']) expect(appStoreIdProblem(good), String(good)).toBeNull();
    for (const bad of ['', ' ', 'id1234567890', ' 1234567890', '1234567890\n', '123', 'https://apps.apple.com/app/id1234567890', 'io.github.someone.game']) expect(appStoreIdProblem(bad), JSON.stringify(bad)).toMatch(/not the app's number at Apple/);
  });
});
