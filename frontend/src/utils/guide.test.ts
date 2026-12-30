import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { GUIDE, guideForRole, searchGuide } from './guide';

describe('user guide', () => {
  const topics = GUIDE.flatMap((d) => d.topics);

  it('has a part for every role', () => {
    expect(['admin', 'agent', 'manager', 'qa', 'Software Engineer', 'content_creator', 'video_editor', 'driver'].map(guideForRole))
      .toEqual(['admin', 'sales', 'manager', 'technical', 'technical', 'creative', 'creative', 'everyone']);
  });
  it('names only pages that are in the menu', () => {
    const app = readFileSync(resolve(process.cwd(), 'src/pages/App.tsx'), 'utf8');
    topics.forEach((t) => t.menu && expect(app, t.menu).toContain(`label: '${t.menu}'`));
  });
  it('uses each topic id once', () => {
    expect(new Set(topics.map((t) => t.id)).size).toBe(topics.length);
  });
  it('finds a topic by its words, in any order', () => {
    expect(searchGuide('voucher guide').flatMap((d) => d.topics.map((t) => t.id))).toContain('voucher');
    expect(searchGuide('zzz')).toEqual([]);
    expect(searchGuide(' ')).toBe(GUIDE);
  });
});
