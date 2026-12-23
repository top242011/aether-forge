import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createStore } from 'zustand';
import { NO_WEAVE, ROOTS, type WeaveState } from '../input/weaveTypes';
import { rootPath } from './rootShapes';
import { WeaveBar } from './WeaveBar';

// zustand renders a store's initial state on the server, so each case gets its own store.
const bar = (state: Partial<WeaveState>) =>
  renderToStaticMarkup(<WeaveBar weave={createStore<WeaveState>(() => ({ ...NO_WEAVE, ...state }))} />);

describe('rootPath', () => {
  it('draws every root differently', () => {
    expect(new Set(ROOTS.map(rootPath)).size).toBe(ROOTS.length);
  });
});

describe('WeaveBar', () => {
  it('shows a forming knot in the next free slot only', () => {
    const html = bar({ knots: ['SPLIT_3'], forming: { left: null, right: 'thread' } });
    expect(html.match(/Right hand forming: Homing/g)).toHaveLength(1);
    expect(html).not.toContain('Knot 2');
    expect(html).toContain('Knot 3');
  });
  it('says a refused knot is not owned instead of showing it as forming', () => {
    const html = bar({ refused: 'SPLIT_3', forming: { left: null, right: 'wave' } });
    expect(html).toContain('Not owned');
    expect(html).not.toContain('Right hand forming');
  });
  it('ignores the right hand once three knots are tied', () => {
    const html = bar({ knots: ['SPLIT_3', 'BOUNCE_2', 'GIGANTIFY'], forming: { left: null, right: 'thread' } });
    expect(html).not.toContain('Homing');
  });
});
