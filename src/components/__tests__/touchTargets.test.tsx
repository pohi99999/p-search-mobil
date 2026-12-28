// Ellenőr's walkthrough, 12-24: these buttons were 38 px tall.
import React from 'react';
import { StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { Button } from 'react-native-paper';
import { HomeEmptyState } from '../HomeEmptyState';
import { ProfileCompletionDialog } from '../profile/ProfileCompletionDialog';

jest.mock('../../lib/supabase', () => ({ supabase: {} }));

const none = () => {};
it.each([
  ['never', <HomeEmptyState key="a" kind="never" profileIncomplete onSearch={none} onEditProfile={none} />],
  ['none', <HomeEmptyState key="b" kind="none" onSearch={none} onEditProfile={none} />],
  ['hidden', <HomeEmptyState key="c" kind="hidden" onSearch={none} onEditProfile={none} />],
  ['company data', <ProfileCompletionDialog key="d" visible profileId="b1" missing={[]} onSaved={none} onSkip={none} onCancel={none} />],
])('every button is at least 44 px tall (%s)', (_name, element) => {
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(element); });
  const heights = tree.root.findAllByType(Button).map((b) => Number(StyleSheet.flatten(b.props.contentStyle)?.minHeight ?? 0));
  expect(heights).toHaveLength(2);
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  act(() => tree.unmount());
});
