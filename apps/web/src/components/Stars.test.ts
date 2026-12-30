import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Stars } from './Stars';

/**
 * While the win card fades out, the map is already on the page with it. Safari keeps the gold that a star found when it
 * came, so a star that shares another's gold goes empty when that one leaves the page. Chromium looks the gold up again,
 * so a browser test there can't see it: held here is that no two stars share a gold, and that each uses its own.
 */
it('gives every star on the page a gold of its own', () => {
  const page = renderToStaticMarkup(
    createElement(
      Fragment,
      null,
      createElement(Stars, { count: 1, single: true }),
      createElement(Stars, { count: 3 }),
      createElement(Stars, { count: 3, animate: true }),
    ),
  );
  const stars = page.match(/<svg.*?<\/svg>/g)!;
  const golds = stars.map((star) => star.match(/<linearGradient id="([^"]+)"/)![1]!);
  expect(stars).toHaveLength(7);
  expect(new Set(golds).size).toBe(7);
  stars.forEach((star, i) => expect(star).toContain(`fill="url(#${golds[i]})"`));
});
