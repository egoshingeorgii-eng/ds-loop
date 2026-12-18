import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditedProduct, outputName, rebuildType } from '../src/shared/rebuild.ts';
import { mergeInspection } from '../src/shared/passport.ts';
import { guessType, resolveTypedType } from '../src/shared/guessType.ts';
import { planResultLine, codeResultLine } from '../src/shared/prompt.ts';
import { buildRequest } from '../src/shared/contract.ts';
import { sample } from './passportFixture.ts';

test('the original export wins over a legacy Badge guess and secondary targets', () => {
  const i = sample();
  const ref = 'ui/base/TagV2.tsx#TagV2';
  i.targets[0]!.code = ref;
  i.targets[1]!.code = 'ui/base/Badge.tsx#Badge';
  const product = auditedProduct(mergeInspection(undefined, i, 'r1'));
  assert.deepEqual(product, { type: 'TagV2', ref });
  const guess = { v: 1, how: 'guessed', type: 'Badge' } as const;
  assert.equal(rebuildType('Tag v2', guess, product), 'TagV2');
  assert.equal(rebuildType('Tag v2', guess), undefined);
  assert.equal(guessType('Tag v2'), undefined);
  assert.equal(resolveTypedType('Tag'), 'Tag');
  assert.equal(guessType('Badge'), 'Badge');
});

test('ambiguous evidence, helpers and stories never choose the product', () => {
  for (const ref of ['ui/TagV2.tsx#TagV2Props', 'ui/Tag.stories.tsx', 'Tag.tsx or Badge.tsx', 'unchecked']) {
    const i = sample();
    i.targets[0]!.code = ref;
    assert.equal(auditedProduct(mergeInspection(undefined, i, 'r1')), undefined);
  }
});

test('Figma result names and later export names do not repeat the version', () => {
  assert.equal(outputName('Tag v2', 'draft'), 'Tag v2 · Draft');
  assert.equal(outputName('Tag v2', 'scratch'), 'Tag v2 · Rebuild');
  for (const line of [planResultLine, codeResultLine]) {
    assert.match(line(buildRequest('', [], 'repo', 'existing'), 'TagV2'), /current TagV2/);
    assert.match(line(buildRequest('', [], 'repo', 'v2'), 'TagV2'), /TagV3 beside/);
  }
});
